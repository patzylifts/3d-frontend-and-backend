import assert from "node:assert/strict";
import test from "node:test";
import { createNotificationInbox, createOrderNotification, getNotificationTarget } from "../src/utils/orderNotifications.js";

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
