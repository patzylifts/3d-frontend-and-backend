import assert from "node:assert/strict";
import test from "node:test";
import { createOrderTracker } from "../src/utils/orderNotifications.js";

function setup(isAdmin = false) {
    const messages = [];
    const tracker = createOrderTracker(isAdmin, (id, update) => messages.push([id, update.message]));
    return { tracker, messages };
}

const order = { id: 211, status: "pending_review", payment_status: "pending" };

test("socket creation is immediate, admin-only, and deduplicated against polling in either order", () => {
    const created = { type: "order_created", order_id: order.id, status: order.status, snapshot: order };
    for (const admin of [true, false]) {
        for (const pollFirst of [true, false]) {
            const { tracker, messages } = setup(admin);
            tracker.reconcile([]);
            if (pollFirst) tracker.reconcile([order]);
            tracker.receive(created);
            assert.deepEqual(messages, admin ? [["211", "New Order"]] : []);
            tracker.receive(created);
            tracker.reconcile([order]);
            assert.equal(messages.length, Number(admin));
        }
    }
});

test("a live revision wins over an in-flight poll even when the order status stays the same", () => {
    const { tracker, messages } = setup(false);
    const before = { ...order, status: "awaiting_customer_response", quote_id: 1, quote_revision: 1, quote_status: "pending" };
    const snapshot = { ...before, quote_id: 2, quote_revision: 2 };
    tracker.reconcile([before]);
    tracker.receive({ type: "order_update", order_id: 211, status: snapshot.status, snapshot });
    assert.deepEqual(messages, [["211", "Quotation Revised"]]);
    tracker.reconcile([before], new Set(["211"]));
    tracker.reconcile([snapshot]);
    assert.equal(messages.length, 1);
});

test("only admins see new orders, once and only after the baseline", () => {
    for (const admin of [false, true]) {
        const { tracker, messages } = setup(admin);
        const incoming = [order, { ...order, id: 212 }, { ...order, id: 213 }];
        tracker.reconcile([order]);
        tracker.reconcile(incoming);
        tracker.reconcile(incoming.toReversed());
        assert.deepEqual(messages, admin ? [["212", "New Order"], ["213", "New Order"]] : []);
    }
});

test("a stale response cannot undo a socket cancellation or announce it twice", () => {
    const { tracker, messages } = setup();
    tracker.reconcile([order]);
    tracker.receive({ order_id: 211, status: "cancelled" });
    tracker.reconcile([order], new Set(["211"]));
    tracker.reconcile([{ ...order, status: "cancelled", payment_status: "cancelled" }]);
    tracker.receive({ order_id: 211, status: "cancelled" });
    assert.deepEqual(messages, [["211", "Cancelled"]]);
});

test("quotation transitions show once whether the socket or the poll arrives first", () => {
    const { tracker, messages } = setup();
    const published = { ...order, status: "awaiting_customer_response", quote_id: 4, quote_revision: 1, quote_status: "pending" };
    const revised = { ...published, quote_id: 5, quote_revision: 2 };
    tracker.reconcile([order]);
    tracker.receive({ order_id: 211, status: published.status });
    tracker.reconcile([published]);
    tracker.reconcile([revised]);
    tracker.reconcile([revised]);
    tracker.reconcile([{ ...revised, status: "awaiting_downpayment", quote_status: "accepted" }]);
    tracker.receive({ order_id: 211, status: "awaiting_downpayment" });
    assert.deepEqual(messages.map(([, text]) => text), [
        "Quotation Published", "Quotation Revised", "Quotation Accepted",
    ]);
});

test("payment, delivery and status changes survive repeated snapshots", () => {
    const { tracker, messages } = setup(true);
    let current = order;
    tracker.reconcile([current]);
    for (const change of [
        { payment_status: "partial" },
        { payment_id: 6, latest_payment_status: "failed" },
        { change_id: 8, change_status: "pending" },
        { change_status: "approved", delivery_time: "12:00" },
        { status: "ready_for_delivery" },
        { status: "out_for_delivery" },
        { status: "delivered" },
    ]) {
        current = { ...current, ...change };
        tracker.reconcile([current]);
        tracker.reconcile([current]);
    }
    assert.deepEqual(messages.map(([, text]) => text), [
        "Partial Payment Received", "Payment Failed", "Delivery Change Requested",
        "Delivery Change Approved", "Ready for Delivery", "Out for Delivery", "Delivered",
    ]);
});
