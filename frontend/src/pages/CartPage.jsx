import { useState } from "react";
import { useCart } from "../context/CartContext";
import { Link, useNavigate } from "react-router-dom";
import CustomCakeDetails, { CakeItemSummary, CakeThumbnail } from "../components/CustomCakeDetails";
import CandleCharges from "../components/CandleCharges";
import { ChevronDown, ChevronUp, ShoppingBag } from "lucide-react";

function CartCakeDetails({ item }) {
    const [isExpanded, setIsExpanded] = useState(false);
    const Chevron = isExpanded ? ChevronUp : ChevronDown;
    const panelId = `cake-details-${item.id}`;

    return <>
        <div className="col-span-full min-w-0 sm:col-start-2">
            <CakeItemSummary design={item.customization_detail} showFinish />
            <button type="button" aria-expanded={isExpanded} aria-controls={panelId}
                onClick={() => setIsExpanded(open => !open)}
                className="inline-flex min-h-11 items-center gap-1 rounded text-sm font-semibold text-[#884210] hover:underline focus-visible:outline-offset-2">
                {isExpanded ? "Hide details" : "View details"}
                <Chevron size={16} aria-hidden="true" />
            </button>
        </div>
        <div id={panelId} hidden={!isExpanded} className="col-span-full min-w-0 [&>div]:mt-0">
            {isExpanded && <CustomCakeDetails design={item.customization_detail} quantity={item.quantity} />}
        </div>
    </>;
}

