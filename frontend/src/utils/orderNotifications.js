import { getOrderStatusLabel } from "./orderStatus.js";

const normalize = value => String(value ?? "").trim().toLowerCase().replace(/[ -]+/g, "_");
const isQuotation = key => key.startsWith("quote-") || key.startsWith("status-quote-");
const isPaymentRequest = (key, status) =>
    ["awaiting_downpayment", "downpayment_required", "payment_pending"].includes(status) ||
    (key.startsWith("payment-") && status === "pending");

export function onWindowReturn(refresh) {
    let last = 0;
    const resume = () => {
        const now = Date.now();
        if (document.hidden || now - last < 1000) return;
        last = now;
        refresh();
    };
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
        window.removeEventListener("focus", resume);
        document.removeEventListener("visibilitychange", resume);
    };
}

export function getNotificationTarget({ orderId, key = "", status }, role) {
    const list = role === "admin" ? "/admin/orders" : "/orders";
    if (!orderId) return list;
    const path = `${list}/${encodeURIComponent(orderId)}`;
    if (key === "new") return path;
    const state = normalize(status);
    if (key.startsWith("delivery-") || state === "rescheduled") return path + "#delivery-details";
    if (isQuotation(key) || state === "awaiting_customer_response") {
        return path + "#quotation";
    }
    if (role === "admin" || !state) return path;
    if (isPaymentRequest(key, state)) return path + "#complete-downpayment";
    return path + "#order-timeline";
}

// The compact poll response and the order detail serializer expose different field shapes.
export function orderSignature(order) {
    const quote = order.quotations?.findLast(q => q.status !== "draft");
    const change = order.delivery_change_requests?.[0];
    const payment = order.payments?.reduce((latest, row) => !latest || row.id > latest.id ? row : latest, null);
    return {
        status: normalize(order.status),
        payment: normalize(order.payment_status),
        downpayment: normalize(order.downpayment_status),
        review: normalize(order.review_status),
        paymentId: order.payment_id ?? payment?.id,
        latestPayment: normalize(order.latest_payment_status ?? payment?.status),
        quote: normalize(order.quote_status ?? quote?.status),
        revision: order.quote_revision ?? quote?.revision_number,
        quoteId: order.quote_id ?? quote?.id,
        delivery: normalize(order.change_status ?? change?.status),
        changeId: order.change_id ?? change?.id,
        date: order.delivery_date,
        time: order.delivery_time,
        updated: order.updated_at,
    };
}

const label = (status) => getOrderStatusLabel(status).replace(/\b(?!for\b|the\b)\w/g, c => c.toUpperCase());

function describe(key, status) {
    if (isQuotation(key)) return "Quotation " + label(status);
    if (key.startsWith("delivery-")) {
        if (status === "rescheduled") return "Delivery Rescheduled";
        return "Delivery Change " + (status === "pending" ? "Requested" : label(status));
    }
    if (key.startsWith("payment-")) {
        if (status === "paid") return "Payment Received";
        if (status === "partial") return "Partial Payment Received";
        return "Payment " + label(status);
    }
    return label(status);
}

export function createOrderNotification(row) {
    const { orderId, key } = row;
    const status = normalize(row.status);
    const isNew = key === "new";
    const order = orderId ? `Order #${orderId}` : "Order";
    // Server keys already encode the status or quotation revision for each event.
    const signature = key.startsWith("status-") && !key.startsWith("status-quote-") ? `status-${status}` : key;
    let tone = "pending";
    if (["cancelled", "rejected", "declined", "failed", "expired"].includes(status)) {
        tone = "error";
    } else if (["accepted", "approved", "paid", "partial", "delivered", "completed"].includes(status)) {
        tone = "success";
    }
    return {
        ...row,
        status,
        eventKey: isNew ? `new-order-${orderId}` : `order-update-${orderId}-${signature}`,
        title: isNew ? `New ${order}` : `${order}: ${describe(key, status)}`,
        category: isQuotation(key) ? "Quotations" : "Orders",
        isNew,
        tone,
    };
}

const terminal = new Set(["cancelled", "rejected", "completed", "delivered"]);
const pastDownpayment = new Set([...terminal, "processing", "ready_for_delivery", "out_for_delivery"]);

