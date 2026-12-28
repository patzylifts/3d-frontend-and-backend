import assert from "node:assert/strict";
import test from "node:test";
import { tastie } from "tastie";
import { createToastQueue, dismissToast, toast } from "../src/utils/toast.js";

test.beforeEach(t => {
    // Tastie publishes to its in-memory store only in a browser.
    globalThis.window = {};
    t.mock.timers.enable({ apis: ["setTimeout"] });
});

test.afterEach(() => {
    tastie.dismiss();
    delete globalThis.window;
});

test("a repeated 3D warning keeps its wording, has no action and expires", t => {
    const warning = t.mock.method(tastie, "warning");
    const text = "No space available for this topper";
    const options = { toastId: "no-space-topper" };
    const id = toast.warning(text, options);
    assert.equal(toast.warn(text, options), id);
    assert.equal(warning.mock.callCount(), 1);
    assert.deepEqual(warning.mock.calls[0].arguments, [{ title: "Warning", message: text }]);
    tastie.dismiss(id);
    t.mock.timers.tick(6000);
    assert.notEqual(toast.warn(text, options), id);
    dismissToast(options.toastId);
});

test("a long order update keeps the full Bell text, reason and action", t => {
    const info = t.mock.method(tastie, "info");
    const title = "Order #211: Delivery Change Requested";
    const action = { label: "View Order", onClick: t.mock.fn() };
    toast.info(title, { shortTitle: "Order update", message: "Reason: New date", action });
    assert.deepEqual(info.mock.calls[0].arguments, [{
        title: "Order update", message: title + "\nReason: New date", action,
    }]);
    tastie.dismiss();
    assert.equal(action.onClick.mock.callCount(), 0);
});

test("order bursts wait for the live toast and skip events already read", t => {
    const queue = createToastQueue();
    const shown = [];
    const add = key => queue.add(key, () => shown.push(toast.info(key, { toastId: key })));
    add("first");
    add("second");
    add("second");
    add("third");
    queue.dismiss("second");
    t.mock.timers.tick(6000);
    assert.equal(shown.length, 1);
    tastie.dismiss(shown[0]);
    t.mock.timers.tick(500);
    assert.equal(shown.length, 2);
    queue.dismiss("first");
    assert.equal(tastie.update(shown[1], {}), true);
    add("fourth");
    queue.clear();
    t.mock.timers.tick(6000);
    assert.equal(tastie.update(shown[1], {}), false);
    assert.equal(shown.length, 2);
});

test("clearing order alerts leaves an unrelated toast alone", () => {
    const queue = createToastQueue();
    queue.add("order", () => toast("New Order #215", { toastId: "order" }));
    const id = toast.error("Failed to save");
    queue.clear();
    assert.equal(tastie.update(id, {}), true);
    dismissToast(id);
    assert.equal(tastie.update(id, {}), false);
});

test("promise feedback preserves the original value and rejection", async () => {
    const states = { loading: "Saving", success: "Saved", error: "Failed" };
    const value = { id: 42 };
    const error = new Error("failed");
    assert.equal(await toast.promise(Promise.resolve(value), states), value);
    await assert.rejects(toast.promise(Promise.reject(error), states), reason => reason === error);
});
