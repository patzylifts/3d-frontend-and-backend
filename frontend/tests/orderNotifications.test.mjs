import assert from "node:assert/strict";
import test from "node:test";
import { createNotificationInbox, createOrderNotification, getNotificationTarget, orderSignature } from "../src/utils/orderNotifications.js";

function setup() {
    const messages = [];
    const dismissed = [];
    const inbox = createNotificationInbox(item => messages.push(item.title), key => dismissed.push(key));
    const sync = (...items) => inbox.reconcile({ items, unreadCount: items.filter(item => !item.read).length });
    return { inbox, sync, messages, dismissed };
}

const created = { id: 1, orderId: 211, key: "new", status: "", timestamp: 1000, read: false };
const cancelled = { ...created, id: 2, key: "status-cancelled", status: "cancelled", timestamp: 2000 };

test("server rows keep the same toast IDs, titles, categories, status colors and timestamps", () => {
    const published = { ...created, key: "quote-4-1-pending", status: "published" };
    const events = [created, published, cancelled].map(createOrderNotification);
    assert.deepEqual(events.map(n => [n.eventKey, n.title, n.category, n.tone, n.timestamp]), [
        ["new-order-211", "New Order #211", "Orders", "pending", 1000],
        ["order-update-211-quote-4-1-pending", "Order #211: Quotation Published", "Quotations", "pending", 1000],
        ["order-update-211-status-cancelled", "Order #211: Cancelled", "Orders", "error", 2000],
    ]);
});

test("notification links use the recipient's order details or list when the ID is missing", () => {
    for (const [role, list] of [["admin", "/admin/orders"], ["customer", "/orders"]]) {
        assert.equal(getNotificationTarget({ orderId: "211" }, role), `${list}/211`);
        assert.equal(getNotificationTarget({}, role), list);
    }
});

test("order actions target a section appropriate to the recipient", () => {
    const target = (key, status, role = "customer") => getNotificationTarget({ orderId: 224, key, status }, role);
    assert.equal(target("status-awaiting_downpayment", "awaiting_downpayment"), "/orders/224#complete-downpayment");
    assert.equal(target("payment-2-pending", "pending"), "/orders/224#complete-downpayment");
    assert.equal(target("quote-1-2-pending", "revised"), "/orders/224#quotation");
    assert.equal(target("status-cancelled", "cancelled"), "/orders/224#order-timeline");
    assert.equal(target("delivery-2-approved", "approved"), "/orders/224#delivery-details");
    assert.equal(target("delivery-2-pending", "pending", "admin"), "/admin/orders/224#delivery-details");
    assert.equal(target("quote-1-2-accepted", "accepted", "admin"), "/admin/orders/224#quotation");
    assert.equal(target("new", "", "admin"), "/admin/orders/224");
    assert.equal(target("payment-2-paid", "paid", "admin"), "/admin/orders/224");
});

const waiting = { id: 4, orderId: 224, key: "status-awaiting_downpayment", status: "awaiting_downpayment", timestamp: 1000, read: false };
const stopped = { ...waiting, id: 5, key: "status-cancelled", status: "cancelled", timestamp: 2000 };

test("a cancellation supersedes the old action and dismisses its toast once", () => {
    const { inbox, sync, messages, dismissed } = setup();
    sync();
    sync(waiting);
    sync(stopped, waiting);
    sync(stopped, waiting);
    assert.deepEqual(messages, ["Order #224: Awaiting Downpayment", "Order #224: Cancelled"]);
    assert.deepEqual(dismissed, [createOrderNotification(waiting).eventKey]);
    assert.deepEqual(inbox.getSnapshot().items.map(item => item.status), ["cancelled"]);
    assert.equal(inbox.getSnapshot().unreadCount, 1);
});

test("a saved baseline alerts once for offline changes and never replays old orders", () => {
    const storage = new Map();
    const messages = [];
    const start = key => createNotificationInbox(item => messages.push(item.title), () => {}, {
        storageKey: key, storage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    });
    const sync = (key, row) => start(key).reconcile({ items: [row] }, [{ id: 224, status: row.status }]);
    sync("customer-1", waiting);
    sync("customer-1", stopped);
    sync("customer-1", stopped);
    sync("admin-1", stopped);
    assert.deepEqual(messages, ["Order #224: Cancelled"]);
});

test("fresh order data supersedes a stale inbox before the event arrives", () => {
    const { inbox, sync, messages } = setup();
    sync({ ...waiting, read: true });
    inbox.reconcileOrder({ id: 224, status: "CANCELLED", payment_status: "cancelled" });
    const snapshot = inbox.getSnapshot();
    assert.equal(snapshot.items[0].tone, "error");
    assert.equal(snapshot.unreadCount, 1);
    assert.ok(snapshot.items[0].timestamp > waiting.timestamp);
    sync(stopped, waiting);
    assert.deepEqual(messages, ["Order #224: Cancelled"]);
});

test("the same inbox ID can change status, and a pending payment remains actionable", () => {
    const { inbox, sync, messages } = setup();
    sync(waiting);
    sync({ ...waiting, status: "CANCELLED", timestamp: 4000 });
    assert.deepEqual(messages, ["Order #224: Cancelled"]);
    assert.equal(inbox.getSnapshot().items[0].timestamp, 4000);
    inbox.reconcile({ items: [{ ...created, key: "payment-7-pending", status: "pending" }] },
        [{ id: 211, status: "pending_review", payment_status: "pending" }]);
    assert.equal(inbox.getSnapshot().items[0]?.status, "pending");
});

