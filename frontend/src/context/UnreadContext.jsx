import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
} from "react";
import { authFetch, getAccessToken } from "../utils/auth";

const UnreadContext = createContext(null);
const BASEURL = import.meta.env.VITE_DJANGO_BASE_URL;

export function UnreadProvider({ children }) {
    const [unreadMessages, setUnreadMessages] = useState(0);
    const [supportUnreadMessages, setSupportUnreadMessages] = useState(0);
    const [unreadByOrder, setUnreadByOrder] = useState({});
    const unreadOrderRequestRef = useRef(0);

    const fetchUnread = useCallback(async () => {
        if (!getAccessToken()) {
            setUnreadMessages(0);
            setUnreadByOrder({});
            return;
        }

        try {
            const response = await authFetch(`${BASEURL}/api/chat/unread/`);
            if (!response.ok) return;
            const data = await response.json();
            setUnreadMessages(Number(data.total_unread) || 0);
        } catch (error) {
            console.error("Failed to fetch order-chat unread count:", error);
        }
    }, []);

    const fetchUnreadOrders = useCallback(async () => {
        const requestId = ++unreadOrderRequestRef.current;
        if (!getAccessToken()) {
            setUnreadByOrder({});
            return;
        }
        try {
            const response = await authFetch(`${BASEURL}/api/chat/unread/orders/`);
            if (!response.ok) return;
            const rows = await response.json();
            if (requestId !== unreadOrderRequestRef.current) return;
            setUnreadByOrder(Object.fromEntries((Array.isArray(rows) ? rows : []).map((row) => [String(row.order), Number(row.unread) || 0])));
        } catch (error) {
            console.error("Failed to fetch per-order unread chat counts:", error);
        }
    }, []);

    const fetchSupportUnread = useCallback(async () => {
        if (!getAccessToken()) {
            setSupportUnreadMessages(0);
            return;
        }

        try {
            const response = await authFetch(`${BASEURL}/api/chat/support/unread/`);
            if (!response.ok) return;
            const data = await response.json();
            setSupportUnreadMessages(Number(data.total_unread) || 0);
        } catch (error) {
            console.error("Failed to fetch support unread count:", error);
        }
    }, []);

    useEffect(() => {
        void fetchUnread();
        void fetchUnreadOrders();
        void fetchSupportUnread();

        const interval = setInterval(() => {
            void fetchUnread();
            void fetchUnreadOrders();
            void fetchSupportUnread();
        }, 10000);

        const handleAuthChange = () => {
            void fetchUnread();
            void fetchUnreadOrders();
            void fetchSupportUnread();
        };

        const handleVisibility = () => {
            if (document.visibilityState === "visible") {
                void fetchUnread();
                void fetchUnreadOrders();
            }
        };

        window.addEventListener("auth:changed", handleAuthChange);
        window.addEventListener("auth:logout", handleAuthChange);
        document.addEventListener("visibilitychange", handleVisibility);

        return () => {
            clearInterval(interval);
            window.removeEventListener("auth:changed", handleAuthChange);
            window.removeEventListener("auth:logout", handleAuthChange);
            document.removeEventListener("visibilitychange", handleVisibility);
        };
    }, [fetchUnread, fetchUnreadOrders, fetchSupportUnread]);

    return (
        <UnreadContext.Provider
            value={{
                unreadMessages,
                setUnreadMessages,
                fetchUnread,
                unreadByOrder,
                fetchUnreadOrders,
                supportUnreadMessages,
                setSupportUnreadMessages,
                fetchSupportUnread,
            }}
        >
            {children}
        </UnreadContext.Provider>
    );
}

export function useUnread() {
    const context = useContext(UnreadContext);
    if (!context) {
        throw new Error("useUnread must be used within an UnreadProvider.");
    }
    return context;
}