function CartPage() {
    const { cartItems, total, removeFromCart, updateQuantity } = useCart();
    const navigate = useNavigate();
    const BASEURL = import.meta.env.VITE_DJANGO_BASE_URL;

    const handleSingleCheckout = (item) => {
        navigate(`/checkout?cart_item_id=${item.id}`, { state: { directBuyItem: item } });
    };

    return (
        <div className="min-h-screen bg-[#fffdf9] py-12 px-4 sm:px-6 lg:px-8 text-stone-800">
            <div className="max-w-6xl mx-auto">
                <h1 className="text-3xl font-extrabold text-[#844414] tracking-tight mb-8 border-b border-[#f3e1c6] pb-4">
                    Your Sweet Bag
                </h1>

                {cartItems.length === 0 ? (
                    <div className="text-center py-16 bg-white border border-[#f3e1c6] rounded-2xl shadow-sm p-8 max-w-md mx-auto">
                        <ShoppingBag className="w-12 h-12 text-[#d67b27] mx-auto mb-4" />
                        <p className="text-xl font-medium text-stone-600 mb-6">Your bag is empty!</p>
                        <Link
                            to="/products"
                            className="inline-block bg-[#d67b27] hover:bg-[#b56219] text-white font-medium px-6 py-3 rounded-xl transition-all duration-200 shadow-sm hover:shadow"
                        >
                            Browse Cakes
                        </Link>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                        {/* Cart Items List */}
                        <div className="lg:col-span-2 space-y-6">
                            {cartItems.map((item) => (
                                <div key={item.id} className="bg-white border border-[#f3e1c6] shadow-sm rounded-2xl p-3 sm:p-5 hover:shadow-md transition-all duration-300">

                                    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 border-b border-stone-100 pb-2 sm:gap-x-4 sm:gap-y-1">

                                        {/* Image wrapper */}
                                        <div className="sm:row-span-2">
                                            {item.is_custom_cake ? (
                                                <CakeThumbnail design={item.customization_detail} />
                                            ) : (
                                                <div className="w-24 h-24 sm:w-28 sm:h-28 flex-shrink-0 bg-[#fffbf4] border border-[#f5e9d6] rounded-xl flex items-center justify-center overflow-hidden">
                                                    <img
                                                        src={
                                                            item.product_image?.startsWith("http")
                                                                ? item.product_image
                                                                : `${BASEURL}${item.product_image}`
                                                        }
                                                        alt={item.item_name}
                                                        className="w-full h-full object-cover"
                                                    />
                                                </div>
                                            )}
                                        </div>

                                        {/* Item info */}
                                        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                                            <h2 className="min-w-0 basis-full text-balance font-bold text-[#844414] [overflow-wrap:anywhere] sm:flex-1 sm:text-lg">{item.item_name}</h2>

                                            <p className="text-sm font-semibold tabular-nums text-[#a65316] sm:text-base">
                                                ₱{Number(item.item_unit_price).toFixed(2)}
                                            </p>

                                            {/* Quantity Selector */}
                                            <div className="ml-auto flex items-center bg-stone-100 p-1 rounded-xl sm:gap-1">
                                                <button
                                                    aria-label={`Decrease quantity of ${item.item_name}`}
                                                    onClick={() => updateQuantity(item.id, item.quantity - 1)}
                                                    className="w-8 h-8 flex items-center justify-center font-bold text-stone-600 hover:bg-white rounded-lg transition-colors"
                                                >
                                                    -
                                                </button>
                                                <span className="w-6 sm:w-8 text-center font-semibold text-sm text-stone-800">{item.quantity}</span>
                                                <button
                                                    aria-label={`Increase quantity of ${item.item_name}`}
                                                    onClick={() => updateQuantity(item.id, item.quantity + 1)}
                                                    className="w-8 h-8 flex items-center justify-center font-bold text-stone-600 hover:bg-white rounded-lg transition-colors"
                                                >
                                                    +
                                                </button>
                                            </div>
                                        </div>
                                        {item.is_custom_cake && item.customization_detail && <CartCakeDetails item={item} />}
                                    </div>

                                    {/* Action Footers */}
                                    <div className="flex flex-wrap justify-between items-center gap-2 mt-2">
                                        <button
                                            className="min-h-10 text-sm font-medium text-stone-600 hover:text-rose-600 transition-colors"
                                            onClick={() => removeFromCart(item.id)}
                                        >
                                            Remove Item
                                        </button>

                                        <button
                                            className="min-h-10 text-xs bg-amber-50 hover:bg-[#884210] text-[#884210] hover:text-white font-semibold px-3 py-2 rounded-lg border border-[#f3e1c6] transition-colors"
                                            onClick={() => handleSingleCheckout(item)}
                                        >
                                            Checkout This Cake Only
                                        </button>
                                    </div>

                                </div>
                            ))}
                        </div>

                        {/* Order Summary Sidebar */}
                        <div className="bg-white border border-[#f3e1c6] shadow-sm rounded-2xl p-6 sticky top-6">
                            <h3 className="text-lg font-bold text-[#844414] mb-4 border-b border-stone-100 pb-2">Order Summary</h3>

                            <div className="space-y-3 mb-6 text-sm">
                                <CandleCharges items={cartItems} />
                                <div className="flex justify-between text-stone-500">
                                    <span>Subtotal</span>
                                    <span className="font-medium text-stone-800">₱{Number(total).toFixed(2)}</span>
                                </div>
                                <div className="flex justify-between text-stone-500">
                                    <span>Estimated Delivery</span>
                                    <span className="text-emerald-600 font-medium">Calculated at next step</span>
                                </div>
                                <div className="border-t border-dashed border-stone-200 pt-3 flex justify-between items-baseline">
                                    <span className="text-base font-bold text-stone-800">Total</span>
                                    <span className="text-2xl font-black text-[#844414]">₱{Number(total).toFixed(2)}</span>
                                </div>
                            </div>

                            <button
                                className="w-full bg-[#d67b27] hover:bg-[#b56219] text-white font-bold py-3.5 rounded-xl transition-colors duration-200 shadow-sm hover:shadow text-center text-sm tracking-wide"
                                onClick={() => navigate("/checkout")}
                            >
                                Checkout All Items
                            </button>

                            <p className="text-center text-[11px] text-stone-400 mt-3">Prices include localized VAT taxes</p>
                        </div>

                    </div>
                )}
            </div>
        </div>
    );
}

export default CartPage;
