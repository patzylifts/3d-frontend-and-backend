import { createElement, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { Bell, CircleAlert, CircleCheck, ShoppingBag } from "lucide-react";
import { jwtDecode } from "jwt-decode";
import { authFetch, getAccessToken } from "../utils/auth";
import { createOrderTracker } from "../utils/orderNotifications";

const POLL_INTERVAL = 30000;
const RECONNECT_BASE_DELAY = 1000;
const RECONNECT_MAX_DELAY = 30000;
const STABLE_CONNECTION_DURATION = 30000;
const AUTHENTICATION_CLOSE_CODE = 4401;

function showOrderToast(id, update, isAdmin, navigate, active) {
    const { key, message, tone, reason } = update;
    const isNew = key === "new";
    const toastId = isNew ? `new-order-${id}` : `order-update-${id}-${key}`;
    if (active.has(toastId) || toast.isActive(toastId)) return;

    const list = isAdmin ? "/admin/orders" : "/orders";
    const target = id ? `${list}/${encodeURIComponent(id)}` : list;
    const orderLabel = id ? `Order #${id}` : "Order";
    const title = isNew ? `New ${orderLabel}` : `${orderLabel}: ${message}`;
    const Icon = isNew ? ShoppingBag : { success: CircleCheck, error: CircleAlert, pending: Bell }[tone];
    const content = reason
        ? createElement("div", { className: "order-status-toast__content" },
            createElement("strong", null, title),
            createElement("p", { className: "order-status-toast__reason" }, `Reason: ${reason}`))
        : title;

    active.add(toastId);
    toast(content, {
        toastId,
        role: "button",
        onClick: () => {
            toast.dismiss(toastId);
            navigate.current(target, { replace: window.location.pathname.replace(/\/$/, "") === target });
        },
        onClose: () => active.delete(toastId),
        type: tone === "pending" ? "default" : tone,
        icon: createElement(Icon, { "aria-hidden": true }),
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
    const session = useMemo(() => {
        if (userId == null) return null;
        const active = new Set();
        const tracker = createOrderTracker(isAdmin, (id, update) =>
            showOrderToast(id, update, isAdmin, navigateRef, active));
        return { active, tracker };
    }, [userId, isAdmin]);

    useEffect(() => {
        if (!session) return;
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
        if (!session) return;
        const { tracker } = session;

        const configuredUrl = import.meta.env.VITE_ORDER_STATUS_WS_URL;
        const djangoBaseUrl = import.meta.env.VITE_DJANGO_BASE_URL;
        const defaultBaseUrl = `${window.location.protocol}//${window.location.host}`;
        const baseUrl = (djangoBaseUrl || defaultBaseUrl).replace(/\/$/, "");
        const socketUrl = configuredUrl || `${baseUrl.replace(/^http/, "ws")}/ws/orders/status/`;

        let socket;
        let startTimer;
        let reconnectTimer;
        let stableTimer;
        let disposed = false;
        let reconnectAttempts = 0;
        let request;
        const changedDuringRequest = new Set();
        const role = isAdmin ? "admin" : "customer";
        const poll = async () => {
            if (disposed || request || getAccessToken() !== accessToken) return;
            changedDuringRequest.clear();
            request = new AbortController();
            const timeout = window.setTimeout(() => request.abort(), POLL_INTERVAL);
            try {
                const response = await authFetch(`${baseUrl}/api/orders/${role}/orders/?notifications=1`, {
                    signal: request.signal,
                });
                if (!response.ok) return;
                const rows = await response.json();
                if (!disposed && Array.isArray(rows)) tracker.reconcile(rows, changedDuringRequest);
            } catch {
                // Retain the previous snapshot until the next successful request.
            } finally {
                window.clearTimeout(timeout);
                request = null;
            }
        };

        const handleMessage = (event) => {
            if (disposed) return;

            try {
                const update = JSON.parse(event.data);
                if (!["order_status", "order_created", "order_update"].includes(update?.type)) return;
                if (update.type === "order_created" && !isAdmin) return;
                tracker.receive(update);
                if (request) changedDuringRequest.add(String(update.order_id));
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

        return () => {
            disposed = true;
            window.clearInterval(interval);
            request?.abort();
            window.clearTimeout(startTimer);
            window.clearTimeout(reconnectTimer);
            window.clearTimeout(stableTimer);
            if (socket && socket.readyState <= WebSocket.OPEN) {
                socket.close(1000, "Notification listener removed");
            }
        };
    }, [accessToken, isAdmin, session]);
}
