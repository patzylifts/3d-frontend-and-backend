import { useContext, useEffect, useEffectEvent, useState } from "react";
import { useLocation } from "react-router-dom";
import { NotificationContext } from "./useOrderStatusNotifications";
import { onWindowReturn } from "../utils/orderNotifications";

export default function useOrderNotificationTarget(id, order, fetchOrder) {
    const { key, hash } = useLocation();
    const [loadedKey, setLoadedKey] = useState(null);
    const reconcile = useContext(NotificationContext)?.reconcileOrder;
    const load = useEffectEvent(options => fetchOrder(options));

    useEffect(() => {
        if (order && String(order.id) === id) reconcile?.(order);
    }, [id, order, reconcile]);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        let busy = false;
        async function refresh(background = false) {
            if (busy) return;
            busy = true;
            const data = await load({ signal, background });
            busy = false;
            if (data && !signal.aborted) setLoadedKey(key);
        }
        refresh();
        const stop = onWindowReturn(() => refresh(true));
        return () => {
            controller.abort();
            stop();
        };
    }, [id, key]);

    useEffect(() => {
        if (loadedKey !== key) return;
        const section = hash.slice(1);
        const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
        let retries = 3;
        let frame = requestAnimationFrame(reveal);
        function reveal() {
            const target = section && document.getElementById(section);
            if (section && !target && retries-- > 0) {
                frame = requestAnimationFrame(reveal);
                return;
            }
            // Customer quotations live inside the fixed Order Chat drawer.
            const chat = document.getElementById("order-chat-toggle");
            const inChat = target && target.dataset.orderChat === "true";
            if (chat && (chat.getAttribute("aria-expanded") === "true") !== Boolean(inChat)) chat.click();
            if (inChat) return;
            if (target) target.scrollIntoView({ block: "start", behavior });
            else window.scrollTo(0, 0);
        }
        return () => cancelAnimationFrame(frame);
    }, [key, hash, loadedKey]);
}