// One signed-in account owns this snapshot across routes and token refreshes.
export function createNotificationInbox(notify, dismiss, { storageKey, storage, role } = {}) {
    const listeners = new Set();
    let snapshot = { items: [], unreadCount: 0 };
    let rows = [];
    let checkpoint;
    let saved;
    try {
        if (storageKey) {
            checkpoint = (storage ?? localStorage).getItem(storageKey);
            saved = JSON.parse(checkpoint);
        }
    } catch {
        // Private browsing can disable storage. The server inbox still works.
    }
    let seen = Array.isArray(saved?.keys) ? new Set(saved.keys) : null;
    const states = new Map(Object.entries(saved?.orders ?? {}));

    function remember(order) {
        const id = String(order.id);
        const old = states.get(id);
        const state = orderSignature(order);
        if (!state.status || (terminal.has(old?.status) && !terminal.has(state.status))) return false;
        if (old && Object.keys(state).every(field => state[field] === old[field])) return false;
        states.set(id, { ...state, since: old?.status === state.status ? old.since : Date.now() });
        return true;
    }

    function publish(items, unreadCount) {
        if (snapshot.unreadCount === unreadCount && items.length === snapshot.items.length &&
            items.every((item, i) => item === snapshot.items[i])) return;
        snapshot = { items, unreadCount };
        listeners.forEach(listener => listener());
    }

    function reconcile({ items }, orders = []) {
        rows = items;
        const previous = new Map(snapshot.items.map(item => [item.eventKey, item]));
        const latest = new Map();
        for (const row of rows) {
            const id = String(row.orderId);
            if (row.key.startsWith("status-") && !row.key.startsWith("status-quote-") && !latest.has(id)) {
                latest.set(id, normalize(row.status));
            }
        }
        for (const order of orders) remember(order);

        const next = [];
        const keys = new Set();
        for (const row of rows) {
            if (row.key === "new" && role === "customer") continue;
            let item = createOrderNotification(row);
            const id = String(row.orderId);
            const state = states.get(id);
            const status = terminal.has(latest.get(id)) ? latest.get(id) : state?.status ?? latest.get(id);
            if (isPaymentRequest(item.key, item.status) &&
                (pastDownpayment.has(status) || ["paid", "partial"].includes(state?.payment))) {
                // The detail response can beat the committed cancellation event into the inbox.
                if (!terminal.has(status) || latest.get(id) === status) continue;
                item = createOrderNotification({ ...row, key: `status-${status}`, status, reason: "", timestamp: state.since });
                // A receipt for the former payment request does not acknowledge a new cancellation.
                item.read = previous.get(item.eventKey)?.read ?? (row.read && Boolean(seen?.has(item.eventKey)));
            }
            if (keys.has(item.eventKey)) continue;
            keys.add(item.eventKey);
            const old = previous.get(item.eventKey);
            // A GET started before a successful read can still show it as unread.
            if (old?.read) item.read = true;
            next.push(old && old.id === item.id && old.read === item.read &&
                old.timestamp === item.timestamp && old.reason === item.reason ? old : item);
        }
        next.sort((a, b) => b.timestamp - a.timestamp || b.id - a.id);
        for (const old of previous.values()) {
            if (!keys.has(old.eventKey)) dismiss(old.eventKey);
        }
        for (let i = next.length - 1; i >= 0; i--) {
            const item = next[i];
            if (item.read && previous.get(item.eventKey)?.read === false) dismiss(item.eventKey);
            if (!item.read && seen && !seen.has(item.eventKey)) notify(item);
        }
        seen = keys;
        if (storageKey) {
            try {
                const value = JSON.stringify({ keys: [...keys], orders: Object.fromEntries(states) });
                if (value !== checkpoint) (storage ?? localStorage).setItem(storageKey, value);
                checkpoint = value;
            } catch {
                // Continue deduplicating in memory when storage is unavailable.
            }
        }
        publish(next, next.filter(item => !item.read).length);
    }

    return {
        getSnapshot: () => snapshot,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        reconcile,
        reconcileOrder(order) {
            if (remember(order) && rows.length) reconcile({ items: rows });
        },
        confirmRead({ id, through }, eventKey) {
            let count = snapshot.unreadCount;
            const items = snapshot.items.map(item => {
                const selected = id != null ? item.id === id : item.id <= through;
                if (item.read || !selected || (eventKey && eventKey !== item.eventKey)) return item;
                count--;
                return { ...item, read: true };
            });
            publish(items, count);
        },
    };
}