test("comparing order details with a poll uses the latest payment, published revision and delivery request", () => {
    const order = { id: 224, status: "Awaiting Downpayment", payment_status: "pending", review_status: "approved",
        downpayment_status: "pending", updated_at: "2026-12-27T10:00:00Z" };
    const details = orderSignature({
        ...order,
        payments: [{ id: 1, status: "expired" }, { id: 2, status: "pending" }],
        quotations: [{ id: 6, revision_number: 2, status: "accepted" }, { id: 7, revision_number: 3, status: "draft" }],
        delivery_change_requests: [{ id: 2, status: "approved" }, { id: 1, status: "declined" }],
    });
    const poll = { ...order, status: "awaiting_downpayment", payment_id: 2, latest_payment_status: "pending",
        quote_id: 6, quote_revision: 2, quote_status: "accepted", change_id: 2, change_status: "approved" };
    assert.deepEqual(details, orderSignature(poll));
    for (const field of ["payment_status", "downpayment_status", "review_status", "quote_status", "change_status", "updated_at"]) {
        assert.notDeepEqual(details, orderSignature({ ...poll, [field]: "changed" }));
    }
    assert.notDeepEqual(details, orderSignature({ ...poll, quote_revision: 3 }));
});

test("a late read for the old payment request cannot clear the replacement cancellation", () => {
    const { inbox, sync } = setup();
    sync(waiting);
    inbox.reconcileOrder({ id: 224, status: "cancelled" });
    inbox.confirmRead({ id: waiting.id }, createOrderNotification(waiting).eventKey);
    assert.equal(inbox.getSnapshot().unreadCount, 1);
});

test("customer history excludes admin new orders even when storage is unavailable", () => {
    const messages = [];
    const fail = () => { throw Error("Storage disabled"); };
    const inbox = createNotificationInbox(item => messages.push(item.title), () => {}, {
        role: "customer", storageKey: "customer-1", storage: { getItem: fail, setItem: fail },
    });
    inbox.reconcile({ items: [] });
    inbox.reconcile({ items: [cancelled, created] });
    inbox.reconcile({ items: [cancelled, created] });
    assert.equal(inbox.getSnapshot().unreadCount, 1);
    assert.deepEqual(messages, ["Order #211: Cancelled"]);
});

test("opening a second device restores backend history without replaying old toasts", () => {
    const { inbox, sync, messages } = setup();
    sync(cancelled, { ...created, read: true });
    assert.equal(inbox.getSnapshot().unreadCount, 1);
    assert.deepEqual(inbox.getSnapshot().items.map(n => [n.id, n.read]), [[2, false], [1, true]]);
    assert.deepEqual(messages, []);
});

test("socket refresh and polling share alerts and dismiss toasts read on another device", () => {
    const { inbox, sync, messages, dismissed } = setup();
    sync();
    sync(created);
    sync(cancelled, created);
    sync(cancelled, created);
    sync({ ...cancelled, read: true }, created);
    sync({ ...cancelled, read: true }, created);
    assert.equal(inbox.getSnapshot().unreadCount, 1);
    assert.deepEqual(messages, ["New Order #211", "Order #211: Cancelled"]);
    assert.deepEqual(dismissed, ["order-update-211-status-cancelled"]);
});

test("a read confirmation wins over a stale fetch without swallowing a newer alert", () => {
    const { inbox, sync, messages } = setup();
    sync(created);
    sync(cancelled, created);
    inbox.confirmRead({ through: created.id });
    sync(cancelled, created);
    assert.deepEqual(inbox.getSnapshot().items.map(n => n.read), [false, true]);
    assert.equal(inbox.getSnapshot().unreadCount, 1);
    inbox.confirmRead({ id: cancelled.id });
    assert.equal(inbox.getSnapshot().unreadCount, 0);
    assert.deepEqual(messages, ["Order #211: Cancelled"]);
});

test("quotation, payment, delivery and status alerts keep their copy and only appear once", () => {
    const { sync, messages } = setup();
    sync();
    const rows = [
        ["quote-4-1-pending", "published"], ["quote-5-2-pending", "revised"], ["quote-5-2-accepted", "accepted"],
        ["payment-5-partial", "partial"], ["payment-6-failed", "failed"],
        ["delivery-8-pending", "pending"], ["delivery-8-approved", "approved"],
        ["status-ready_for_delivery", "ready_for_delivery"], ["status-out_for_delivery", "out_for_delivery"],
        ["status-delivered", "delivered"],
    ].map(([key, status], id) => ({ ...created, key, status, id: id + 1 })).reverse();
    sync(...rows);
    sync(...rows);
    assert.deepEqual(messages, [
        "Quotation Published", "Quotation Revised", "Quotation Accepted",
        "Partial Payment Received", "Payment Failed", "Delivery Change Requested",
        "Delivery Change Approved", "Ready for Delivery", "Out for Delivery", "Delivered",
    ].map(text => "Order #211: " + text));
});
