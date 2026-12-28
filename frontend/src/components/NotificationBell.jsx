import { useContext, useEffect, useRef, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { NotificationContext, notificationIcon } from "../hooks/useOrderStatusNotifications";

const filters = ["All", "Unread", "Orders", "Quotations"];
const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function timeAgo(timestamp, now) {
    const minutes = Math.floor((now - timestamp) / 60000);
    if (minutes < 1) return "Just now";
    if (minutes < 60) return relative.format(-minutes, "minute");
    if (minutes < 1440) return relative.format(-Math.floor(minutes / 60), "hour");
    return relative.format(-Math.floor(minutes / 1440), "day");
}

function NotificationPanel({ items, unreadCount, markAllRead, openNotification }) {
    const [filter, setFilter] = useState("All");
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 60000);
        return () => window.clearInterval(timer);
    }, []);

    const visible = items.filter(item => filter === "All" ||
        (filter === "Unread" ? !item.read : item.category === filter));

    return (
        <section
            id="order-notifications"
            aria-label="Notifications"
            className="fixed right-2 top-20 z-50 flex w-[380px] max-w-[calc(100vw-1rem)] max-h-[min(32rem,calc(100dvh-6rem))] flex-col overflow-hidden rounded-2xl border border-[#eedcc3] bg-white text-[#502e1c] shadow-xl sm:absolute sm:right-0 sm:top-full sm:mt-5 sm:w-[420px]"
        >
            <div className="flex items-center justify-between gap-2 px-4 pt-4 sm:px-5">
                <h2 className="text-lg font-bold">Notifications</h2>
                <button
                    type="button"
                    disabled={!unreadCount}
                    onClick={markAllRead}
                    className="rounded-full border border-[#efcfac] bg-[#fff8ef] px-3 py-1.5 text-xs font-semibold text-[#844414] transition-colors enabled:hover:bg-[#fbe9d2] disabled:opacity-50"
                >
                    Mark all as read
                </button>
            </div>
            <div role="group" aria-label="Filter notifications" className="mt-2 flex justify-between border-b border-[#f3e1c6] px-4 sm:px-5">
                {filters.map(name => (
                    <button
                        type="button"
                        key={name}
                        aria-pressed={name === filter}
                        onClick={() => setFilter(name)}
                        className="border-b-2 border-transparent px-1 py-2.5 text-xs font-semibold text-[#795e50] transition-colors hover:text-[#844414] aria-pressed:border-[#d67b27] aria-pressed:text-[#844414] sm:text-sm"
                    >
                        {name}
                    </button>
                ))}
            </div>
            <div key={filter} className="divide-y divide-[#f3e7d7] overflow-y-auto overscroll-contain">
                {visible.map(item => (
                    <button
                        type="button"
                        key={item.eventKey}
                        onClick={() => openNotification(item)}
                        className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#fbefdf] focus-visible:outline-offset-[-3px] sm:px-5 ${item.read ? "bg-white" : "bg-[#fffaf2]"}`}
                    >
                        <span className="relative grid size-10 shrink-0 place-items-center rounded-full border border-[#f1e1ca] bg-[#fcf5e9]">
                            {notificationIcon(item)}
                            {!item.read && (
                                <span className="absolute right-0 top-0 size-2.5 rounded-full bg-[#d67b27] ring-2 ring-white">
                                    <span className="sr-only">Unread</span>
                                </span>
                            )}
                        </span>
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                            <strong className="block text-sm">{item.title}</strong>
                            <span className="mt-1 block text-xs text-[#795e50]">
                                {timeAgo(item.timestamp, now)} · {item.category}
                            </span>
                            {item.reason && (
                                <span className="mt-2 block rounded-lg border border-[#efdfc9] bg-white px-3 py-2 text-xs leading-relaxed">
                                    Reason: {item.reason}
                                </span>
                            )}
                        </span>
                    </button>
                ))}
                {!visible.length && (
                    <p className="flex flex-col items-center gap-2 px-4 py-8 text-sm text-[#795e50]">
                        <BellOff size={20} aria-hidden="true" />
                        {filter === "Unread" ? "No unread notifications" : "No notifications yet"}
                    </p>
                )}
            </div>
        </section>
    );
}

export default function NotificationBell() {
    const notifications = useContext(NotificationContext);
    const [open, setOpen] = useState(false);
    const root = useRef(null);
    const trigger = useRef(null);

    useEffect(() => {
        if (!open) return;
        const outside = event => {
            if (!root.current?.contains(event.target)) setOpen(false);
        };
        const escape = event => {
            if (event.key !== "Escape") return;
            setOpen(false);
            trigger.current?.focus();
        };
        document.addEventListener("pointerdown", outside, true);
        document.addEventListener("focusin", outside);
        document.addEventListener("keydown", escape);
        return () => {
            document.removeEventListener("pointerdown", outside, true);
            document.removeEventListener("focusin", outside);
            document.removeEventListener("keydown", escape);
        };
    }, [open]);

    if (!notifications) return null;
    const { unreadCount } = notifications;
    return (
        <div className="relative" ref={root}>
            <button
                ref={trigger}
                type="button"
                aria-label="Notifications"
                aria-expanded={open}
                aria-controls={open ? "order-notifications" : undefined}
                onClick={() => {
                    if (!open) notifications.refresh();
                    setOpen(value => !value);
                }}
                className="flex cursor-pointer rounded-full p-2 text-[#844414] transition-colors hover:bg-[#fff8ef] hover:text-[#d67b27] aria-expanded:bg-[#fff3e3]"
            >
                <span className="relative">
                    <Bell size={24} strokeWidth={2.5} aria-hidden="true" />
                    {unreadCount > 0 && (
                        <span className="absolute -top-2 -right-2.5 bg-[#d67b27] text-white text-[10px] font-black min-w-5 h-5 flex items-center justify-center rounded-full ring-2 ring-white">
                            {unreadCount > 99 ? "99+" : unreadCount}
                        </span>
                    )}
                </span>
            </button>
            {open && <NotificationPanel {...notifications} />}
        </div>
    );
}
