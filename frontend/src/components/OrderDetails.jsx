import { ArrowLeft, Box, Cake, ChevronDown, CircleAlert, ReceiptText, Truck } from "lucide-react";
import { getOrderStatusLabel } from "../utils/orderStatus";
import { getCakePreviewImage } from "../utils/cakePreviewSnapshot";
import { getMediaUrl } from "../utils/media";
import { cakeColors } from "../contexts/Customization";
import { CAKE_TEXTURES } from "./cake/cakeTextures";
import CustomCakeDetails from "./CustomCakeDetails";
import CandleCharges from "./CandleCharges";

const card = "min-w-0 rounded-2xl border border-[#EADFCF] bg-white p-4 shadow-xs sm:p-6";
const money = value => "₱" + Number(value).toLocaleString("en-PH", {
    minimumFractionDigits: Number(value) % 1 ? 2 : 0, maximumFractionDigits: 2,
});
const placed = order => new Date(order.created_at).toLocaleDateString();
const title = value => value?.replaceAll("_", " ").replace(/\b\w/g, c => c.toUpperCase());

const getStatusColor = (status) => {
    switch (status) {
        case "completed":
        case "delivered":
            return "bg-emerald-50 text-emerald-700 border-emerald-200";
        case "pending_review":
        case "awaiting_downpayment":
            return "bg-amber-50 text-amber-700 border-amber-200";

        case "awaiting_customer_response":
            return "bg-sky-50 text-sky-700 border-sky-200";
        case "cancelled":
        case "rejected":
            return "bg-rose-50 text-rose-700 border-rose-200";
        default:
            return "bg-stone-50 text-stone-700 border-stone-200";
    }
};

const getPaymentColor = (status) => {
    if (status === "paid") return "bg-emerald-50 text-emerald-700 border-emerald-200";
    if (status === "partial") return "bg-sky-50 text-sky-700 border-sky-200";
    return "bg-rose-50 text-rose-700 border-rose-200";
};

