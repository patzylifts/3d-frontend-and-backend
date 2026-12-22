import { getOrderStatusLabel } from "./orderStatus.js";

const label = (status) => getOrderStatusLabel(status).replace(/\b(?!for\b|the\b)\w/g, c => c.toUpperCase());

function event(key, message, status) {
    let tone = "pending";
    if (["cancelled", "rejected", "declined", "failed", "expired"].includes(status)) {
        tone = "error";
    } else if (["accepted", "approved", "paid", "partial", "delivered", "completed"].includes(status)) {
        tone = "success";
    }
    return { key, message, tone };
}

function statusEvent(order, previous) {
    const { status } = order;
    if (status === "awaiting_customer_response") {
        return event("status-quote-published", "Quotation Published");
    }
    if (status === "awaiting_downpayment" && previous === "awaiting_customer_response") {
        return event("status-quote-accepted", "Quotation Accepted", "accepted");
    }
    return {
        ...event(`status-${status}`, label(status), status),
        reason: status === "rejected" ? order.rejection_reason?.trim() : "",
    };
}

function changes(before, order, liveStatus) {
    const events = [];
    const { quote_id, quote_revision, quote_status, change_id, change_status } = order;
    // First publication and acceptance also advance the order's status.
    const quoteAdvancedOrder = order.status !== before.status && (
        (quote_status === "pending" && order.status === "awaiting_customer_response") ||
        (quote_status === "accepted" && order.status === "awaiting_downpayment")
    );
    const quoteChanged = quote_id !== before.quote_id || quote_revision !== before.quote_revision ||
        quote_status !== before.quote_status;
    if (quote_status && quoteChanged && !(quoteAdvancedOrder && liveStatus === order.status)) {
        const action = quote_status === "pending"
            ? (quote_revision > 1 ? "Revised" : "Published")
            : label(quote_status);
        events.push(event(`quote-${quote_id}-${quote_revision}-${quote_status}`, `Quotation ${action}`, quote_status));
    }

    if (change_status && (change_id !== before.change_id || change_status !== before.change_status)) {
        const action = change_status === "pending" ? "Requested" : label(change_status);
        events.push(event(`delivery-${change_id}-${change_status}`, `Delivery Change ${action}`, change_status));
    } else if (order.delivery_date !== before.delivery_date || order.delivery_time !== before.delivery_time) {
        events.push(event(`delivery-${order.delivery_date}-${order.delivery_time}`, "Delivery Rescheduled"));
    }

    let payment;
    if (order.payment_status !== before.payment_status) {
        payment = order.payment_status;
    } else if (order.payment_id !== before.payment_id || order.latest_payment_status !== before.latest_payment_status) {
        payment = order.latest_payment_status;
    }
    // Cancelling an order also cancels its payment in the same transaction.
    if (payment && order.status !== "cancelled") {
        const text = { paid: "Payment Received", partial: "Partial Payment Received" };
        events.push(event(`payment-${order.payment_id}-${payment}`, text[payment] || `Payment ${label(payment)}`, payment));
    }
    if (order.review_status && order.review_status !== before.review_status) {
        events.push(event(`review-${order.review_status}`, label(order.review_status), order.review_status));
    }
    const previous = liveStatus ?? before.status;
    if (order.status !== previous && !(quoteChanged && quoteAdvancedOrder)) {
        events.push(statusEvent(order, previous));
    }
    return events;
}

// Keep the last successful snapshot across route changes and access-token refreshes.
export function createOrderTracker(isAdmin, notify) {
    const orders = new Map();
    const liveStatuses = new Map();
    let initialized = false;

    return {
        receive({ type, order_id, status, rejection_reason, snapshot }) {
            const id = String(order_id ?? "");
            const before = orders.get(id);
            if (type === "order_created") {
                if (!isAdmin || !id || before) return;
                orders.set(id, snapshot ?? { id, status });
                notify(id, event("new", "New Order"));
                return;
            }
            if (snapshot && String(snapshot.id) === id) {
                if (before) {
                    for (const update of changes(before, snapshot, liveStatuses.get(id))) notify(id, update);
                } else if (type === "order_status") {
                    notify(id, statusEvent(snapshot));
                } else {
                    notify(id, event("updated", "Order Updated"));
                }
                orders.set(id, snapshot);
                liveStatuses.delete(id);
                return;
            }
            // Support status-only messages from older WebSocket workers.
            if (!status) return;
            const previous = liveStatuses.get(id) ?? before?.status;
            liveStatuses.set(id, status);
            if (status === previous) return;
            notify(id, statusEvent({ status, rejection_reason }, previous));
        },

        reconcile(rows, changedDuringRequest = new Set()) {
            for (const row of rows) {
                const id = String(row.id ?? "");
                const before = orders.get(id);
                // A socket update can arrive after the server read this row.
                const liveStatus = liveStatuses.get(id);
                const stale = changedDuringRequest.has(id) && (liveStatus == null || row.status !== liveStatus);
                if (before && stale) continue;
                if (before) {
                    for (const update of changes(before, row, liveStatus)) notify(id, update);
                } else if (initialized && isAdmin) {
                    notify(id, event("new", "New Order"));
                }
                orders.set(id, row);
                if (!stale) liveStatuses.delete(id);
            }
            initialized = true;
        },
    };
}
