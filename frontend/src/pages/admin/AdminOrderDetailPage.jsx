// src/pages/admin/AdminOrderDetailPage.jsx
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { authFetch } from "../../utils/auth";
import { CancelOrder, DeliveryDetails, OrderedItems, OrderHeader, OrderSummary } from "../../components/OrderDetails";
import { CustomCakeModal } from "../../components/admin/CustomCakeModal";
import { FileText } from "lucide-react";
import { InvoiceModal } from "../customer/CustomerOrdersPage";
import RejectModal from "../../components/admin/RejectModal";
import Logistics from "../../components/Logistics";
import AdminQuotationPanel from "../../components/admin/AdminQuotationPanel";
import AdminCustomOrderInventoryPanel from "../../components/admin/AdminCustomOrderInventoryPanel";
import ChatBox from "../../components/chat/ChatBox";
import UpdateOrderStatusModal from "../../components/admin/UpdateOrderStatusModal";
import AdminDeliveryChangeRequests from "../../components/admin/AdminDeliveryChangeRequests";

export default function AdminOrderDetailPage() {
    const BASEURL = import.meta.env.VITE_DJANGO_BASE_URL;
    const { id } = useParams();
    const navigate = useNavigate();

    const [order, setOrder] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [showRejectModal, setShowRejectModal] = useState(false);
    const [showCakeModal, setShowCakeModal] = useState(false);
    const [selectedCakeId, setSelectedCakeId] = useState(null);
    const selectedCake = order?.items?.find((item) => item.id === selectedCakeId);
    const [statusToUpdate, setStatusToUpdate] = useState(null);
    const [showInvoiceModal, setShowInvoiceModal] = useState(false);

    const updateStatus = async (status) => {
        const res = await authFetch(
            `${BASEURL}/api/orders/admin/orders/${id}/update-status/`,
            {
                method: "PATCH",
                body: JSON.stringify({ status }),
            }
        );

        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
            throw new Error(
                data.error || "Failed to update order status. Please try again."
            );
        }

        if (data.order) {
            setOrder(data.order);
        }

        await fetchOrder();
    };

    const fetchOrder = async () => {
        try {
            const res = await authFetch(`${BASEURL}/api/orders/admin/orders/${id}/`);
            if (!res.ok) throw new Error("Failed to fetch order");
            const data = await res.json();
            setOrder(data);
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        window.scrollTo(0, 0);
        fetchOrder();
    }, [id]);

    const isUploadedCake = order?.items.some(
        (item) => item.customization?.uploaded_cake
    );
    const leftTopRef = useRef(null);
    const rightColumnRef = useRef(null);
    const quotationRef = useRef(null);
    const [placeInventoryInLeftColumn, setPlaceInventoryInLeftColumn] = useState(false);

    useLayoutEffect(() => {
        const left = leftTopRef.current;
        const right = rightColumnRef.current;
        const quotation = quotationRef.current;
        if (!quotation) {
            setPlaceInventoryInLeftColumn(false);
            return;
        }

        const desktop = window.matchMedia("(min-width: 64rem)");
        const updatePlacement = () => {
            const difference = right.offsetHeight - left.offsetHeight;
            // Keep inventory full-width for a compact quote even when other actions add height.
            const tallQuote = desktop.matches && quotation.offsetHeight > 200;
            setPlaceInventoryInLeftColumn((inLeft) => tallQuote && difference > (inLeft ? 140 : 180));
        };

        // Observe only the content above and beside inventory so form edits cannot move it.
        const observer = new ResizeObserver(updatePlacement);
        observer.observe(left);
        observer.observe(right);
        observer.observe(quotation);
        desktop.addEventListener("change", updatePlacement);
        updatePlacement();
        return () => {
            observer.disconnect();
            desktop.removeEventListener("change", updatePlacement);
        };
    }, [isUploadedCake, loading, error]);

    if (loading) return <div className="min-h-screen flex items-center justify-center font-black text-[#6E473B]">Loading...</div>;
    if (error) return <div className="min-h-screen flex items-center justify-center text-red-500">{error}</div>;
    if (!order) return null;

    const canProgressStatus = [
        "processing",
        "ready_for_delivery",
        "out_for_delivery",
    ].includes(order.status);
    const hasProcessingPayment =
        order.status === "processing" &&
        ["partial", "paid"].includes(order.payment_status);
    const canCancelOrder =
        ["awaiting_customer_response", "awaiting_downpayment", "processing"].includes(order.status) &&
        !hasProcessingPayment;

    const rejectOrderButton = (
        <button
            type="button"
            className="ml-auto rounded-lg border border-red-400 px-2 py-2 text-xs font-bold text-red-700 transition hover:bg-red-50 sm:px-3"
            onClick={() => setShowRejectModal(true)}
        >
            Reject order
        </button>
    );

    return (
        <div className="min-h-screen bg-[#FCF8EE] pb-10">
            <div className="mx-auto max-w-6xl space-y-5 px-3 pt-5 text-[#542E19] [overflow-wrap:anywhere] sm:px-6 lg:px-8">
                <OrderHeader order={order} admin onBack={() => navigate("/admin/orders")} />
                <div className={`grid grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-5 items-start ${placeInventoryInLeftColumn ? "lg:grid-rows-[auto_1fr]" : ""}`}>
                    <div ref={leftTopRef} className="order-1 flex min-w-0 flex-col gap-5 lg:col-start-1 lg:row-start-1">
                        <OrderedItems admin items={order.items} onPreview={id => { setSelectedCakeId(id); setShowCakeModal(true); }} />
                        <DeliveryDetails order={order} admin />
                        <AdminDeliveryChangeRequests order={order} onUpdated={fetchOrder} />
                    </div>
                    <aside ref={rightColumnRef} className={`order-2 flex w-full min-w-0 flex-col gap-5 lg:col-start-2 lg:row-start-1 ${placeInventoryInLeftColumn ? "lg:row-span-2" : "lg:row-span-1"}`}>
                        <OrderSummary admin order={order}>
                            <button
                                type="button"
                                onClick={() => setShowInvoiceModal(true)}
                                className="w-full px-3.5 py-2 rounded-xl text-xs font-bold text-stone-600 bg-white hover:bg-stone-50 border border-stone-200 transition-colors flex items-center justify-center gap-1.5"
                            >
                                <FileText className="w-3.5 h-3.5" /> Invoice PDF
                            </button>
                            {!isUploadedCake && order.status === "pending_review" && (
                                <div className="grid grid-cols-2 gap-2 [&>button]:w-full [&>button]:text-base">
                                    <button
                                        type="button"
                                        className="bg-[#6E473B] text-white py-2 rounded-lg font-bold hover:bg-[#513328] transition"
                                        onClick={() => setStatusToUpdate("awaiting_downpayment")}
                                    >
                                        Accept
                                    </button>
                                    {rejectOrderButton}
                                </div>
                            )}
                            {/* Status Progression */}
                            {canProgressStatus && (
                                <div className="space-y-3">
                                    <h4 className="font-bold text-[#6E473B]">
                                        Update Status
                                    </h4>

                                    {order.status === "processing" && (
                                        <button
                                            type="button"
                                            className="w-full rounded-xl bg-[#E6CCA2] py-2.5 font-bold text-[#6E473B] transition hover:bg-[#D9B982]"
                                            onClick={() => setStatusToUpdate("ready_for_delivery")}
                                        >
                                            Mark as Ready
                                        </button>
                                    )}

                                    {order.status === "ready_for_delivery" && (
                                        <button
                                            type="button"
                                            className="w-full rounded-xl bg-[#E6CCA2] py-2.5 font-bold text-[#6E473B] transition hover:bg-[#D9B982]"
                                            onClick={() => setStatusToUpdate("out_for_delivery")}
                                        >
                                            Out for Delivery
                                        </button>
                                    )}

                                    {order.status === "out_for_delivery" && (
                                        <button
                                            type="button"
                                            className="w-full rounded-xl bg-[#6E473B] py-2.5 font-bold text-white transition hover:bg-[#513328]"
                                            onClick={() => setStatusToUpdate("delivered")}
                                        >
                                            Mark as Delivered
                                        </button>
                                    )}
                                </div>
                            )}
                        </OrderSummary>
                        {isUploadedCake && (
                            <div ref={quotationRef} className="min-w-0">
                                <AdminQuotationPanel
                                    orderId={order.id}
                                    status={order.status}
                                    quotations={order.quotations || []}
                                    onQuotationSent={fetchOrder}
                                >
                                    {rejectOrderButton}
                                </AdminQuotationPanel>
                            </div>
                        )}
                        <Logistics order={order} />
                        {canCancelOrder && <CancelOrder onCancel={() => setStatusToUpdate("cancelled")} />}
                        {hasProcessingPayment && (
                            <p className="rounded-xl border border-[#E9C5C1] bg-[#FFF3F1] p-3 text-sm leading-relaxed text-[#9E3936]">
                                Note: This order has an existing partial or full payment and cannot be cancelled directly. Please follow the appropriate refund process.
                            </p>
                        )}
                    </aside>
                    <div className={`order-3 w-full min-w-0 self-start empty:hidden lg:col-start-1 lg:row-start-2 ${placeInventoryInLeftColumn ? "" : "lg:col-span-2"}`}>
                        <AdminCustomOrderInventoryPanel orderId={order.id} items={order.items || []} />
                    </div>
                </div>
            </div>
            <ChatBox
                orderId={id}
                isAdmin={true}
                quotations={order.quotations || []}
                onRefreshOrder={fetchOrder}
            />

            <InvoiceModal
                order={showInvoiceModal ? order : null}
                onClose={() => setShowInvoiceModal(false)}
            />

            <RejectModal isOpen={showRejectModal} onClose={() => setShowRejectModal(false)} onSubmit={async (reason) => {
                const res = await authFetch(`${BASEURL}/api/orders/admin/orders/${id}/review/`, { method: "PATCH", body: JSON.stringify({ status: "rejected", rejection_reason: reason }) });
                if (!res.ok) return alert("Error");
                setShowRejectModal(false);
                await fetchOrder();
            }} />

            <UpdateOrderStatusModal
                isOpen={Boolean(statusToUpdate)}
                currentStatus={order.status}
                nextStatus={statusToUpdate}
                onClose={() => setStatusToUpdate(null)}
                onConfirm={async (status) => {
                    if (status === "awaiting_downpayment" && order.status === "pending_review") {
                        const res = await authFetch(
                            `${BASEURL}/api/orders/admin/orders/${id}/review/`,
                            {
                                method: "PATCH",
                                body: JSON.stringify({
                                    status: "awaiting_downpayment",
                                }),
                            }
                        );

                        const data = await res.json().catch(() => ({}));

                        if (!res.ok) {
                            throw new Error(
                                data.error || "Failed to accept this order. Please try again."
                            );
                        }

                        if (data.order) {
                            setOrder(data.order);
                        }

                        await fetchOrder();
                        setStatusToUpdate(null);
                        return;
                    }

                    await updateStatus(status);
                    setStatusToUpdate(null);
                }}
            />

            <CustomCakeModal
                isOpen={showCakeModal}
                onClose={() => {
                    setShowCakeModal(false);
                    setSelectedCakeId(null);
                }}
                customization={selectedCake?.customization}
                orderId={order.id}
                orderItemId={selectedCake?.id}
            />
        </div>
    );
}
