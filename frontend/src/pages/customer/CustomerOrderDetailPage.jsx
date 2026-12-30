// src/pages/customer/CustomerOrderDetailPage.jsx | DO NOT REMOVE THIS!!!
import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import useOrderNotificationTarget from "../../hooks/useOrderNotificationTarget";
import { authFetch } from "../../utils/auth";
import { CancelOrder, DeliveryDetails, OrderedItems, OrderHeader, OrderSummary } from "../../components/OrderDetails";
import { CustomCakeModal } from "../../components/admin/CustomCakeModal";
import { AlertTriangle, CalendarDays, CheckCircle2 } from "lucide-react";
import { useCustomerDialog } from "../../context/CustomerDialogContext";
import Logistics from "../../components/Logistics";
import ProductReviewForm from "../../components/customer/ProductReviewForm";
import ChatBox from "../../components/chat/ChatBox";
import CustomerQuotationPanel from "../../components/customer/CustomerQuotationPanel";
import PrintablePaymentReceipt from "../../components/customer/PrintablePaymentReceipt";
import ExistingCheckoutModal from "../../components/customer/ExistingCheckoutModal";
import DeliveryChangeRequestModal from "../../components/customer/DeliveryChangeRequestModal";

export default function CustomerOrderDetailPage() {
    const BASEURL = import.meta.env.VITE_DJANGO_BASE_URL;
    const { id } = useParams();
    const navigate = useNavigate();
    const { showAlert, showConfirm } = useCustomerDialog();
    const [order, setOrder] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [payAmount, setPayAmount] = useState(0);
    const [tipAmount, setTipAmount] = useState(0);
    const [isCreatingCheckout, setIsCreatingCheckout] = useState(false);
    const [checkoutChoice, setCheckoutChoice] = useState(null);
    const [isReplacingCheckout, setIsReplacingCheckout] = useState(false);
    const [agreeNoRefund, setAgreeNoRefund] = useState(false);
    const [showCakeModal, setShowCakeModal] = useState(false);
    const [selectedCakeId, setSelectedCakeId] = useState(null);
    const selectedCake = order?.items?.find((item) => item.id === selectedCakeId);
    const [showImageModal, setShowImageModal] = useState(false);
    const [selectedImageIndex, setSelectedImageIndex] = useState(0);
    const [selectedReceiptPayment, setSelectedReceiptPayment] = useState(null);
    const [showDeliveryChangeModal, setShowDeliveryChangeModal] = useState(false);
    const roundMoney = (value) =>
        Math.round(
            (Number(value) + Number.EPSILON) * 100
        ) / 100;

    const fetchOrder = async ({ signal, background } = {}) => {
        try {
            const res = await authFetch(`${BASEURL}/api/orders/customer/orders/${id}/`, { signal, cache: "no-store" });

            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(data.error || "Failed to fetch order");
            }

            const data = await res.json();
            if (signal?.aborted) return;
            setOrder(data);
            setError(null);

            const totalPaid = Number(data.total_paid);
            const remaining = Number(data.remaining_balance);

            const min =
                totalPaid === 0
                    ? roundMoney(
                        Number(data.total_amount) * 0.5
                    )
                    : Math.min(remaining, 0.01);

            if (!background || data.remaining_balance !== order?.remaining_balance) setPayAmount(min);
            return data;
        } catch (err) {
            if (!signal?.aborted && !background) setError(err.message);
        } finally {
            if (!signal?.aborted) setLoading(false);
        }
    };

    useOrderNotificationTarget(id, order, fetchOrder);

    useEffect(() => {
        const params = new URLSearchParams(
            window.location.search
        );

        if (params.get("checkout") === "cancelled") {
            window.history.replaceState(
                {},
                "",
                `/orders/${id}`
            );
        }
    }, [id]);

    const parsedPay = payAmount === "" ? 0 : Number(payAmount);
    const parsedTip = tipAmount === "" ? 0 : Number(tipAmount);
    const totalToCharge = parsedPay + parsedTip;
    const remainingBalance = order ? Number(order.remaining_balance) : 0;

    const minAmount = order
        ? Number(order.total_paid) === 0
            ? roundMoney(
                Number(order.total_amount) * 0.5
            )
            : 0.01
        : 0;

    const maxAmount = order ? remainingBalance : 0;
    const isTipInvalid = tipAmount !== "" && parsedTip < 0;
    const isInvalid = payAmount === "" || parsedPay < minAmount || parsedPay > maxAmount || parsedPay === 0;

    const handleCancelOrder = async () => {
        const confirmed = await showConfirm("Are you sure you want to cancel this order?", {
            title: "Cancel this order?",
            tone: "danger",
            confirmLabel: "Cancel order",
        });
        if (!confirmed) {
            return;
        }

        try {
            const res = await authFetch(
                `${BASEURL}/api/orders/${id}/cancel/`,
                {
                    method: "POST",
                }
            );

            const data = await res.json();

            if (!res.ok) {
                await showAlert(data.error || "Failed to cancel order.", { tone: "error", title: "Order not cancelled" });
                return;
            }

            await showAlert("Order cancelled successfully.", { tone: "success", title: "Order cancelled" });
            await fetchOrder();
        } catch (err) {
            console.error(err);
            await showAlert("Something went wrong while cancelling the order.", { tone: "error", title: "Order not cancelled" });
        }
    };

    const handlePayNow = async () => {
        if (isCreatingCheckout) return;

        setIsCreatingCheckout(true);

        const requestedAmount = parsedPay;
        const requestedTip = parsedTip;

        try {
            const res = await authFetch(
                `${BASEURL}/api/payments/${id}/checkout/`,
                {
                    method: "POST",
                    body: JSON.stringify({
                        amount: requestedAmount,
                        tip: requestedTip,
                    }),
                }
            );

            const data = await res.json();

            if (!res.ok) {
                await showAlert(
                    data.error ||
                    "Failed to initiate payment.",
                    { tone: "error", title: "Payment could not start" }
                );

                return;
            }

            if (data.needs_checkout_choice) {
                setCheckoutChoice({
                    checkoutUrl:
                        data.checkout_url,

                    existingAmount:
                        data.existing_checkout?.amount,

                    existingTip:
                        data.existing_checkout?.tip,

                    requestedAmount,
                    requestedTip,
                });

                return;
            }

            if (!data.checkout_url) {
                await showAlert("Payment checkout could not be created.", { tone: "error", title: "Payment could not start" });

                return;
            }

            window.location.href =
                data.checkout_url;

        } catch (err) {
            console.error(err);

            await showAlert(
                "Unable to connect to the payment service. Please try again."
                , { tone: "error", title: "Payment service unavailable" }
            );

        } finally {
            setIsCreatingCheckout(false);
        }
    };

    const handleResumeCheckout = () => {
        if (!checkoutChoice?.checkoutUrl) {
            return;
        }

        window.location.href =
            checkoutChoice.checkoutUrl;
    };


    const handleReplaceCheckout = async () => {
        if (!checkoutChoice) return;

        setIsReplacingCheckout(true);

        try {
            const cancelRes = await authFetch(
                `${BASEURL}/api/payments/${id}/checkout/cancel/`,
                {
                    method: "POST",
                }
            );

            const cancelData = await cancelRes
                .json()
                .catch(() => ({}));

            if (!cancelRes.ok) {
                await showAlert(
                    cancelData.error ||
                    "Unable to close the previous checkout.",
                    { tone: "error", title: "Checkout could not be replaced" }
                );

                return;
            }

            const res = await authFetch(
                `${BASEURL}/api/payments/${id}/checkout/`,
                {
                    method: "POST",
                    body: JSON.stringify({
                        amount:
                            checkoutChoice.requestedAmount,

                        tip:
                            checkoutChoice.requestedTip,
                    }),
                }
            );

            const data = await res.json();

            if (!res.ok) {
                await showAlert(
                    data.error ||
                    "Unable to create the new checkout.",
                    { tone: "error", title: "Checkout could not be replaced" }
                );

                return;
            }

            if (!data.checkout_url) {
                await showAlert("New payment checkout could not be created.", { tone: "error", title: "Checkout could not be replaced" });

                return;
            }

            setCheckoutChoice(null);

            window.location.href =
                data.checkout_url;

        } catch (err) {
            console.error(err);

            await showAlert(
                "Unable to replace the payment checkout. Please try again."
                , { tone: "error", title: "Checkout could not be replaced" }
            );

        } finally {
            setIsReplacingCheckout(false);
        }
    };

    const uploadedImages = (order?.items || []).flatMap((item) => {
        const customization = item.customization;

        if (!customization?.uploaded_cake) return [];

        if (Array.isArray(customization.images)) {
            return customization.images
                .map((image) => ({
                    url: image.image || image.image_url || "",
                    uploadId: image.upload_id,
                }))
                .filter((image) => image.url);
        }

        if (customization.image) {
            return [{
                url: customization.image,
                uploadId: customization.upload_id,
            }];
        }

        return [];
    });

    const getImageUrl = (url) => {
        if (!url) return "";
        if (url.startsWith("http://") || url.startsWith("https://")) return url;
        return `${BASEURL}${url}`;
    };

    const normalizedImages = uploadedImages.map((image) => ({
        ...image,
        url: getImageUrl(image.url),
    }));

    const openImageModal = (index) => {
        setSelectedImageIndex(index);
        setShowImageModal(true);
    };

    const closeImageModal = () => {
        setShowImageModal(false);
        setSelectedImageIndex(0);
    };

    const showPreviousImage = () => {
        if (normalizedImages.length <= 1) return;
        setSelectedImageIndex((current) => current === 0 ? normalizedImages.length - 1 : current - 1);
    };

    const showNextImage = () => {
        if (normalizedImages.length <= 1) return;
        setSelectedImageIndex((current) => current === normalizedImages.length - 1 ? 0 : current + 1);
    };

    if (loading) {
        return <div className="min-h-screen bg-[#fffdf9] flex items-center justify-center text-stone-600 font-bold text-sm">Loading your cake details...</div>;
    }

    if (error) {
        return <div className="min-h-screen bg-[#fffdf9] flex items-center justify-center text-rose-600 font-bold text-sm p-4 text-center">{error}</div>;
    }

    if (!order) return null;

    const isPayable = !["delivered", "completed", "cancelled", "rejected"].includes(order.status);

    const canCancelOrder =
        order.status === "pending_review" ||
        order.status === "awaiting_customer_response" ||
        (
            order.status === "awaiting_downpayment" &&
            Number(order.total_paid) === 0
        );

    const deliveryChangeRequests = order.delivery_change_requests || [];

    const pendingDeliveryChangeRequest = deliveryChangeRequests.find(
        (request) => request.status === "pending"
    );

    const canRequestDeliveryChanges = [
        "pending_review",
        "awaiting_customer_response",
        "awaiting_downpayment",
        "processing",
        "ready_for_delivery",
    ].includes(order.status);

    const showPaymentCard =
        isPayable &&
        ["awaiting_downpayment", "partial"].includes(order.status === "awaiting_downpayment" ? order.status : order.payment_status) &&
        remainingBalance > 0;

    return (
        <div className="min-h-screen bg-[#FCF8EE] pb-16 antialiased">
            <div className="mx-auto max-w-6xl space-y-5 px-3 pt-5 text-[#542E19] [overflow-wrap:anywhere] sm:px-6 lg:px-8">
                <OrderHeader order={order} onBack={() => navigate("/orders")} />
                <CustomerQuotationPanel order={order} onUpdated={fetchOrder} />
                <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.9fr)_minmax(19rem,1fr)]">
                    <div className="min-w-0 space-y-5">
                        <OrderedItems items={order.items} onPreview={id => { setSelectedCakeId(id); setShowCakeModal(true); }}
                            renderReview={order.status === "delivered" ? item => <ProductReviewForm orderId={order.id} item={item} /> : null} />
                        <DeliveryDetails order={order}>
                            {canRequestDeliveryChanges && !pendingDeliveryChangeRequest && (
                                <div className="mt-5 rounded-xl border border-[#EFD58E] bg-[#FFF3CE] p-4 text-[#70400E]">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <h3 className="flex items-center gap-2 text-[10px] font-bold leading-4 tracking-wide"><CheckCircle2 size={18} aria-hidden />Delivery Adjustments</h3>
                                        <span className="rounded-full border border-[#EBC972] bg-[#FFE9A8] px-2.5 py-1 text-[10px] font-semibold">Subject to Approval</span>
                                    </div>
                                    <p className="mt-3 text-xs leading-relaxed">Request a new date, time, recipient or address before preparation begins.</p>
                                    <button type="button" onClick={() => setShowDeliveryChangeModal(true)}
                                        className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#B44D14] px-3 py-2 text-xs font-bold text-white hover:bg-[#913B0D]">
                                        <CalendarDays size={16} aria-hidden />Request Delivery Changes
                                    </button>
                                </div>
                            )}
                            <div className="mt-4 space-y-4 empty:hidden">
                                {pendingDeliveryChangeRequest && (
                                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                                        <div className="flex items-center gap-2">
                                            <span className="h-2 w-2 rounded-full bg-amber-500" />

                                            <p className="text-sm font-black text-amber-800">
                                                Delivery Change Request Pending
                                            </p>
                                        </div>

                                        <p className="mt-1 text-xs leading-relaxed text-amber-700">
                                            Your request is waiting for bakery approval.
                                            Your original delivery information is still active.
                                        </p>
                                    </div>
                                )}

                                {!canRequestDeliveryChanges && !pendingDeliveryChangeRequest && (
                                    <p className="text-xs text-stone-400">
                                        Delivery changes are no longer available for this order.
                                    </p>
                                )}

                                {deliveryChangeRequests.length > 0 && (
                                    <div className="space-y-3">
                                        <h4 className="text-xs font-black uppercase tracking-wider text-stone-500">
                                            Delivery Change History
                                        </h4>

                                        {deliveryChangeRequests.map((changeRequest) => {
                                            const requested = changeRequest.requested_details;

                                            const statusStyles = {
                                                pending: "bg-amber-50 text-amber-700 border-amber-200",
                                                approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
                                                rejected: "bg-rose-50 text-rose-700 border-rose-200",
                                            };

                                            return (
                                                <div
                                                    key={changeRequest.id}
                                                    className="rounded-xl border border-stone-200 bg-stone-50 p-4 space-y-2"
                                                >
                                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                                        <p className="text-xs font-black text-stone-700">
                                                            Request #{changeRequest.id}
                                                        </p>

                                                        <span
                                                            className={`rounded-full border px-2.5 py-1 text-[10px] font-black uppercase ${statusStyles[changeRequest.status] ||
                                                                "bg-stone-100 text-stone-600 border-stone-200"
                                                                }`}
                                                        >
                                                            {changeRequest.status}
                                                        </span>
                                                    </div>

                                                    <div className="text-xs text-stone-600 space-y-1">
                                                        <p>
                                                            <strong>Requested date:</strong>{" "}
                                                            {requested.delivery_date
                                                                ? new Date(
                                                                    `${requested.delivery_date}T00:00:00`
                                                                ).toLocaleDateString()
                                                                : "N/A"}
                                                        </p>

                                                        <p>
                                                            <strong>Requested time:</strong>{" "}
                                                            {requested.delivery_time || "N/A"}
                                                        </p>

                                                        <p>
                                                            <strong>Requested address:</strong>{" "}
                                                            {[
                                                                requested.street,
                                                                requested.barangay,
                                                                requested.city,
                                                                requested.province,
                                                                requested.region,
                                                                requested.postal_code,
                                                            ].filter(Boolean).join(", ")}
                                                        </p>
                                                    </div>

                                                    {changeRequest.admin_note && (
                                                        <div className="rounded-lg border border-stone-200 bg-white p-3">
                                                            <p className="text-[10px] font-black uppercase tracking-wider text-stone-400">
                                                                Bakery's Response
                                                            </p>

                                                            <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-stone-600">
                                                                {changeRequest.admin_note}
                                                            </p>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </DeliveryDetails>
                        {showPaymentCard && (
                            <div id={order.total_paid == 0 ? "complete-downpayment" : undefined} className="scroll-mt-24 bg-white border-2 border-[#d67b27]/80 rounded-2xl p-6 shadow-sm space-y-4 relative overflow-hidden">
                                <div className="absolute top-0 left-0 right-0 h-1.5 bg-[#d67b27]" />

                                <h3 className="text-lg font-bold text-[#844414]">{order.total_paid == 0 ? "Complete Downpayment" : "Complete Remaining Balance"}</h3>

                                <p className="text-xs font-semibold text-stone-500 bg-stone-50 px-3 py-1.5 rounded-lg inline-block">
                                    {order.total_paid == 0 ? `Minimum required: ₱${minAmount.toLocaleString()}` : `Remaining balance: ₱${remainingBalance.toLocaleString()}`}
                                </p>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                                    <div className="flex flex-col">
                                        <label className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-1.5">Amount to Pay</label>
                                        <input type="number" min="0" step="0.01" value={payAmount || ""} disabled={!isPayable || isCreatingCheckout} onChange={(e) => isPayable && setPayAmount(e.target.value === "" ? "" : Number(e.target.value))} className="w-full bg-white border border-stone-200 focus:border-[#d67b27] focus:ring-1 focus:ring-[#d67b27] rounded-xl px-4 py-2.5 text-sm font-bold outline-none transition-all disabled:bg-stone-50" />
                                    </div>

                                    <div className="flex flex-col">
                                        <label className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-1.5">Add a Tip (Optional)</label>
                                        <input type="number" min="0" step="0.01" value={tipAmount || ""} disabled={!isPayable || isCreatingCheckout} onChange={(e) => isPayable && setTipAmount(e.target.value === "" ? "" : Number(e.target.value))} className="w-full bg-white border border-stone-200 focus:border-[#d67b27] focus:ring-1 focus:ring-[#d67b27] rounded-xl px-4 py-2.5 text-sm font-bold outline-none transition-all disabled:bg-stone-50" />
                                    </div>
                                </div>

                                {isInvalid && payAmount !== "" && (
                                    <p className="text-xs font-bold text-rose-600 bg-rose-50 border border-rose-100 rounded-xl p-3 flex items-center gap-1.5"><AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" /> Please enter an amount between ₱{minAmount} and ₱{maxAmount}</p>
                                )}

                                <div className="flex justify-between items-center p-4 bg-[#fffdf9] border border-[#f3e1c6] rounded-xl">
                                    <span className="text-sm font-bold text-stone-600">Total to Charge:</span>
                                    <strong className="text-xl font-black text-[#844414]">₱{totalToCharge.toLocaleString()}</strong>
                                </div>

                                <div className="flex items-start gap-3 p-4 bg-amber-50 border border-amber-200 rounded-xl">
                                    <input id="no-refund-agreement" type="checkbox" checked={agreeNoRefund} onChange={(e) => setAgreeNoRefund(e.target.checked)} className="mt-1 h-4 w-4 accent-[#d67b27] cursor-pointer" />
                                    <label htmlFor="no-refund-agreement" className="text-sm text-stone-700 leading-relaxed cursor-pointer">I understand that once my payment is successfully processed, it is <span className="font-bold text-rose-600">non-refundable</span>. I have reviewed my order details and agree to proceed.</label>
                                </div>

                                <button
                                    onClick={handlePayNow}
                                    disabled={
                                        !isPayable ||
                                        isInvalid ||
                                        isTipInvalid ||
                                        !agreeNoRefund ||
                                        isCreatingCheckout
                                    }
                                    className="w-full bg-[#d67b27] hover:bg-[#b56219] disabled:bg-stone-300 text-white font-black py-3.5 px-6 rounded-full transition-colors duration-200 text-sm uppercase tracking-wider shadow-sm text-center cursor-pointer disabled:cursor-not-allowed"
                                >
                                    {isCreatingCheckout
                                        ? "Creating Secure Checkout..."
                                        : "Proceed to Secure Checkout"}
                                </button>
                            </div>
                        )}
                    </div>
                    <aside className="min-w-0 space-y-5">
                        <OrderSummary order={order} balance={order.status !== "rejected" && order.status !== "pending_review" ? remainingBalance : null} />
                        {order.status === "rejected" && order.rejection_reason && (
                            <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 space-y-1">
                                <h4 className="text-sm font-black text-rose-800 uppercase tracking-wider">Update from Bakery</h4>
                                <p className="text-sm text-rose-700 font-medium">{order.rejection_reason}</p>
                            </div>
                        )}
                        <Logistics order={order} onViewReceipt={setSelectedReceiptPayment} />
                        {canCancelOrder && <CancelOrder onCancel={handleCancelOrder} />}
                    </aside>
                </div>
            </div>

            <ChatBox
                orderId={id}
                isAdmin={false}
                onRefreshOrder={fetchOrder}
            />

            <DeliveryChangeRequestModal
                isOpen={showDeliveryChangeModal}
                order={order}
                onClose={() => setShowDeliveryChangeModal(false)}
                onSubmitted={async () => {
                    setShowDeliveryChangeModal(false);

                    await fetchOrder();

                    await showAlert(
                        "Your delivery change request has been submitted. Please wait for the bakery's approval.",
                        {
                            tone: "success",
                            title: "Request submitted",
                        }
                    );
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
                canAddImages={true}
                onImagesAdded={() => fetchOrder()}
            />

            <ExistingCheckoutModal
                isOpen={Boolean(checkoutChoice)}
                checkout={checkoutChoice}
                isReplacing={isReplacingCheckout}
                onResume={handleResumeCheckout}
                onReplace={handleReplaceCheckout}
                onClose={() => {
                    if (!isReplacingCheckout) {
                        setCheckoutChoice(null);
                    }
                }}
            />

            <PrintablePaymentReceipt
                isOpen={Boolean(selectedReceiptPayment)}
                payment={selectedReceiptPayment}
                order={order}
                onClose={() => setSelectedReceiptPayment(null)}
            />

            {showImageModal && normalizedImages.length > 0 && (
                <div className="fixed inset-0 z-[200] bg-black/85 flex items-center justify-center p-4" onClick={closeImageModal}>
                    <div className="relative w-full max-w-6xl h-[90vh] flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
                        <button type="button" onClick={closeImageModal} className="absolute top-2 right-2 z-30 h-10 w-10 rounded-full bg-black/60 hover:bg-black/80 text-white text-xl font-bold flex items-center justify-center cursor-pointer">×</button>

                        {normalizedImages.length > 1 && (
                            <>
                                <button type="button" onClick={showPreviousImage} className="absolute left-2 sm:left-5 top-1/2 -translate-y-1/2 z-20 h-12 w-12 rounded-full bg-black/70 hover:bg-black/90 text-white text-3xl leading-none flex items-center justify-center pb-1 cursor-pointer">‹</button>
                                <button type="button" onClick={showNextImage} className="absolute right-2 sm:right-5 top-1/2 -translate-y-1/2 z-20 h-12 w-12 rounded-full bg-black/70 hover:bg-black/90 text-white text-3xl leading-none flex items-center justify-center pb-1 cursor-pointer">›</button>
                            </>
                        )}

                        <img src={normalizedImages[selectedImageIndex].url} alt={`Uploaded cake reference ${selectedImageIndex + 1}`} className="max-w-[85%] max-h-[82vh] object-contain rounded-xl shadow-2xl" />

                        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 bg-black/70 text-white text-xs font-bold px-4 py-2 rounded-full">
                            {selectedImageIndex + 1} / {normalizedImages.length}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
