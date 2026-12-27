import { createContext, createElement, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { Bell, CircleAlert, CircleCheck, ShoppingBag } from "lucide-react";
import { jwtDecode } from "jwt-decode";
import { authFetch, getAccessToken } from "../utils/auth";
import { createNotificationInbox, getNotificationTarget } from "../utils/orderNotifications";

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

function showOrderToast(item, openNotification, active) {
    const { eventKey: toastId, title, tone, reason } = item;
    const content = reason
        ? createElement("div", { className: "order-status-toast__content" },
            createElement("strong", null, title),
            createElement("p", { className: "order-status-toast__reason" }, `Reason: ${reason}`))
        : title;

    active.add(toastId);
    toast(content, {
        toastId,
        role: "button",
        onClick: () => openNotification(item),
        onClose: () => active.delete(toastId),
        type: tone === "pending" ? "default" : tone,
        icon: notificationIcon(item),
        className: `order-status-toast order-status-toast--${tone}`,
        progressClassName: `order-status-toast__progress--${tone}`,
        autoClose: 6000,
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
        const active = new Set();
        const inbox = createNotificationInbox(item => {
            if (!active.has(item.eventKey) && !toast.isActive(item.eventKey)) {
                showOrderToast(item, openNotification, active);
            }
        }, key => {
            if (active.has(key)) toast.dismiss(key);
        });

        async function markRead(item) {
            if (item) toast.dismiss(item.eventKey);
            else active.forEach(id => toast.dismiss(id));
            const { items, unreadCount } = inbox.getSnapshot();
            if (!unreadCount || item?.read) return;
            const selection = item ? { id: item.id } : { through: items[0].id };
            try {
                const response = await authFetch(inboxUrl + "read/", {
                    method: "POST",
                    body: JSON.stringify(selection),
                });
                if (response.ok) inbox.confirmRead(selection);
            } catch {
                // An unconfirmed read stays available for retry.
            }
        }

        function openNotification(item) {
            markRead(item);
            const target = getNotificationTarget(item, role);
            // Both detail views reload on a new location key, including same-path replacements.
            navigateRef.current(target, { replace: window.location.pathname.replace(/\/$/, "") === target });
        }

        return { userId, active, inbox, openNotification, markAllRead: () => markRead() };
    }, [userId, role]);

    const inbox = useSyncExternalStore(session.inbox.subscribe, session.inbox.getSnapshot);

    useEffect(() => {
        if (session.userId == null) return;
        // Toastify already gives each toast tabIndex=0 and stops clicks on its close button.
        const activate = (event) => {
            if (!session.active.has(event.target.id) || !["Enter", " "].includes(event.key)) return;
            event.preventDefault();
            event.target.click();
        };
        window.addEventListener("keydown", activate);
        return () => {
            window.removeEventListener("keydown", activate);
            session.active.forEach(id => toast.dismiss(id));
        };
    }, [session]);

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
        const poll = async () => {
            if (disposed || getAccessToken() !== accessToken) return;
            if (request) {
                refreshPending = true;
                return;
            }
            request = new AbortController();
            const timeout = window.setTimeout(() => request.abort(), POLL_INTERVAL);
            try {
                const response = await authFetch(inboxUrl, { signal: request.signal, cache: "no-store" });
                if (!response.ok) return;
                const data = await response.json();
                if (!disposed && Array.isArray(data.items)) session.inbox.reconcile(data);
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
                poll();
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
        window.addEventListener("focus", poll);
        window.addEventListener("online", poll);

        return () => {
            disposed = true;
            window.clearInterval(interval);
            window.removeEventListener("focus", poll);
            window.removeEventListener("online", poll);
            request?.abort();
            window.clearTimeout(startTimer);
            window.clearTimeout(reconnectTimer);
            window.clearTimeout(stableTimer);
            if (socket && socket.readyState <= WebSocket.OPEN) {
                socket.close(1000, "Notification listener removed");
            }
        };
    }, [accessToken, isAdmin, session]);

    return userId == null ? null : {
        ...inbox,
        openNotification: session.openNotification,
        markAllRead: session.markAllRead,
    };
}
