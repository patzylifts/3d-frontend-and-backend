import { createContext, createElement, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";
import { createToastQueue, toast } from "../utils/toast";
import { Bell, CircleAlert, CircleCheck, ShoppingBag } from "lucide-react";
import { jwtDecode } from "jwt-decode";
import { authFetch, getAccessToken } from "../utils/auth";
import { createNotificationInbox, getNotificationTarget, onWindowReturn } from "../utils/orderNotifications";

export const NotificationContext = createContext(null);

const POLL_INTERVAL = 30000;
const RECONNECT_BASE_DELAY = 1000;
const RECONNECT_MAX_DELAY = 30000;
const STABLE_CONNECTION_DURATION = 30000;
const AUTHENTICATION_CLOSE_CODE = 4401;

const baseUrl = (import.meta.env.VITE_DJANGO_BASE_URL || window.location.origin).replace(/\/$/, "");
const inboxUrl = `${baseUrl}/api/chat/notifications/`;

export function notificationIcon({ isNew, tone }) {
    const Icon = isNew ? ShoppingBag : { success: CircleCheck, error: CircleAlert, pending: Bell }[tone];
    const color = { success: "#16a34a", error: "#dc3f32", pending: "#b45309" }[tone];
    return createElement(Icon, { "aria-hidden": true, color, size: 18, strokeWidth: 2.5 });
}

function showOrderToast(item, openNotification) {
    const { eventKey, title, tone, reason } = item;
    toast[tone === "pending" ? "info" : tone](title, {
        toastId: eventKey,
        shortTitle: "Order update",
        message: reason ? `Reason: ${reason}` : undefined,
        action: { label: "View Order", onClick: () => openNotification(item) },
    });
}

function readUser(token) {
    if (!token) return null;
    try {
        const user = jwtDecode(token);
        return user.exp && user.exp * 1000 <= Date.now() ? null : user;
    } catch {
        return null;
    }
}

export default function useOrderStatusNotifications() {
    const [accessToken, setAccessToken] = useState(getAccessToken);
    const navigate = useNavigate();
    const navigateRef = useRef(navigate);
    const refreshRef = useRef(null);
    useEffect(() => { navigateRef.current = navigate; }, [navigate]);

    useEffect(() => {
        const updateToken = () => setAccessToken(getAccessToken());
        window.addEventListener("auth:changed", updateToken);
        window.addEventListener("storage", updateToken);
        return () => {
            window.removeEventListener("auth:changed", updateToken);
            window.removeEventListener("storage", updateToken);
        };
    }, []);

    const user = readUser(accessToken);
    const isAdmin = Boolean(user?.is_staff || user?.is_superuser);
    const userId = user?.user_id ?? user?.sub ?? user?.username;
    const role = isAdmin ? "admin" : "customer";
    const session = useMemo(() => {
        const alerts = createToastQueue();
        const inbox = createNotificationInbox(item => {
            alerts.add(item.eventKey, () => showOrderToast(item, openNotification));
        }, alerts.dismiss, { role, storageKey: userId == null ? null : `order-notifications:${role}:${userId}` });

        async function markRead(item) {
            if (item) alerts.dismiss(item.eventKey);
            else alerts.clear();
            const { items, unreadCount } = inbox.getSnapshot();
            if (!unreadCount || item?.read) return;
            const selection = item ? { id: item.id } : { through: Math.max(...items.map(row => row.id)) };
            try {
                const response = await authFetch(inboxUrl + "read/", {
                    method: "POST",
                    body: JSON.stringify(selection),
                });
                if (response.ok) inbox.confirmRead(selection, item?.eventKey);
            } catch {
                // An unconfirmed read stays available for retry.
            }
        }

        function openNotification(item) {
            const current = inbox.getSnapshot().items.find(row => row.eventKey === item.eventKey);
            if (!current) return;
            markRead(current);
            refreshRef.current?.();
            const target = getNotificationTarget(item, role);
            // Both detail views reload on a new location key, including same-path replacements.
            navigateRef.current(target, { replace: window.location.pathname.replace(/\/$/, "") === target.split("#")[0] });
        }

        return { userId, alerts, inbox, openNotification, markAllRead: () => markRead() };
    }, [userId, role]);

    const inbox = useSyncExternalStore(session.inbox.subscribe, session.inbox.getSnapshot);

    useEffect(() => session.alerts.clear, [session]);

    useEffect(() => {
        if (session.userId == null) return;
        const configuredUrl = import.meta.env.VITE_ORDER_STATUS_WS_URL;
        const socketUrl = configuredUrl || `${baseUrl.replace(/^http/, "ws")}/ws/orders/status/`;

        let socket;
        let startTimer;
        let reconnectTimer;
        let stableTimer;
        let disposed = false;
        let reconnectAttempts = 0;
        let request;
        let refreshPending = false;
        const poll = async (liveOrder) => {
            if (disposed || getAccessToken() !== accessToken) return;
            if (request) {
                refreshPending = true;
                return;
            }
            request = new AbortController();
            const timeout = window.setTimeout(() => request.abort(), POLL_INTERVAL);
            try {
                const options = { signal: request.signal, cache: "no-store" };
                const snapshots = liveOrder?.id ? [liveOrder] :
                    authFetch(`${baseUrl}/api/orders/${role}/orders/?notifications=1`, options)
                        .then(response => response.ok ? response.json() : []).catch(() => []);
                const [response, orders] = await Promise.all([authFetch(inboxUrl, options), snapshots]);
                if (!response.ok) return;
                const data = await response.json();
                if (!disposed && Array.isArray(data.items)) session.inbox.reconcile(data, Array.isArray(orders) ? orders : []);
            } catch {
                // Retain the previous snapshot until the next successful request.
            } finally {
                window.clearTimeout(timeout);
                request = null;
                if (refreshPending) {
                    refreshPending = false;
                    poll();
                }
            }
        };

        const handleMessage = (event) => {
            if (disposed) return;

            try {
                const update = JSON.parse(event.data);
                if (update?.type === "notifications_read") return poll();
                if (!["order_status", "order_created", "order_update"].includes(update?.type)) return;
                if (update.type === "order_created" && !isAdmin) return;
                poll(update.snapshot);
                if (update.type !== "order_update") {
                    window.dispatchEvent(new CustomEvent("order:status", { detail: update }));
                }
            } catch (error) {
                console.error("Invalid order status websocket payload:", error);
            }
        };

        const scheduleReconnect = () => {
            if (disposed) return;

            const delay = Math.min(
                RECONNECT_BASE_DELAY * (2 ** reconnectAttempts),
                RECONNECT_MAX_DELAY,
            );
            reconnectAttempts += 1;
            reconnectTimer = window.setTimeout(connect, delay);
        };

        const connect = () => {
            if (disposed) return;

            try {
                const nextSocket = new WebSocket(
                    `${socketUrl}?token=${encodeURIComponent(accessToken)}`,
                );
                socket = nextSocket;

                nextSocket.addEventListener("open", () => {
                    if (disposed) {
                        nextSocket.close(1000, "No active notification listener");
                        return;
                    }

                    if (reconnectAttempts) poll();
                    stableTimer = window.setTimeout(() => {
                        reconnectAttempts = 0;
                    }, STABLE_CONNECTION_DURATION);
                });
                nextSocket.addEventListener("message", handleMessage);
                nextSocket.addEventListener("error", () => {
                    if (!disposed) {
                        console.warn("Order status WebSocket connection failed.");
                    }
                });
                nextSocket.addEventListener("close", (event) => {
                    window.clearTimeout(stableTimer);
                    if (disposed || event.code === AUTHENTICATION_CLOSE_CODE) return;

                    scheduleReconnect();
                });
            } catch {
                scheduleReconnect();
            }
        };

        // Deferring setup lets React Strict Mode cancel its development-only first effect.
        startTimer = window.setTimeout(() => {
            poll();
            connect();
        }, 0);
        const interval = window.setInterval(poll, POLL_INTERVAL);
        refreshRef.current = poll;
        const stopResume = onWindowReturn(poll);
        window.addEventListener("online", poll);

        return () => {
            disposed = true;
            window.clearInterval(interval);
            refreshRef.current = null;
            stopResume();
            window.removeEventListener("online", poll);
            request?.abort();
            window.clearTimeout(startTimer);
            window.clearTimeout(reconnectTimer);
            window.clearTimeout(stableTimer);
            if (socket && socket.readyState <= WebSocket.OPEN) {
                socket.close(1000, "Notification listener removed");
            }
        };
    }, [accessToken, isAdmin, role, session]);

    return userId == null ? null : {
        ...inbox,
        refresh: () => refreshRef.current?.(),
        reconcileOrder: session.inbox.reconcileOrder,
        openNotification: session.openNotification,
        markAllRead: session.markAllRead,
    };
}