export function OrderHeader({ order, onBack, admin }) {
    const badge = `rounded-full border px-3 py-1 font-black uppercase ${admin ? "text-[11px]" : "text-xs tracking-wider"}`;
    return <header className={card + " flex flex-wrap items-center justify-between gap-3"}>
        <div>
            <button type="button" onClick={onBack} className={`-mt-2 inline-flex min-h-10 items-center gap-1.5 font-bold text-[#8D471D] hover:underline ${admin ? "text-base" : "text-xs"}`}>
                <ArrowLeft size={16} aria-hidden />{admin ? "Back to Orders" : "Back to My Orders"}
            </button>
            <h1 className={`mt-1 text-2xl font-black ${admin ? "" : "tracking-tight"}`}>Order #{order.id}</h1>
            <p className="mt-1 text-xs text-stone-600">Placed At: {placed(order)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
            <span className={badge + " " + getStatusColor(order.status)}>{getOrderStatusLabel(order.status)}</span>
            <span className={badge + " " + getPaymentColor(order.payment_status)}>{order.payment_status}</span>
        </div>
    </header>;
}

function Section({ id, icon: Icon, title, admin, children }) {
    return <section id={id} className={id ? card + " scroll-mt-24" : card}>
        <h2 className={`mb-5 flex items-center gap-2 border-b border-[#EEE6DA] pb-4 ${admin ? "font-black" : "text-lg font-bold"}`}>
            <Icon size={21} className="shrink-0 text-[#A25A25]" aria-hidden />{title}
        </h2>
        {children}
    </section>;
}

function Specs({ design }) {
    const { _design: style = {}, _tierColors: colors } = design.topping_layout || {};
    const flavors = [...new Set(Object.values(design.tier_flavors || {}))];
    const color = colors?.customizeCakeColorPerTier ? "Per tier"
        : colors && !colors.tiers?.some(t => t.cakeColorOverride) && !style.texture ? "Default"
        : title(cakeColors.find(c => c.color === design.cake_color)?.name) || design.cake_color || "Default";
    const specs = [
        ["Shape", title(design.shape)],
        ["Flavor", flavors.length > 1 ? flavors.length + " flavors" : flavors[0] || design.flavor],
        ["Design style", [title(style.style || design.design_style || "simple"), title(style.theme)].filter(Boolean).join(" · ")],
        ["Cake color", color],
        ["Texture", CAKE_TEXTURES[style.texture]?.label || "Default"],
    ];
    return <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        {specs.map(([label, value]) => <div key={label}>
            <dt className="text-xs text-stone-600">{label}</dt>
            <dd className="mt-0.5 font-medium text-stone-900">{value}</dd>
        </div>)}
    </dl>;
}

export function OrderedItems({ items, onPreview, renderReview, admin }) {
    return <Section admin={admin} icon={Cake} title={`Items Ordered (${items.length} ${items.length === 1 ? "item" : "items"})`}>
        <div className="divide-y divide-[#EEE6DA]">
            {items.map(item => {
                const design = item.customization;
                const custom = design?.shape && !design.uploaded_cake;
                const image = getCakePreviewImage(design) || getMediaUrl(item.product_image || design?.images?.[0]?.image || design?.images?.[0]?.image_url || design?.image, import.meta.env.VITE_DJANGO_BASE_URL);
                return <article key={item.id} className={`grid grid-cols-[5.75rem_minmax(0,1fr)] items-start gap-4 py-5 first:pt-0 last:pb-0 sm:gap-x-6 ${custom ? "sm:grid-cols-[9rem_minmax(0,1fr)]" : ""}`}>
                    <div className={custom ? "space-y-2 sm:row-span-2" : admin && design ? "space-y-2 whitespace-normal break-keep [overflow-wrap:normal]" : "w-20 space-y-2"}>
                        <div className="grid aspect-square place-items-center overflow-hidden rounded-xl border border-[#EADFCF] bg-[#FCF9F2]">
                            {image ? <img src={image} alt={item.product_name} loading="lazy" className={"size-full " + (custom ? "object-contain" : "object-cover")} />
                                : <Cake size={32} aria-hidden className="text-[#A25A25]" />}
                        </div>
                        {design && <button type="button" onClick={() => onPreview(item.id)}
                            className={`flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-[#C7A98D] px-1 py-2 text-xs text-[#78401D] hover:bg-[#FCF8EE] ${admin ? "font-bold" : "font-semibold"}`}>
                            {custom ? <><Box size={16} aria-hidden />View 3D</> : "View Customization"}
                        </button>}
                    </div>
                    <div className={`flex flex-wrap justify-between gap-2 ${admin ? "" : "text-sm"}`}>
                        <div className="min-w-0 flex-1 basis-40">
                            <h3 className={admin ? "font-bold" : "font-bold leading-tight"}>{item.product_name}</h3>
                            {custom && <p className="mt-1 text-sm text-stone-600">{[design.tier, design.size].filter(Boolean).join(" · ")}</p>}
                        </div>
                        <div className="ml-auto text-right tabular-nums">
                            <p className={admin ? "font-black" : "font-extrabold"}>{money(item.subtotal)}</p>
                            <p className={`mt-1 text-stone-600 ${admin ? "" : "text-xs font-semibold"}`}>Qty: {item.quantity}{item.quantity > 1 && " × " + money(item.price)}</p>
                        </div>
                    </div>
                    {custom && <div className="col-span-full sm:col-start-2">
                        <Specs design={design} />
                        <details className="group mt-2">
                            <summary className="flex min-h-10 w-fit cursor-pointer list-none items-center gap-1 text-xs font-semibold text-[#92430F] hover:underline">
                                <span className="group-open:hidden">View more details</span>
                                <span className="hidden group-open:inline">Hide details</span>
                                <ChevronDown size={16} className="group-open:rotate-180" aria-hidden />
                            </summary>
                            <CustomCakeDetails design={design} quantity={item.quantity} />
                        </details>
                    </div>}
                    {renderReview && item.product && <div className="col-span-full">{renderReview(item)}</div>}
                </article>;
            })}
        </div>
    </Section>;
}

export function DeliveryDetails({ order, admin, children }) {
    const address = order.full_address || [order.street, order.barangay, order.city, order.province, order.region, order.postal_code].filter(Boolean).join(", ");
    const fields = [
        ["Date", order.delivery_date ? new Date(order.delivery_date + "T00:00:00").toLocaleDateString() : "TBD"],
        ["Time", order.delivery_time || "TBD"],
        ["Recipient", order.full_name || order.user_name],
        ["Contact Number", order.formatted_phone || order.phone],
        ["Delivery Address for this Order", address || "No delivery address available"],
    ];
    if (admin) fields.push(["Customer email", order.customer_email]);
    if (order.order_notes) fields.push([admin ? "Special Instructions" : "Your Notes", order.order_notes]);
    return <Section id="delivery-details" admin={admin} icon={Truck} title="Delivery Details">
        <dl className="grid grid-cols-2 gap-4 rounded-xl border border-[#EEE6DA] bg-[#FCF9F3] p-4">
            {fields.map(([label, value], i) => <div key={label} className={i >= 4 ? "col-span-full" : ""}>
                <dt className={`text-stone-600 ${admin ? "text-sm" : "text-xs font-bold uppercase tracking-wider"}`}>{label}</dt>
                <dd className={`mt-1 whitespace-pre-wrap font-bold text-stone-900 ${admin ? "text-sm" : "text-xs"}`}>{value || "N/A"}</dd>
            </div>)}
        </dl>
        {children}
    </Section>;
}

export function OrderSummary({ order, balance, admin, children }) {
    const rows = [
        ["Subtotal", money(order.subtotal ?? order.total_amount)],
        ["Delivery Fee", order.delivery_fee == null ? "Arranged separately" : money(order.delivery_fee)],
        ["Estimated Tax", order.estimated_tax == null ? "Not itemized" : money(order.estimated_tax)],
    ];
    return <Section admin={admin} icon={ReceiptText} title="Order Summary">
        <dl className="space-y-3 text-sm text-stone-700 tabular-nums [&>div]:flex [&>div]:items-baseline [&>div]:justify-between [&>div]:gap-3 [&_dd]:text-right">
            {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            <div className={`border-t border-[#EEE6DA] pt-4 text-[#542E19] ${admin ? "text-xl font-black" : "font-medium"}`}><dt>Total Amount:</dt><dd className={admin ? "" : "text-base font-black"}>{money(order.total_amount)}</dd></div>
            {balance != null && <div className="font-bold"><dt>Remaining Balance:</dt><dd className="text-base font-black">{money(balance)}</dd></div>}
            <div className="text-xs"><dt>Placed At:</dt><dd className="font-medium">{placed(order)}</dd></div>
        </dl>
        <div className="mt-4 space-y-3 empty:hidden">
            <CandleCharges items={order.items} />
            {children}
        </div>
    </Section>;
}

export function CancelOrder({ onCancel, banner = false }) {
    const description = <>
        <h2 className="flex items-center gap-2 text-sm font-black"><CircleAlert aria-hidden size={20} className="text-rose-800" />Cancel Order</h2>
        <p className="mt-2 text-xs text-stone-600">You can cancel this order before payment.</p>
    </>;
    return <section className={banner ? `${card} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between` : card}>
        {banner ? <div>{description}</div> : description}
        <button type="button" onClick={onCancel} className={`min-h-11 w-full rounded-lg border border-rose-700 px-3 font-bold text-rose-800 hover:bg-rose-50 ${banner ? "shrink-0 sm:w-auto" : "mt-4"}`}>Cancel Order</button>
    </section>;
}
