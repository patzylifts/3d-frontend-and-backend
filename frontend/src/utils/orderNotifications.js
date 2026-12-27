import { getOrderStatusLabel } from "./orderStatus.js";

export function getNotificationTarget({ orderId }, role) {
    const list = role === "admin" ? "/admin/orders" : "/orders";
    return orderId ? `${list}/${encodeURIComponent(orderId)}` : list;
}

const label = (status) => getOrderStatusLabel(status).replace(/\b(?!for\b|the\b)\w/g, c => c.toUpperCase());

function describe(key, status) {
    if (key.startsWith("quote-") || key.startsWith("status-quote-")) return "Quotation " + label(status);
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
    const { orderId, key, status } = row;
    const isNew = key === "new";
    const order = orderId ? `Order #${orderId}` : "Order";
    let tone = "pending";
    if (["cancelled", "rejected", "declined", "failed", "expired"].includes(status)) {
        tone = "error";
    } else if (["accepted", "approved", "paid", "partial", "delivered", "completed"].includes(status)) {
        tone = "success";
    }
    return {
        ...row,
        eventKey: isNew ? `new-order-${orderId}` : `order-update-${orderId}-${key}`,
        title: isNew ? `New ${order}` : `${order}: ${describe(key, status)}`,
        category: key.startsWith("quote-") || key.startsWith("status-quote-") ? "Quotations" : "Orders",
        isNew,
        tone,
    };
}

// One signed-in account owns this snapshot across routes and token refreshes.
export function createNotificationInbox(notify, dismiss) {
    const listeners = new Set();
    let snapshot = { items: [], unreadCount: 0 };
    let initialized = false;

    function publish(items, unreadCount) {
        if (snapshot.unreadCount === unreadCount && items.length === snapshot.items.length &&
            items.every((item, i) => item === snapshot.items[i])) return;
        snapshot = { items, unreadCount };
        listeners.forEach(listener => listener());
    }

    return {
        getSnapshot: () => snapshot,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        reconcile({ items, unreadCount }) {
            const previous = new Map(snapshot.items.map(item => [item.id, item]));
            const next = items.map(row => {
                const old = previous.get(row.id);
                // A GET started before a successful read can still show it as unread.
                if (old?.read && !row.read) {
                    unreadCount--;
                    return old;
                }
                if (row.read && old && !old.read) dismiss(old.eventKey);
                return old && old.read === row.read ? old : createOrderNotification(row);
            });
            if (initialized) {
                for (let i = next.length - 1; i >= 0; i--) {
                    if (!next[i].read && !previous.has(next[i].id)) notify(next[i]);
                }
            }
            initialized = true;
            publish(next, unreadCount);
        },
        confirmRead({ id, through }) {
            let count = snapshot.unreadCount;
            const items = snapshot.items.map(item => {
                const selected = id != null ? item.id === id : item.id <= through;
                if (item.read || !selected) return item;
                count--;
                return { ...item, read: true };
            });
            publish(items, count);
        },
    };
}
