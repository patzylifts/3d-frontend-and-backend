import { tastie } from "tastie";

const keyed = new Map();
const labels = { success: "Success", error: "Error", warning: "Warning", info: "Info" };

export function dismissToast(key) {
    const entry = keyed.get(key);
    if (!entry) {
        if (typeof key === "number") tastie.dismiss(key);
        return;
    }
    clearTimeout(entry.timer);
    keyed.delete(key);
    tastie.dismiss(entry.id);
}

function notify(kind) {
    return (title, { toastId, shortTitle = labels[kind], ...options } = {}) => {
        if (keyed.has(toastId)) return keyed.get(toastId).id;

        // Tastie's title is a single line. Keep longer copy intact in the wrapping body.
        const titleLimit = globalThis.innerWidth < 360 ? 22 : 28;
        const input = title.length > titleLimit
            ? { ...options, title: shortTitle, message: [title, options.message].filter(Boolean).join("\n") }
            : { ...options, title };
        const id = tastie[kind](input);
        if (toastId != null) {
            const entry = { id };
            keyed.set(toastId, entry);
            // Hover, focus and hidden tabs can pause the native countdown.
            function expire() {
                if (tastie.update(id, {})) entry.timer = setTimeout(expire, 1000);
                else keyed.delete(toastId);
            }
            entry.timer = setTimeout(expire, options.duration ?? 6000);
        }
        return id;
    };
}

const info = notify("info");
const warning = notify("warning");
export const toast = Object.assign(info, {
    success: notify("success"),
    error: notify("error"),
    info,
    warning,
    warn: warning,
    promise: tastie.promise,
});

// Tastie shows one toast at a time. Serialize bursts from a single inbox without delaying 3D feedback.
export function createToastQueue() {
    const waiting = new Map();
    let current;
    let timer;

    function next() {
        clearTimeout(timer);
        if (!waiting.size) return;
        const active = keyed.get(current);
        // On short screens the open notification panel occupies the toast area.
        const layer = globalThis.document?.getElementById("toast-layer");
        if ((layer && getComputedStyle(layer).display === "none") || (active && tastie.update(active.id, {}))) {
            timer = setTimeout(next, 500);
            return;
        }
        current = waiting.keys().next().value;
        const show = waiting.get(current);
        waiting.delete(current);
        show();
        if (waiting.size) timer = setTimeout(next, 500);
    }

    return {
        add(key, show) {
            if (keyed.has(key) || waiting.has(key)) return;
            waiting.set(key, show);
            next();
        },
        dismiss(key) {
            waiting.delete(key);
            dismissToast(key);
            if (key === current) next();
        },
        clear() {
            clearTimeout(timer);
            waiting.clear();
            dismissToast(current);
        },
    };
}
