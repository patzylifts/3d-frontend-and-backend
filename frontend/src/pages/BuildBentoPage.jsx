// src/pages/BuildBentoPage.jsx
import { useRef, Suspense, useState, useEffect, useLayoutEffect, Component } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { OrbitControls, ContactShadows } from "@react-three/drei";
import CustomizedDecorations from "../components/cake/CustomizedDecorations";
import { useLocation, useNavigate } from "react-router-dom";
import * as THREE from "three";
import { BALL_IDS, CAKE_SIZES, CustomizationProvider, DECORATION_OPTIONS, FLAVOR_OPTIONS, INSCRIPTION_COLOR_OPTIONS, TEXT_FONT_OPTIONS, TIER_FLAVOR_LABELS, TOPPING_OPTIONS, useCustomization } from "../contexts/Customization";
import { PiButterfly } from "react-icons/pi";
import { useCart } from "../context/CartContext";
import CakeModel, { TierLoadingFallback } from "../components/cake/CakeModel";
import { cakeBaseId, clearCakeAsset, preloadCakeAsset } from "../components/cake/cakeAssets";
import { CAKE_TEXTURES, loadCakeMap } from "../components/cake/cakeTextures";
import CakeCompass from "../components/CakeCompass";
import CakePreviewCapture from "../components/CakePreviewCapture";
import { MAX_CAKE_MESSAGE_LENGTH } from "../utils/cakeMessage";
import { createCakeCustomization } from "../utils/cakeCustomization";
import { ToppingDragIndicator, ToppingDragProvider, useToppingDragStore } from "../components/ToppingDragControls";
import {
    Cake,
    Circle,
    Square,
    Flame,
    Hash,
    Cookie,
    Sparkles,
    Wheat,
    Dessert,
    Cherry,
    Dices,
    ShoppingCart,
    CheckCircle2,
    XCircle,
    MousePointer,
    Move,
    RotateCw,
    Check,
    HandGrab,
    Heart,
    Star,
    Leaf,
    Flower2,
    Gift,
    Wine,
    Candy,
    Ribbon,
    PartyPopper,
    Crown,
    ChevronDown,
    ChevronUp,
    ArrowRight,
    LayoutGrid,
    SlidersHorizontal,
    X,
    LoaderCircle,
} from "lucide-react";
import './BuildBentoPage.css';

export { CakeModel };

// Show a local swatch until the customer requests this finish.
const textureSwatches = {
    buttercream: "repeating-linear-gradient(172deg, #fff3d5, #f4d6a6 11px, #dbac77 14px, #fff7e0 17px)",
    cream: "radial-gradient(ellipse at 35% 20%, #fffef7, #f8ecd5 58%, #eddbbb)",
    drip: "radial-gradient(ellipse at 35% 0%, #c98f70, #75412d 50%, #482419)",
    fondant: "linear-gradient(145deg, #ffe9e5, #edb6af)",
};

function TexturePreview({ id, url }) {
    const preview = useRef(null);
    useEffect(() => {
        if (!url) return;
        loadCakeMap(url, "preview").then(texture => {
            // Reuse the decoded image instead of requesting its URL again.
            preview.current?.replaceChildren(texture.image);
        }).catch(error => console.warn("Cake texture preview unavailable", error));
    }, [url]);
    return <span ref={preview} aria-hidden="true" style={{ background: textureSwatches[id] }}
        className="h-20 w-full [&>img]:size-full [&>img]:object-cover" />;
}

// ────────── Error Boundary ──────────────
class CanvasErrorBoundary extends Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false };
    }

    static getDerivedStateFromError() {
        return { hasError: true };
    }

    componentDidCatch(error, info) {
        console.error("3D Canvas error caught by boundary:", error, info);
        this.props.onError?.();
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="flex flex-col items-center justify-center h-full text-[#6E473B] gap-3 bg-[#FCF8EE] rounded-2xl border border-[#E6CCA2]">
                    <Cake className="w-12 h-12 text-[#C05A11] animate-pulse" />
                    <p className="text-sm font-medium text-[#A07060]">3D preview couldn't load.</p>
                    <button
                        onClick={() => this.setState({ hasError: false })}
                        className="px-5 py-2 text-xs font-semibold bg-[#C05A11] hover:bg-[#A84E0E] text-white rounded-xl transition-all shadow-md active:scale-95 cursor-pointer"
                    >
                        Retry
                    </button>
                </div>
            );
        }
        return this.props.children;
    }
}

// ────────── RealisticLighting ───────────────
export function RealisticLighting() {
    // Keep the reflection map alive when a tier suspends to load a new model.
    const { scene: studio, gl } = useThree();
    useLayoutEffect(() => {
        if (studio.environment) return;
        const room = new RoomEnvironment();
        // Keep the large front softbox off the compass axes and opposite the key.
        room.rotation.y = -1.1;
        const generator = new THREE.PMREMGenerator(gl);
        const environment = generator.fromScene(room, 0.12, 0.1, 100, { size: 64 });
        room.dispose();
        generator.dispose();
        const intensity = studio.environmentIntensity;
        studio.environment = environment.texture;
        studio.environmentIntensity = 0.4;
        return () => {
            studio.environment = null;
            studio.environmentIntensity = intensity;
            environment.dispose();
        };
    }, [gl, studio]);
    return (
        <>
            <ambientLight intensity={0.27} />
            <hemisphereLight intensity={0.32} color="#fffaf2" groundColor="#c8956c" />
            <directionalLight
                position={[5, 8, 4.25]}
                intensity={0.9}
                color="#FFF6EB"
                castShadow
                shadow-mapSize-width={2048}
                shadow-mapSize-height={2048}
                shadow-bias={-0.00015}
                shadow-normalBias={0.003}
                shadow-radius={3}
                shadow-camera-near={0.5}
                shadow-camera-far={30}
                shadow-camera-left={-3}
                shadow-camera-right={3}
                shadow-camera-top={3}
                shadow-camera-bottom={-3}
            />
            <directionalLight position={[-3, 2, -6]} intensity={0.35} color="#e8f0ff" />
            <directionalLight position={[3, 2, -5]} intensity={0.4} color="#fff6eb" />
        </>
    );
}

function ConfiguratorSection({
    title,
    isOpen,
    onToggle,
    allowSticky = false,
    sectionRef,
    children,
}) {
    return (
        <section
            ref={sectionRef}
            className={`rounded-xl bg-[#FDF6E2] border border-[#ECD9B4] shadow-sm ${allowSticky ? "overflow-clip" : "overflow-hidden"}`}
        >
            <button
                type="button"
                onClick={onToggle}
                aria-expanded={isOpen}
                className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left hover:bg-[#F8EDD4] transition-colors"
            >
                <span className="text-xs font-bold tracking-wider text-[#A05A2C] uppercase">
                    {title}
                </span>

                <span
                    className={`text-[#C05A11] text-lg transition-transform duration-200 ${isOpen ? "rotate-180" : ""
                        }`}
                >
                    ⌄
                </span>
            </button>

            {isOpen && (
                <div className="px-5 pb-5">
                    {children}
                </div>
            )}
        </section>
    );
}

function LivePriceBar({ breakdown, tierLabel, selectedSize, decorationLabels, pricingLoading, pricingError, onReviewOrder }) {
    const [showDetails, setShowDetails] = useState(false);
    const [priceHighlighted, setPriceHighlighted] = useState(false);
    const previousTotalRef = useRef(breakdown.total);
    const highlightTimerRef = useRef(null);
    const containerRef = useRef(null);
    const detailsButtonRef = useRef(null);

    useEffect(() => {
        if (previousTotalRef.current === breakdown.total) return;
        previousTotalRef.current = breakdown.total;
        setPriceHighlighted(true);
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = setTimeout(() => {
            setPriceHighlighted(false);
            highlightTimerRef.current = null;
        }, 650);
    }, [breakdown.total]);

    useEffect(() => () => {
        if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    }, []);

    useEffect(() => {
        if (!showDetails) return;
        containerRef.current?.querySelector("#live-price-breakdown")?.focus({ preventScroll: true });
        const closeOnOutsideClick = (event) => {
            if (!containerRef.current?.contains(event.target)) setShowDetails(false);
        };
        const closeOnEscape = (event) => {
            if (event.key === "Escape") {
                setShowDetails(false);
                detailsButtonRef.current?.focus();
            }
        };
        document.addEventListener("pointerdown", closeOnOutsideClick);
        document.addEventListener("keydown", closeOnEscape);
        return () => {
            document.removeEventListener("pointerdown", closeOnOutsideClick);
            document.removeEventListener("keydown", closeOnEscape);
        };
    }, [showDetails]);

    const formatCurrency = (value) => `₱${Number(value).toFixed(2)}`;
    const resolveItemLabel = (item) => {
        if (item.label) return item.label;
        return decorationLabels.get(item.key) || item.key.replaceAll("_", " ");
    };

    return (
        <div
            ref={containerRef}
            onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setShowDetails(false); }}
            className="fixed bottom-0 inset-x-0 z-30 border-t border-[#E6CCA2] bg-[#FFFDF9]/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_20px_rgba(110,71,59,0.10)] backdrop-blur-md lg:sticky lg:bottom-0 lg:inset-x-auto lg:z-20 lg:shrink-0 lg:pb-0 lg:shadow-[0_-6px_18px_rgba(110,71,59,0.08)]"
        >
            {showDetails && (
                <div
                    id="live-price-breakdown"
                    tabIndex={-1}
                    role="region"
                    aria-label="Price breakdown"
                    className="absolute bottom-full left-0 right-0 z-30 max-h-[min(45dvh,calc(100dvh-var(--cake-mobile-preview-height,0px)-5.5rem-env(safe-area-inset-bottom)))] overflow-y-auto overscroll-contain border-t border-x border-[#E6CCA2] bg-[#FFFDF9] p-4 shadow-[0_-10px_28px_rgba(110,71,59,0.14)] rounded-t-2xl lg:rounded-t-xl"
                >
                    <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#ECD9B4]">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-[#A05A2C]">Price Breakdown</h3>
                        <button
                            type="button"
                            aria-label="Close price breakdown"
                            onClick={() => {
                                setShowDetails(false);
                                detailsButtonRef.current?.focus();
                            }}
                            className="grid size-7 cursor-pointer place-items-center rounded-lg text-[#6E473B] hover:bg-[#FDF6E2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#853B0B]"
                        >
                            <X className="size-4" aria-hidden="true" />
                        </button>
                    </div>
                    {pricingError && (
                        <div className="mt-2.5 rounded-lg border border-red-200 bg-red-50 p-2 text-xs font-semibold text-red-600">
                            {pricingError}
                        </div>
                    )}
                    <div className="mt-2.5 flex flex-col gap-2 text-xs text-[#6E473B]">
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <p className="font-semibold">Base cake</p>
                                <p className="text-[11px] text-[#8E6A5C]">{tierLabel} · {selectedSize}</p>
                            </div>
                            <span className="shrink-0 font-semibold tabular-nums">{formatCurrency(breakdown.base)}</span>
                        </div>
                        <div className="border-t border-[#ECD9B4]/70 pt-2">
                            {breakdown.items.length > 0 ? (
                                <ul className="flex flex-col gap-1.5">
                                    {breakdown.items.map((item) => (
                                        <li key={item.key} className="flex items-center justify-between gap-3">
                                            <span className="min-w-0 truncate capitalize">
                                                {resolveItemLabel(item)}
                                                {item.quantity > 1 && (
                                                    <span className="ml-1 text-[11px] font-semibold tabular-nums text-[#A05A2C]">
                                                        ×{item.quantity}
                                                    </span>
                                                )}
                                            </span>
                                            <span className="shrink-0 font-medium tabular-nums">{formatCurrency(item.amount)}</span>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="text-[11px] text-[#8E6A5C]">No extra charges.</p>
                            )}
                        </div>
                        <div className="flex items-center justify-between gap-3 border-t border-[#ECD9B4] pt-2.5 text-sm font-bold">
                            <span>Total Price</span>
                            <span className="tabular-nums text-[#C05A11]">{formatCurrency(breakdown.total)}</span>
                        </div>
                    </div>
                </div>
            )}

            <div className="mx-auto flex min-h-[68px] max-w-7xl items-center justify-between gap-2 px-3.5 py-2.5 sm:px-5 lg:px-4">
                <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-[#A05A2C]">
                            Total Price
                        </span>
                        {pricingLoading && (
                            <LoaderCircle className="size-3 animate-spin text-[#A07060]" aria-label="Loading latest prices" />
                        )}
                    </div>
                    <p
                        aria-live="polite"
                        className={`inline-block rounded-md text-lg sm:text-xl font-black leading-tight tabular-nums px-1.5 -mx-1.5 transition-colors duration-500 ease-out motion-reduce:transition-none ${
                            priceHighlighted
                                ? "bg-[#C05A11]/15 text-[#7C3206]"
                                : "text-[#C05A11]"
                        }`}
                    >
                        {formatCurrency(breakdown.total)}
                    </p>
                    {pricingError && (
                        <p className="text-[10px] font-semibold text-red-600 leading-tight">Pricing unavailable</p>
                    )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                    <button
                        ref={detailsButtonRef}
                        type="button"
                        aria-expanded={showDetails}
                        aria-controls="live-price-breakdown"
                        onClick={() => setShowDetails((open) => !open)}
                        className="inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl border border-[#E6CCA2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#6E473B] transition-colors hover:bg-[#FDF6E2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#853B0B]"
                    >
                        Details
                        {showDetails
                            ? <ChevronDown className="size-3.5 text-[#A05A2C]" aria-hidden="true" />
                            : <ChevronUp className="size-3.5 text-[#A05A2C]" aria-hidden="true" />}
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setShowDetails(false);
                            onReviewOrder();
                        }}
                        className="inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-xl bg-[#C05A11] px-3 py-1.5 text-xs font-bold text-white shadow-sm transition-all hover:bg-[#A84E0E] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#853B0B]"
                    >
                        Review Order
                    </button>
                </div>
            </div>
        </div>
    );
}

// ────── Configurator ──────
function Configurator({ selectedTierIndex, setSelectedTierIndex, selectedSize, setSelectedSize, capturePreview }) {
    const customization = useCustomization();
    const {
        cakeColors, cakeColor, setCakeColor,
        cakeTexture, setCakeTexture,
        tierColors, customizeCakeColorPerTier, setCustomizeCakeColorPerTier,
        setTierCakeColorOverride, resetTierCakeColors,
        icingColors, icingColor, setIcingColor,
        designStyles, designStyle, setDesignStyle,
        cakeTheme, setCakeTheme,
        setSelectedDecoration, selectedDecorations,
        loadingDecorations,
        activeDecoration, setActiveDecoration,
        decorationFocusRequest,
        form, setForm,
        singleCandle, setSingleCandle, numberCandle, setNumberCandle,
        chocolate, setChocolate,
        balls, setBalls,
        nuts, setNuts,
        cherry, setCherry,
        sprinkles, setSprinkles,
        generateRandomCake,
        calculatePrice,
        getPriceBreakdown,
        pricingLoading,
        pricingError,
        addonPrices,
        selectedTierFlavors,
        setTierLayerFlavor,
        resetTierFlavorOverrides,
        tierFlavorLabels,
        inscriptionText,
        setInscriptionText,
        textFont,
        setTextFont,
        inscriptionColor,
        setInscriptionColor,
        inscriptionLayout,
        setInscriptionLayout,
        textSize,
        setTextSize,
    } = customization;

    const { addCustomCakeToCart } = useCart();
    const dragStore = useToppingDragStore();
    const navigate = useNavigate();
    const [orderStatus, setOrderStatus] = useState(null);
    const [errorMessage, setErrorMessage] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [openSection, setOpenSection] = useState("tier");
    const [decorationTab, setDecorationTab] = useState("choose");
    const [decorationScrollTarget, setDecorationScrollTarget] = useState(null);
    const decorationsSectionRef = useRef(null);
    const orderSummaryRef = useRef(null);
    useLayoutEffect(() => {
        if (!decorationFocusRequest?.id) return;
        setOpenSection("decorations");
        setDecorationTab("customize");
        setDecorationScrollTarget(decorationFocusRequest);
    }, [decorationFocusRequest]);
    const [openTierColorPicker, setOpenTierColorPicker] = useState(null);
    const tierColorPickerRef = useRef(null);
    useEffect(() => {
        if (openTierColorPicker === null) return;
        if (!customizeCakeColorPerTier || openSection !== "cakeColor" ||
            openTierColorPicker > selectedTierIndex) {
            setOpenTierColorPicker(null);
            return;
        }
        const closeOnOutsideClick = (event) => {
            if (!tierColorPickerRef.current?.contains(event.target)) setOpenTierColorPicker(null);
        };
        const closeOnEscape = (event) => {
            if (event.key === "Escape") {
                tierColorPickerRef.current?.querySelector("button")?.focus();
                setOpenTierColorPicker(null);
            }
        };
        document.addEventListener("pointerdown", closeOnOutsideClick);
        document.addEventListener("keydown", closeOnEscape);
        return () => {
            document.removeEventListener("pointerdown", closeOnOutsideClick);
            document.removeEventListener("keydown", closeOnEscape);
        };
    }, [openTierColorPicker, customizeCakeColorPerTier, openSection, selectedTierIndex]);

    const toggleSection = (section) => {
        setOpenSection((current) =>
            current === section ? null : section
        );
    };

    const handleSizeChange = (e) => setSelectedSize(e.target.value);
    const handleShapeChange = (newForm) => {
        setForm(newForm);
        if (newForm === 3) setSelectedTierIndex(0);
    };
    const themeDecorations = cakeTheme === "birthday"
        ? [
            { id: "birthday_topper1", label: "Birthday Topper 1", Icon: PartyPopper },
            { id: "birthday_topper2", label: "Birthday Topper 2", Icon: PartyPopper },
        ]
        : cakeTheme === "wedding"
            ? [
                { id: "figurine", label: "Figurine", Icon: Crown },
                { id: "wedding_topper", label: "Wedding Topper", Icon: Heart },
                { id: "happy_anniv_topper", label: "Happy Anniversary Topper", Icon: Heart },
                { id: "love_topper", label: "Love Topper", Icon: Heart },
            ]
            : [{ id: "congrats_topper", label: "Congrats Topper", Icon: Sparkles }];
    const allDecorations = [...themeDecorations, ...DECORATION_OPTIONS];
    const decorationLabels = new Map(allDecorations.map(({ id, label }) => [id, label]));
    const SCATTER_DECORATIONS = new Set(["nuts", "sprinkles", "strawberry_cream"]);
    const hasPlacementMarker = (asset) => !SCATTER_DECORATIONS.has(asset);
    const activeDecorationGroups = [];
    for (const { id: asset, label, max } of allDecorations) {
        const addon = (addonPrices || []).find((item) => item.key === asset);
        if (addon?.active === false) continue;
        const ids = (selectedDecorations || []).filter((id) => id === asset).map((id, i) => (i ? `${id}-${i}` : id));
        if (ids.length) {
            activeDecorationGroups.push({
                asset,
                label,
                ids,
                max,
                change: (value) => customization.setDecorationCount(asset, value),
            });
        }
    }
    for (const { key: asset, label, color } of TOPPING_OPTIONS) {
        if (!(asset === "candle" ? singleCandle : customization[asset])) continue;
        const group = { asset, label, color, ids: [asset] };
        if (asset === "balls") {
            group.ids = customization.ballIds;
            group.max = BALL_IDS.length;
            group.change = customization.setBallCount;
        } else if (asset === "chocolate" || asset === "cherry") {
            group.ids = customization[`${asset}Layouts`].map((_, i) => `${asset}-${i}`);
            group.max = asset === "chocolate" ? 3 : 12;
            group.change = asset === "chocolate" ? customization.setChocolateCount : customization.setCherryCount;
        }
        activeDecorationGroups.push(group);
    }
    const activeDecorationCount = activeDecorationGroups.length;
    for (const group of activeDecorationGroups) {
        const { asset, change, ids, max } = group;
        if (change) group.change = value => {
            const count = Math.min(max, Math.max(1, Math.trunc(Number(value)) || 1));
            customization.requestPlacement(asset, () => change(count), ids.length, count);
        };
    }
    const priceBreakdown = getPriceBreakdown();
    const activeTier = CAKE_SIZES[selectedTierIndex] ?? CAKE_SIZES[0];
    const activeTierLabels = TIER_FLAVOR_LABELS[selectedTierIndex + 1] || TIER_FLAVOR_LABELS[1];

    const switchDecorationTab = (nextTab) => {
        setDecorationScrollTarget(null);
        setDecorationTab(nextTab);
        requestAnimationFrame(() => {
            const section = decorationsSectionRef.current;
            const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            section?.querySelector('[aria-selected="true"]')?.focus({ preventScroll: true });
            section?.querySelector('[role="tabpanel"]')?.scrollIntoView({
                behavior: reduceMotion ? "instant" : "smooth", block: "start",
            });
        });
    };

    const handleJumpToCustomize = (assetId) => {
        const group = activeDecorationGroups.find((item) => item.asset === assetId);
        const targetId = group?.ids.includes(activeDecoration) ? activeDecoration : group?.ids[0] || assetId;
        setActiveDecoration(targetId);
        setDecorationTab("customize");
        setDecorationScrollTarget({ id: targetId });
    };

    const handleReviewOrder = () => {
        const reduceMotion = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        orderSummaryRef.current?.focus({ preventScroll: true });
        orderSummaryRef.current?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "end" });
    };

    const handleAddToCart = async () => {
        if (isSubmitting) return;
        setIsSubmitting(true);

        let previewImage;
        try {
            if (dragStore.controller?.isDragging.current) throw new Error("Finish placing your topping before saving your cake.");
            if (dragStore.controller?.hasUnplacedToppings) throw new Error("There is not enough space for these toppings. Move, resize, or remove a topping before saving your cake.");
            previewImage = capturePreview?.();
            if (!previewImage) throw new Error("The cake preview is still loading. Please try again.");
        } catch (error) {
            setOrderStatus("error");
            setErrorMessage(error.message || "Unable to capture your cake preview. Please try again.");
            setIsSubmitting(false);
            setTimeout(() => setOrderStatus(null), 3000);
            return;
        }

        const selectedTier = CAKE_SIZES[selectedTierIndex] ?? CAKE_SIZES[0];
        const payload = createCakeCustomization(customization, {
            tier: selectedTier,
            labels: activeTierLabels,
            previewImage,
        });

        const result = await addCustomCakeToCart(payload);

        if (result.success) {
            setOrderStatus("success");
            setTimeout(() => {
                setOrderStatus(null);
                navigate("/cart");
            }, 1500);
        } else {
            setOrderStatus("error");
            setErrorMessage(
                result.error?.inscription_text?.[0] || result.error?.error || result.error?.message || "Failed to add cake to cart. Please try again."
            );
            setTimeout(() => setOrderStatus(null), 3000);
        }

        setIsSubmitting(false);
    };

    return (
        <div className="w-full lg:w-[400px] lg:h-full lg:min-h-0 lg:shrink-0 flex flex-col lg:rounded-2xl lg:border lg:border-[#E6CCA2] lg:bg-[#FFFDF9]/95 lg:backdrop-blur-xl lg:shadow-xl lg:overflow-clip">
            <aside className="w-full h-auto flex-1 lg:min-h-0 lg:overflow-y-auto lg:overscroll-y-contain lg:[&>*]:shrink-0 bg-[#FFFDF9]/95 border border-[#E6CCA2] rounded-2xl shadow-xl lg:bg-transparent lg:border-0 lg:rounded-none lg:shadow-none p-4 sm:p-6 flex flex-col gap-4 sm:gap-6 custom-scrollbar">
            <h2 className="text-xl font-bold tracking-tight text-[#6E473B]">
                Design Your Cake
            </h2>

            {/* ── Shape ── */}
            <ConfiguratorSection
                title="1. Cake Base Shape"
                isOpen={openSection === "shape"}
                onToggle={() => toggleSection("shape")}
            >
                <div className="flex gap-2">
                    <button
                        type="button"
                        className={`flex-1 py-2.5 text-sm font-medium rounded-xl border transition-all duration-200 cursor-pointer focus:outline-none active:scale-95 flex items-center justify-center gap-1.5 ${form === 1
                            ? "bg-[#C05A11] border-[#C05A11] text-white font-semibold shadow-md shadow-[#C05A11]/20"
                            : "bg-white border-[#E6CCA2] text-[#6E473B] hover:bg-[#FDF6E2]"
                            }`}
                        onClick={() => handleShapeChange(1)}
                    >
                        <Circle className="w-4 h-4" /> Round
                    </button>
                    <button
                        type="button"
                        className={`flex-1 py-2.5 text-sm font-medium rounded-xl border transition-all duration-200 cursor-pointer focus:outline-none active:scale-95 flex items-center justify-center gap-1.5 ${form === 2
                            ? "bg-[#C05A11] border-[#C05A11] text-white font-semibold shadow-md shadow-[#C05A11]/20"
                            : "bg-white border-[#E6CCA2] text-[#6E473B] hover:bg-[#FDF6E2]"
                            }`}
                        onClick={() => handleShapeChange(2)}
                    >
                        <Square className="w-4 h-4" /> Rectangle
                    </button>
                    <button
                        type="button"
                        className={`flex-1 py-2.5 text-sm font-medium rounded-xl border transition-all duration-200 cursor-pointer focus:outline-none active:scale-95 flex items-center justify-center gap-1.5 ${form === 3
                            ? "bg-[#C05A11] border-[#C05A11] text-white font-semibold shadow-md shadow-[#C05A11]/20"
                            : "bg-white border-[#E6CCA2] text-[#6E473B] hover:bg-[#FDF6E2]"
                            }`}
                        onPointerDown={() => preloadCakeAsset("heart")}
                        onClick={() => handleShapeChange(3)}
                    >
                        <Heart className="w-4 h-4" /> Heart
                    </button>
                </div>
                {form === 3 && (
                    <div role="note" className="mt-3 rounded-xl border border-[#E6CCA2] bg-[#FDF6E2] px-3 py-2.5 text-xs font-semibold text-[#6E473B]">
                        Heart shape is available in Tier 1 (1 tier) only.
                    </div>
                )}
            </ConfiguratorSection>

            {/* ── Tier & Size ── */}
            <ConfiguratorSection
                title="2. Tier & Size"
                isOpen={openSection === "tier"}
                onToggle={() => toggleSection("tier")}
            >
                <h3 className="text-xs font-semibold tracking-wider text-[#A05A2C] uppercase mb-3">Tier Layout</h3>
                <div className="flex flex-wrap gap-2 mb-4">
                    {CAKE_SIZES.slice(0, form === 3 ? 1 : CAKE_SIZES.length).map((item, idx) => (
                        <button
                            key={item.tier}
                            type="button"
                            onPointerDown={() => preloadCakeAsset(cakeBaseId(form, idx, designStyle))}
                            className={`px-4 py-2 text-sm font-medium rounded-xl border transition-all duration-200 cursor-pointer focus:outline-none active:scale-95 ${selectedTierIndex === idx
                                ? "bg-[#C05A11] border-[#C05A11] text-white font-semibold shadow-md shadow-[#C05A11]/20"
                                : "bg-white border-[#E6CCA2] text-[#6E473B] hover:bg-[#FDF6E2]"}`}
                            onClick={() => {
                                setSelectedTierIndex(idx);
                                setSelectedSize(CAKE_SIZES[idx].sizes[0]);
                            }}
                        >
                            {item.tier}
                        </button>
                    ))}
                </div>
                <h3 className="text-xs font-semibold tracking-wider text-[#A05A2C] uppercase mb-2">Base Dimensions</h3>
                <div className="relative w-full">
                    <select
                        id="size-select"
                        className="w-full px-4 py-2.5 text-sm rounded-xl bg-white border border-[#E6CCA2] text-[#6E473B] appearance-none focus:outline-none focus:border-[#C05A11] focus:ring-1 focus:ring-[#C05A11]/30 cursor-pointer"
                        value={selectedSize}
                        onChange={handleSizeChange}
                    >
                        {CAKE_SIZES[selectedTierIndex].sizes.map((s) => (
                            <option key={s} value={s} className="bg-white text-[#6E473B]">{s}</option>
                        ))}
                    </select>
                    <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[#A05A2C] pointer-events-none text-xs">▼</span>
                </div>
            </ConfiguratorSection>

            {/* ── Design Style ── */}
            <ConfiguratorSection
                title="3. Design Style"
                isOpen={openSection === "designStyle"}
                onToggle={() => toggleSection("designStyle")}
            >
                <div className="flex gap-2">
                    {designStyles.map((style) => (
                        <button
                            key={style}
                            type="button"
                            aria-pressed={designStyle === style}
                            className={`flex-1 py-2.5 text-sm font-medium rounded-xl border capitalize ${designStyle === style
                                ? "bg-[#C05A11] border-[#C05A11] text-white"
                                : "bg-white border-[#E6CCA2] text-[#6E473B]"}`}
                            onClick={() => setDesignStyle(style)}
                        >
                            {style === "wafer_paper" ? "Wafer Paper" : style}
                        </button>
                    ))}
                </div>
            </ConfiguratorSection>

            {/* ── Cake Theme ── */}
            <ConfiguratorSection
                title="4. Cake Theme"
                isOpen={openSection === "cakeTheme"}
                onToggle={() => toggleSection("cakeTheme")}
            >
                <div className="flex flex-wrap gap-2">
                    {[["birthday", "Birthday"], ["wedding", "Wedding / Anniversary"], ["others", "Others"]].map(([value, label]) => (
                        <button
                            key={value}
                            type="button"
                            className={`px-3 py-2 text-xs font-medium rounded-xl border ${cakeTheme === value
                                ? "bg-[#C05A11] border-[#C05A11] text-white"
                                : "bg-white border-[#E6CCA2] text-[#6E473B]"}`}
                            onClick={() => setCakeTheme(value)}
                        >
                            {label}
                        </button>
                    ))}
                </div>
            </ConfiguratorSection>

            {/* ── Cake Color ── */}
            <ConfiguratorSection
                title="5. Cake Color"
                isOpen={openSection === "cakeColor"}
                onToggle={() => toggleSection("cakeColor")}
            >
                <div className="flex flex-wrap gap-2.5">
                    {cakeColors.map((c) => (
                        <button
                            key={c.name}
                            type="button"
                            className={`w-9 h-9 rounded-full border-2 transition-all duration-200 cursor-pointer active:scale-90 hover:scale-105 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100 disabled:active:scale-100 focus:outline-none ${activeTierLabels.every((_, idx) =>
                                (tierColors[idx]?.cakeColorOverride ?? cakeColor.color) === c.color)
                                ? "border-[#C05A11] ring-2 ring-[#C05A11]/30 scale-105 shadow-md"
                                : "border-transparent shadow-sm"
                                }`}
                            style={{ background: c.color }}
                            title={c.name}
                            onClick={() => setCakeColor(c)}
                            disabled={customizeCakeColorPerTier}
                            aria-label={`Cake color ${c.name}`}
                            aria-describedby="cake-color-note"
                        />
                    ))}
                </div>
                <p id="cake-color-note" className="mt-3 text-xs text-[#A07060]">
                    All textures use your cake color.
                </p>
                <div className="mt-3 flex flex-col">
                    <button
                        type="button"
                        className="self-start px-3 py-1.5 text-[11px] font-semibold text-[#A05A2C] bg-white border border-[#E6CCA2] rounded-lg hover:bg-[#FDF6E2] transition-all cursor-pointer active:scale-95"
                        onClick={resetTierCakeColors}
                    >
                        ↺ Reset tier colors to cake color
                    </button>
                </div>
                <label className="mt-3 flex items-center gap-2 text-sm font-medium text-[#6E473B] cursor-pointer">
                    <input
                        type="checkbox"
                        className="accent-[#C05A11]"
                        checked={customizeCakeColorPerTier}
                        onChange={(event) => setCustomizeCakeColorPerTier(event.target.checked)}
                    />
                    Customize color per tier
                </label>
                {customizeCakeColorPerTier && (
                    <div className="mt-3 flex flex-col gap-3">
                        {activeTierLabels.map((label, idx) => {
                            const color = tierColors[idx]?.cakeColorOverride ?? cakeColor.color;
                            return (
                                <div key={`tier-color-${idx}`} ref={openTierColorPicker === idx ? tierColorPickerRef : null}>
                                    <button
                                        type="button"
                                        className="flex w-full items-center gap-2 p-3 bg-white rounded-xl border border-[#E6CCA2] text-left text-sm font-medium text-[#6E473B] cursor-pointer focus:outline-none focus:border-[#C05A11] disabled:opacity-40 disabled:cursor-not-allowed"
                                        onClick={() => setOpenTierColorPicker((current) => current === idx ? null : idx)}
                                        aria-label={`${label} cake color`}
                                        aria-expanded={openTierColorPicker === idx}
                                        aria-controls={`tier-color-palette-${idx}`}
                                        aria-describedby="cake-color-note"
                                    >
                                        <span
                                            className="w-9 h-9 shrink-0 rounded-full border-2 border-[#E6CCA2] inline-block shadow-sm"
                                            style={{ backgroundColor: color }}
                                        />
                                        {label}

                                        <span className="ml-auto text-[#C05A11]" aria-hidden="true">⌄</span>
                                    </button>
                                    {openTierColorPicker === idx && (
                                        <div
                                            id={`tier-color-palette-${idx}`}
                                            role="group"
                                            aria-label={`${label} cake color palette`}
                                            className="mt-2 rounded-xl bg-[#FFFDF9] py-3 shadow-lg ring-1 ring-[#E6CCA2]"
                                        >
                                            <div className="flex flex-wrap gap-2.5">
                                                {cakeColors.map((c) => (
                                                    <button
                                                        key={c.name}
                                                        type="button"
                                                        className={`w-9 h-9 rounded-full border-2 transition-all duration-200 cursor-pointer active:scale-90 hover:scale-105 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:scale-100 disabled:active:scale-100 focus:outline-none ${color === c.color
                                                            ? "border-[#C05A11] ring-2 ring-[#C05A11]/30 scale-105 shadow-md"
                                                            : "border-transparent shadow-sm"
                                                            }`}
                                                        style={{ background: c.color }}
                                                        title={c.name}
                                                        onClick={() => {
                                                            setTierCakeColorOverride(idx, c.color);
                                                            tierColorPickerRef.current?.querySelector("button")?.focus();
                                                            setOpenTierColorPicker(null);
                                                        }}
                                                        aria-label={`${label} cake color ${c.name}`}
                                                        aria-pressed={color === c.color}
                                                    />
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
                {/* ── Icing Color ── */}
                {(designStyle === "drip" || designStyle === "coquette") && <fieldset className="mt-4">
                    <legend className="mb-2 text-sm font-semibold text-[#6E473B]">Icing Color</legend>
                    <div className="flex flex-wrap gap-2.5">
                        {icingColors.map((c) => (
                            <button
                                key={c.name}
                                type="button"
                                className={`group relative w-9 h-9 rounded-full border-2 transition-all duration-200 cursor-pointer active:scale-90 hover:scale-105 focus:outline-none ${icingColor.name === c.name
                                    ? "border-[#C05A11] ring-2 ring-[#C05A11]/30 scale-105 shadow-md"
                                    : "border-transparent shadow-sm"
                                    }`}
                                style={{ background: c.color }}
                                title={c.name}
                                onClick={() => setIcingColor(c)}
                                aria-label={`Icing color ${c.name}`}
                            >
                                <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 text-[9px] font-medium text-[#A07060] opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none capitalize">{c.name}</span>
                            </button>
                        ))}
                    </div>
                </fieldset>}
            </ConfiguratorSection>

            <ConfiguratorSection
                title="6. Texture"
                isOpen={openSection === "texture"}
                onToggle={() => toggleSection("texture")}
            >
                <div className="grid grid-cols-2 gap-2">
                    {Object.entries(CAKE_TEXTURES).map(([id, texture]) => {
                        const selected = cakeTexture.selectedTexture === id;
                        const loading = selected && cakeTexture.loading;
                        return (
                            <button key={id} type="button" aria-pressed={selected} aria-busy={loading}
                                onClick={() => setCakeTexture(previous => previous.selectedTexture === id
                                    ? previous
                                    : { ...previous, selectedTexture: id, loading: true })}
                                className="relative flex cursor-pointer flex-col overflow-hidden rounded-xl border border-[#E6CCA2] bg-white text-xs sm:text-sm font-semibold text-[#6E473B] hover:border-[#C05A11] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#844414] aria-pressed:border-[#C05A11] aria-pressed:bg-[#F8E6CC] aria-pressed:ring-1 aria-pressed:ring-[#C05A11]">
                                <TexturePreview id={id} url={selected ? texture.preview : null} />
                                {selected && <span className="absolute right-2 top-2 rounded-full bg-[#A84E0E] p-1 text-white">
                                    {loading ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-label="Loading texture" />
                                        : <Check className="size-4" aria-hidden="true" />}
                                </span>}
                                <span className="m-auto py-2">{texture.label}</span>
                            </button>
                        );
                    })}
                </div>
            </ConfiguratorSection>

            <ConfiguratorSection
                title="7. Tier Flavor Layout"
                isOpen={openSection === "flavor"}
                onToggle={() => toggleSection("flavor")}
            >
                <div className="flex flex-col gap-3">
                    {selectedTierFlavors.map((id, index) => (
                        <label key={index} className="text-sm font-semibold text-[#6E473B]">
                            Tier {index + 1}{selectedTierIndex > 0 && (index === 0 ? " (Bottom)" : index === selectedTierIndex ? " (Top)" : "")}
                            <span className="relative mt-1.5 flex min-h-11 items-center justify-between gap-3 rounded-xl border border-[#E6CCA2] bg-white px-3 py-2.5 font-medium focus-within:ring-2 focus-within:ring-[#A84E0E]">
                                <span aria-hidden="true">{tierFlavorLabels[index]}</span>
                                <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-[#A84E0E]" />
                                <select className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0"
                                    value={id} onChange={event => setTierLayerFlavor(index, event.target.value)}>
                                    {FLAVOR_OPTIONS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                                </select>
                            </span>
                        </label>
                    ))}
                    <button type="button" onClick={resetTierFlavorOverrides}
                        className="self-start cursor-pointer rounded-lg border border-[#E6CCA2] bg-white px-3 py-2 text-xs font-semibold text-[#844414] hover:bg-[#FDF6E2]">
                        Reset tier flavors
                    </button>
                </div>
            </ConfiguratorSection>

            {/* ── Cake Message ── */}
            <ConfiguratorSection
                title="8. Cake Message"
                isOpen={openSection === "message"}
                onToggle={() => toggleSection("message")}
            >
                <div className="flex flex-col gap-2.5">
                    <input
                        className="w-full px-4 py-2.5 text-sm rounded-xl bg-white border border-[#E6CCA2] text-[#6E473B] placeholder-[#CBB294] focus:outline-none focus:border-[#C05A11] focus:ring-1 focus:ring-[#C05A11]/30 transition-all"
                        value={inscriptionText}
                        maxLength={MAX_CAKE_MESSAGE_LENGTH}
                        placeholder="Add cake message"
                        onChange={(event) => setInscriptionText(event.target.value.slice(0, MAX_CAKE_MESSAGE_LENGTH))}
                    />
                    {form !== 3 && <label className="flex flex-col gap-2 text-xs font-medium text-[#6E473B]">
                        Placement
                        <select aria-label="Message placement" value={inscriptionLayout.surface || "top"}
                            onChange={event => setInscriptionLayout({ surface: event.target.value })}
                            className="w-full rounded-xl border border-[#E6CCA2] bg-white px-4 py-2.5 text-sm">
                            <option value="top">Top surface</option>
                            <option value="side">Side wall</option>
                        </select>
                    </label>}
                    {inscriptionLayout.surface === "side" && <>
                        <label className="flex flex-col gap-2 text-xs font-medium text-[#6E473B]">
                            Text tier
                            <select aria-label="Text tier" value={Math.min(inscriptionLayout.tier, selectedTierIndex)}
                                onChange={event => setInscriptionLayout({ tier: Number(event.target.value), sideY: null })}
                                className="w-full rounded-xl border border-[#E6CCA2] bg-white px-4 py-2.5 text-sm">
                                {Array.from({ length: selectedTierIndex + 1 }, (_, tier) =>
                                    <option key={tier} value={tier}>Tier {tier + 1}{tier === 0 ? " (bottom)" : tier === selectedTierIndex ? " (top)" : ""}</option>)}
                            </select>
                        </label>
                        {form !== 1 && <label className="flex flex-col gap-2 text-xs font-medium text-[#6E473B]">
                            Wall face
                            <select aria-label="Wall face" value={inscriptionLayout.face}
                                onChange={event => setInscriptionLayout({ face: event.target.value, sideX: 0 })}
                                className="w-full rounded-xl border border-[#E6CCA2] bg-white px-4 py-2.5 text-sm">
                                {["front", "back", "left", "right"].map(face =>
                                    <option key={face} value={face}>{face[0].toUpperCase() + face.slice(1)}</option>)}
                            </select>
                        </label>}
                    </>}
                    <div className="relative w-full">
                        <select
                            className="w-full px-4 py-2.5 text-sm rounded-xl bg-white border border-[#E6CCA2] text-[#6E473B] appearance-none focus:outline-none focus:border-[#C05A11] focus:ring-1 focus:ring-[#C05A11]/30 cursor-pointer"
                            value={textFont}
                            onChange={(event) => setTextFont(event.target.value)}
                        >
                            {TEXT_FONT_OPTIONS.map((fontOption) => (
                                <option key={fontOption.value} value={fontOption.value}>
                                    {fontOption.label}
                                </option>
                            ))}
                        </select>
                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[#A05A2C] pointer-events-none text-xs">▼</span>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                        {INSCRIPTION_COLOR_OPTIONS.map((colorOption) => (
                            <button
                                key={colorOption.value}
                                type="button"
                                className={`w-8 h-8 rounded-full border-2 transition-all duration-200 cursor-pointer active:scale-90 hover:scale-105 focus:outline-none ${inscriptionColor === colorOption.value
                                    ? "border-[#C05A11] ring-2 ring-[#C05A11]/30 scale-105 shadow-md"
                                    : "border-[#E6CCA2] shadow-sm"
                                    }`}
                                style={{ backgroundColor: colorOption.value }}
                                title={colorOption.label}
                                aria-label={`Message color ${colorOption.label}`}
                                onClick={() => setInscriptionColor(colorOption.value)}
                            />
                        ))}
                    </div>
                    <label className="flex flex-col gap-2 text-xs font-medium text-[#6E473B]" htmlFor="cake-message-size">
                        <span className="flex justify-between">Text Size <span>{textSize}%</span></span>
                        <input id="cake-message-size" type="range" min="50" max="200" step="5" value={textSize}
                            onChange={(event) => setTextSize(Number(event.target.value))}
                            className="w-full accent-[#C05A11] cursor-pointer" />
                    </label>
                    {inscriptionLayout.surface !== "side" && <label className="flex flex-col gap-2 text-xs font-medium text-[#6E473B]" htmlFor="cake-message-curve">
                        <span className="flex justify-between">Curve Text <span>{inscriptionLayout.curve === 0 ? "Straight" : `${inscriptionLayout.curve}%`}</span></span>
                        <input id="cake-message-curve" type="range" min="-100" max="100" step="1" value={inscriptionLayout.curve}
                            onChange={(event) => setInscriptionLayout({ curve: Number(event.target.value) })}
                            className="w-full accent-[#C05A11] cursor-pointer" />
                    </label>}
                    <p className="flex items-center gap-1.5 text-xs text-[#6E473B]">
                        <HandGrab className="h-4 w-4" aria-hidden="true" /> Drag the message on the cake to position it.
                    </p>
                </div>
            </ConfiguratorSection>

            {/* ── Decorations ── */}
            <ConfiguratorSection
                title="9. Decorations"
                isOpen={openSection === "decorations"}
                onToggle={() => {
                    setDecorationScrollTarget(null);
                    toggleSection("decorations");
                }}
                allowSticky
                sectionRef={decorationsSectionRef}
            >
                <div
                    role="tablist"
                    aria-label="Decoration views"
                    onKeyDown={(event) => {
                        if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                            event.preventDefault();
                            const next = decorationTab === "choose" ? "customize" : "choose";
                            switchDecorationTab(next);
                        }
                    }}
                    className="sticky top-[var(--cake-mobile-preview-height)] lg:-top-6 z-[9] -mx-5 mb-3.5 border-b border-[#ECD9B4] bg-[#FDF6E2] px-5 py-2 max-[359px]:px-2"
                >
                    <div className="flex gap-1 rounded-xl border border-[#ECD9B4] bg-[#FFFDF9] p-1">
                        <button
                            id="decorations-tab-choose"
                            type="button"
                            role="tab"
                            aria-selected={decorationTab === "choose"}
                            aria-controls="decorations-panel-choose"
                            tabIndex={decorationTab === "choose" ? 0 : -1}
                            onClick={() => switchDecorationTab("choose")}
                            className={`inline-flex min-h-9 flex-1 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#853B0B] sm:gap-1.5 sm:text-xs ${
                                decorationTab === "choose"
                                    ? "bg-[#C05A11] text-white shadow-sm"
                                    : "text-[#6E473B] hover:bg-[#FDF6E2]"
                            }`}
                        >
                            <LayoutGrid className="size-3.5 shrink-0" aria-hidden="true" />
                            <span>Choose Items</span>
                        </button>
                        <button
                            id="decorations-tab-customize"
                            type="button"
                            role="tab"
                            aria-selected={decorationTab === "customize"}
                            aria-controls="decorations-panel-customize"
                            tabIndex={decorationTab === "customize" ? 0 : -1}
                            onClick={() => switchDecorationTab("customize")}
                            className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#853B0B] sm:gap-1.5 sm:px-2.5 sm:text-xs ${
                                decorationTab === "customize"
                                    ? "bg-[#C05A11] text-white shadow-sm"
                                    : "text-[#6E473B] hover:bg-[#FDF6E2]"
                            }`}
                        >
                            <SlidersHorizontal className="size-3.5 shrink-0" aria-hidden="true" />
                            <span>Customize & Map</span>
                            <span
                                className={`inline-flex min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums ${
                                    decorationTab === "customize"
                                        ? "bg-white/25 text-white"
                                        : activeDecorationCount > 0
                                            ? "bg-[#C05A11]/15 text-[#A84E0E]"
                                            : "bg-[#E6CCA2]/70 text-[#6E473B]"
                                }`}
                            >
                                {activeDecorationCount}
                                <span className="sr-only"> active</span>
                            </span>
                        </button>
                    </div>
                </div>

                {decorationTab === "choose" ? (
                    <div
                        id="decorations-panel-choose"
                        role="tabpanel"
                        className="scroll-mt-16 lg:scroll-mt-20"
                        aria-labelledby="decorations-tab-choose"
                    >
                        {(() => {
                            const icons = {
                                ginko_leaf: Leaf, cute_flower: Flower2, giftbox: Gift, mini_liquor: Wine,
                                hershey_kisses: Candy, ribbon: Ribbon, oreo: Cookie, flower1: Flower2,
                                flower2: Flower2, floral: Flower2, butterfly: PiButterfly, ball1: Circle,
                                heart_topper: Heart, star_topper: Star, strawberry_cream: Dessert,
                            };
                            const groups = [
                                ["Celebration Toppers", themeDecorations.map(({ id }) => id)],
                                ["Flowers & Nature", ["flower1", "flower2", "cute_flower", "ginko_leaf", "butterfly", "floral"]],
                                ["Accents & Decorations", ["candle", "numberCandle", "giftbox", "ribbon", "mini_liquor", "ball1", "balls", "heart_topper", "star_topper"]],
                                ["Sweets & Toppings", ["chocolate", "hershey_kisses", "oreo", "cherry", "nuts", "sprinkles", "strawberry_cream"]],
                            ];
                            const cards = new Map();
                            const renderToggle = ({ id, label, Icon, isOn, onClick, onPointerDown }) => {
                                const statusBadge = (
                                    <span className={`inline-flex items-center justify-center shrink-0 whitespace-nowrap w-8 max-[420px]:w-7 h-5 rounded text-[10px] uppercase font-bold tracking-wider ${isOn ? "bg-[#C05A11] text-white" : "bg-[#E6CCA2] text-[#6E473B]"}`}>
                                        {customization.pendingPlacement?.asset === id || loadingDecorations.some(key => key.split("-")[0] === id)
                                            ? <LoaderCircle className="w-3 h-3 animate-spin" aria-label="Loading" />
                                            : isOn ? "ON" : "OFF"}
                                    </span>
                                );
                                return (
                                    <div
                                        key={id}
                                        className={`flex min-h-[54px] min-w-0 flex-col overflow-hidden rounded-xl border ${isOn ? "border-[#C05A11] bg-[#C05A11]/10 text-[#A84E0E] shadow-inner" : "border-[#E6CCA2] bg-white text-[#6E473B]"}`}
                                    >
                                        <button
                                            type="button"
                                            className={`flex flex-1 items-center justify-between gap-2 min-h-[48px] w-full min-w-0 px-3 py-2 max-[420px]:gap-1 max-[420px]:px-1.5 text-xs transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#853B0B] ${isOn ? "font-semibold hover:bg-[#C05A11]/5" : "font-medium hover:bg-[#FFFDF9]"}`}
                                            onPointerDown={onPointerDown}
                                            disabled={!!customization.pendingPlacement}
                                            onClick={onClick}
                                            aria-pressed={isOn}
                                        >
                                            <span className="flex items-center gap-2 min-w-0 flex-1 max-[420px]:gap-1">
                                                <Icon className="w-3.5 h-3.5 shrink-0" />
                                                <span className={`min-w-0 text-left ${id === "happy_anniv_topper" || id === "strawberry_cream" ? "text-[11px] leading-3 tracking-tight" : "text-xs leading-tight"}`}>{label}</span>
                                            </span>
                                            {statusBadge}
                                        </button>
                                        {id === "floral" && !isOn && customization.blockedSide && <button type="button"
                                            className="border-t border-[#ECD9B4] py-2 text-xs font-bold text-[#A84E0E]"
                                            onClick={() => customization.chooseFloralSide(customization.blockedSide === "Right" ? "Left" : "Right")}>
                                            Try {customization.blockedSide === "Right" ? "Left" : "Right"} side
                                        </button>}
                                        {isOn && <button
                                            type="button"
                                            aria-label={`Customize ${label}${hasPlacementMarker(id) ? " / Map" : ""}`}
                                            onClick={() => handleJumpToCustomize(id)}
                                            className="flex w-full cursor-pointer items-center justify-center gap-1 border-t border-[#C05A11]/20 bg-[#FFFDF9]/85 px-2 py-1.5 text-[10px] font-bold text-[#A84E0E] transition-colors hover:bg-[#FAE4CA]/70 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#853B0B]"
                                        >
                                            <SlidersHorizontal className="size-3 shrink-0" aria-hidden="true" />
                                            <span>{hasPlacementMarker(id) ? "Customize / Map" : "Customize"}</span>
                                        </button>}
                                    </div>
                                );
                            };

                            for (const { id, label, Icon = icons[id] } of allDecorations) {
                                const addon = (addonPrices || []).find((item) => item.key === id);
                                if (addon?.active === false) continue;
                                const isOn = (selectedDecorations || []).includes(id);
                                cards.set(id, renderToggle({
                                    id, label, Icon, isOn,
                                    onPointerDown: () => { if (!isOn && id !== "floral") preloadCakeAsset(id); },
                                    onClick: () => isOn ? setSelectedDecoration(id)
                                        : customization.requestPlacement(id, () => setSelectedDecoration(id)),
                                }));
                            }
                            for (const { label, Icon, value, set, key = label.toLowerCase() } of [
                                { key: "candle", label: "Single Candle", Icon: Flame, value: singleCandle, set: setSingleCandle },
                                { key: "numberCandle", label: "Number Candle", Icon: Hash, value: numberCandle, set: setNumberCandle },
                                { label: "Chocolate", Icon: Cookie, value: chocolate, set: setChocolate },
                                { label: "Balls", Icon: Sparkles, value: balls, set: setBalls },
                                { label: "Nuts", Icon: Wheat, value: nuts, set: setNuts },
                                { label: "Cherry", Icon: Cherry, value: cherry, set: setCherry },
                                { label: "Sprinkles", Icon: Sparkles, value: sprinkles, set: setSprinkles },
                            ]) {
                                cards.set(key, renderToggle({
                                    id: key, label, Icon, isOn: value,
                                    onClick: () => {
                                        const id = key === "cherry" || key === "chocolate" ? `${key}-0` : key;
                                        if (!value) return customization.requestPlacement(key, () => {
                                            set(true);
                                            setActiveDecoration(id);
                                        });
                                        set(false);
                                        if (activeDecoration?.split("-")[0] === key) setActiveDecoration(null);
                                    },
                                }));
                            }

                            return groups.map(([heading, ids]) => {
                                const items = ids.map(id => cards.get(id)).filter(Boolean);
                                return items.length > 0 && (
                                    <div key={heading} className="mt-3 first:mt-0">
                                        <h4 className="text-[11px] font-semibold tracking-wide uppercase text-[#A05A2C] mb-1.5">{heading}</h4>
                                        <div className="grid grid-cols-2 gap-2.5 items-stretch">{items}</div>
                                        {ids.includes("nuts") && <p className="mt-2 text-xs text-[#7E574C]">Choose either Strawberry and Cream or Nuts.</p>}
                                    </div>
                                );
                            });
                        })()}

                        {activeDecorationCount >= 1 && (
                            <div className="sticky bottom-[calc(4.25rem+env(safe-area-inset-bottom))] lg:-bottom-6 z-[8] -mx-5 mt-4 -mb-5 rounded-b-xl border-t border-[#ECD9B4] bg-[#FDF6E2]/95 px-4 py-2.5 shadow-[0_-4px_12px_rgba(110,71,59,0.06)] backdrop-blur-sm">
                                <button
                                    type="button"
                                    onClick={() => switchDecorationTab("customize")}
                                    className="flex min-h-9 w-full cursor-pointer items-center justify-center gap-1 rounded-xl bg-[#C05A11]/10 px-1 py-2 text-[11px] sm:gap-1.5 sm:text-xs font-bold text-[#A84E0E] transition-colors hover:bg-[#C05A11]/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#853B0B]"
                                >
                                    <span className="shrink-0 tabular-nums">{activeDecorationCount} active</span>
                                    <span aria-hidden="true">·</span>
                                    <span>Open Placement & Customize</span>
                                    <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
                                </button>
                            </div>
                        )}
                    </div>
                ) : (
                    <div
                        id="decorations-panel-customize"
                        role="tabpanel"
                        className="scroll-mt-16 lg:scroll-mt-20"
                        aria-labelledby="decorations-tab-customize"
                    >
                        <CustomizedDecorations
                            groups={activeDecorationGroups}
                            onBrowseDecorations={() => switchDecorationTab("choose")}
                            scrollTarget={decorationScrollTarget}
                            onScrollTarget={setDecorationScrollTarget}
                        />
                    </div>
                )}
            </ConfiguratorSection>

            {/* ── Randomize ── */}
            <button
                type="button"
                className="w-full py-3 text-sm font-semibold text-[#C05A11] bg-white border-2 border-[#C05A11] rounded-xl shadow-sm hover:bg-[#C05A11]/5 active:scale-[0.98] transition-all cursor-pointer flex items-center justify-center gap-2"
                onClick={generateRandomCake}
            >
                <Dices className="w-4 h-4" /> Randomize My Cake!
            </button>

            {/* ── Price & Add to Cart ── */}
            <div ref={orderSummaryRef} tabIndex={-1} className="scroll-mb-24 lg:scroll-mb-6 flex flex-col gap-4 sm:gap-6">
                <div className="mt-2 pt-4 border-t border-[#E6CCA2]/60 flex flex-col gap-1.5">
                    {pricingLoading && (
                        <div className="text-xs text-[#A07060] animate-pulse">Loading latest prices...</div>
                    )}
                    {pricingError && (
                        <div className="text-xs text-red-600 font-semibold bg-red-50 p-2.5 rounded-lg border border-red-200">{pricingError}</div>
                    )}
                    <div className="flex items-center justify-between p-4 rounded-xl bg-[#C05A11]/10 border border-[#C05A11]/20">
                        <span className="text-sm font-medium text-[#6E473B]">Total Price:</span>
                        <span className="text-xl font-black text-[#C05A11]">₱{calculatePrice().toFixed(2)}</span>
                    </div>
                </div>

                {/* ── Add to Cart ── */}
                <button
                    type="button"
                    className="w-full py-3.5 bg-[#C05A11] hover:bg-[#A84E0E] text-white font-bold rounded-xl shadow-md shadow-[#C05A11]/20 transition-all active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none cursor-pointer text-base text-center flex items-center justify-center gap-2"
                    onClick={handleAddToCart}
                    disabled={isSubmitting || !!pricingError || cakeTexture.loading}
                >
                    {isSubmitting ? "Adding..." : <><ShoppingCart className="w-5 h-5" /> Add to Cart</>}
                </button>
            </div>

            {orderStatus === "success" && (
                <div className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] lg:bottom-20 right-4 lg:right-6 z-50 bg-[#2E7D32] text-white font-semibold text-sm px-5 py-3.5 rounded-xl shadow-xl flex items-center gap-2 animate-bounce">
                    <CheckCircle2 className="w-5 h-5 text-white" /> Added to cart! Redirecting...
                </div>
            )}
            {orderStatus === "error" && (
                <div className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] lg:bottom-20 right-4 lg:right-6 z-50 bg-[#C62828] text-white font-semibold text-sm px-5 py-3.5 rounded-xl shadow-xl flex items-center gap-2">
                    <XCircle className="w-5 h-5 text-white" /> {errorMessage}
                </div>
            )}
            </aside>
            <LivePriceBar
                breakdown={priceBreakdown}
                tierLabel={activeTier.tier}
                selectedSize={selectedSize}
                decorationLabels={decorationLabels}
                pricingLoading={pricingLoading}
                pricingError={pricingError}
                onReviewOrder={handleReviewOrder}
            />
        </div>
    );
}

function TransformToolbar({ mode, onChange }) {
    const moving = mode === "translate";
    const Icon = moving ? Move : RotateCw;
    const button = "pointer-events-auto inline-flex items-center justify-center gap-1.5 px-2.5 py-1 sm:px-3 sm:py-0 sm:min-h-9 rounded-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800";
    return (
        <div className="absolute top-2 sm:top-3 inset-x-0 z-30 flex flex-col items-center max-sm:landscape:items-start sm:gap-1.5 px-1 pointer-events-none">
            <div role="group" aria-label="Transform mode" className="flex items-center gap-1 whitespace-nowrap rounded-full bg-white p-0.5 pl-3 sm:p-1 sm:pl-4 text-xs sm:text-sm font-semibold text-slate-800 shadow-md">
                <span className="mr-1"><span className="hidden sm:inline">Transform </span>Mode:</span>
                <button type="button" aria-pressed={moving} onClick={() => onChange("translate")}
                    className={`${button} ${moving ? "bg-[#C05A11] text-white" : "hover:bg-orange-50"}`}>
                    <Move aria-hidden="true" size={18} /> Move
                </button>
                <span aria-hidden="true" className="h-4 w-px bg-slate-200" />
                <button type="button" aria-pressed={!moving} onClick={() => onChange("rotate")}
                    className={`${button} ${!moving ? "bg-[#C05A11] text-white" : "hover:bg-violet-50"}`}>
                    <RotateCw aria-hidden="true" size={18} /> Rotate
                </button>
            </div>
            <div role="status" className={`hidden sm:flex items-center gap-2 rounded-xl px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs text-white shadow-sm ${moving ? "bg-[#C05A11]" : "bg-[#C05A11]"}`}>
                <Icon aria-hidden="true" size={22} />
                <span><strong>{moving ? "Drag / Move Mode" : "Rotate Mode"}</strong> — {moving ? "Click and drag the arrows to move." : "Drag the colored arcs to rotate."}</span>
            </div>
        </div>
    );
}

// ────── BuildBentoContent ──────
function BuildBentoContent() {
    const {
        form, designStyle,
        selectedTierIndex,
        setSelectedTierIndex,
        selectedSize,
        setSelectedSize,
        setActiveDecoration,
        transformMode, setTransformMode,
    } = useCustomization();

    const navigate = useNavigate();
    const [autoSpin, setAutoSpin] = useState(false);
    const [isCakeReady, setIsCakeReady] = useState(false);
    const cakeAsset = cakeBaseId(form, selectedTierIndex, designStyle);
    useEffect(() => {
        preloadCakeAsset("stand");
        preloadCakeAsset(cakeAsset);
    }, [cakeAsset]);

    const cakeGroupRef = useRef(null);
    const orbitControlsRef = useRef(null);
    const capturePreviewRef = useRef(null);

    const handleResetView = () => {
        setAutoSpin(false);

        // Reset only the cake's horizontal heading.
        if (cakeGroupRef.current) {
            cakeGroupRef.current.rotation.y = 0;
        }

        const controls = orbitControlsRef.current;

        if (controls) {
            const camera = controls.object;
            const target = controls.target;

            const offsetX = camera.position.x - target.x;
            const offsetZ = camera.position.z - target.z;

            const horizontalDistance = Math.sqrt(
                offsetX * offsetX + offsetZ * offsetZ
            );

            camera.position.x = target.x;
            camera.position.z = target.z + horizontalDistance;

            camera.lookAt(target);
            controls.update();
        }
    };

    return (
        <div className="cake-builder-page min-h-screen lg:h-dvh lg:min-h-0 lg:overflow-hidden w-full max-w-full overflow-x-clip lg:overflow-x-hidden bg-[#FCF8EE] pt-2 pb-[calc(5.25rem+env(safe-area-inset-bottom))] lg:pb-0 flex flex-col antialiased font-sans">
            <ToppingDragIndicator />
            {/* Main responsive wrapper layout */}
            <div className="max-w-7xl w-full mx-auto p-3 sm:p-4 md:p-6 lg:p-8 flex flex-col lg:flex-row lg:flex-1 lg:min-h-0 gap-4 items-start">

                {/* 3D Canvas Box */}
                <div className="cake-preview-column w-full flex-1 self-start relative z-10 lg:z-auto" aria-busy={!isCakeReady}>
                    <div className="cake-preview-shell w-full relative bg-white border border-[#E6CCA2] rounded-2xl shadow-sm overflow-hidden flex flex-col">
                        <button
                            type="button"
                            onClick={() => navigate(-1)}
                            className={`absolute ${transformMode ? "bottom-3 sm:bottom-auto sm:top-4 left-2 sm:left-4 px-3 sm:px-4" : "top-4 left-4 px-4"} z-30 inline-flex items-center gap-2 bg-white/90 hover:bg-white backdrop-blur-sm border border-[#E6CCA2] text-[#6E473B] hover:text-[#C05A11] py-2 rounded-full text-sm font-bold shadow-sm transition-all cursor-pointer`}
                        >
                            ← Back
                        </button>
                        <button
                            type="button"
                            onClick={() => setAutoSpin((prev) => !prev)}
                            aria-pressed={autoSpin}
                            className={`absolute ${transformMode ? "bottom-3 left-[88px] sm:bottom-auto sm:left-auto sm:top-4 sm:right-2 lg:max-[1100px]:bottom-3 lg:max-[1100px]:top-auto lg:max-[1100px]:right-auto lg:max-[1100px]:left-4" : "top-4 right-4"} z-30 inline-flex items-center gap-2 bg-white/90 hover:bg-white backdrop-blur-sm border border-[#E6CCA2] text-[#6E473B] px-3 py-2 rounded-full text-xs font-bold shadow-sm transition-all cursor-pointer`}
                        >
                            <span
                                className={`relative inline-block w-8 h-4 shrink-0 rounded-full transition-colors ${autoSpin ? "bg-[#C05A11]" : "bg-[#D6C4AE]"
                                    }`}
                            >
                                <span
                                    className="absolute top-0.5 w-3 h-3 bg-white rounded-full shadow transition-all duration-200"
                                    style={{
                                        left: autoSpin ? "18px" : "2px",
                                    }}
                                />
                            </span>

                            Auto Spin
                        </button>
                        <div className={`w-full h-full relative ${transformMode && selectedTierIndex >= 2 ? "bg-[#FCF8EE] pt-[60px] sm:pt-11" : ""}`}>
                            <CanvasErrorBoundary onError={() => {
                                clearCakeAsset(cakeAsset);
                                clearCakeAsset("stand");
                                setIsCakeReady(true);
                            }}>
                                <Canvas
                                    dpr={[1, 2]}
                                    camera={{ fov: 40, position: [0, 4, 5] }}
                                    shadows={{ type: THREE.PCFShadowMap }}
                                    gl={{
                                        toneMapping: THREE.ACESFilmicToneMapping,
                                        toneMappingExposure: 0.93,
                                        outputColorSpace: THREE.SRGBColorSpace,
                                    }}
                                    onPointerMissed={() => setActiveDecoration(null)}
                                    onCreated={({ gl }) => {
                                        gl.domElement.addEventListener(
                                            "webglcontextlost",
                                            (e) => {
                                                e.preventDefault();
                                                console.warn("WebGL context lost — will attempt to restore.");
                                            },
                                            false
                                        );
                                        gl.domElement.addEventListener(
                                            "webglcontextrestored",
                                            () => {
                                                console.info("WebGL context restored.");
                                            },
                                            false
                                        );
                                    }}
                                >
                                    <color attach="background" args={["#FCF8EE"]} />

                                    <fog attach="fog" args={["#FCF8EE", 16, 28]} />

                                    <RealisticLighting />

                                    <Suspense fallback={<TierLoadingFallback key={cakeAsset} selectedTierIndex={selectedTierIndex} onReady={setIsCakeReady} />}>
                                        <CakeModel
                                            selectedTierIndex={selectedTierIndex}
                                            autoSpin={autoSpin}
                                            cakeGroupRef={cakeGroupRef}
                                            controlsRef={orbitControlsRef}
                                            onReady={setIsCakeReady}
                                        />
                                        <CakePreviewCapture captureRef={capturePreviewRef} />

                                        <ContactShadows
                                            position={[0, -2.3, 0]}
                                            opacity={0.18}
                                            scale={6}
                                            blur={2.5}
                                            color="#5C4033"
                                        />
                                    </Suspense>

                                    <OrbitControls
                                        ref={orbitControlsRef}
                                        makeDefault
                                        enablePan={false}
                                        minDistance={3}
                                        maxDistance={12}
                                        minPolarAngle={Math.PI / 6}
                                        maxPolarAngle={Math.PI / 2}
                                        target={[0, 1.2, 0]}
                                    />
                                </Canvas>
                            </CanvasErrorBoundary>
                        </div>

                        {transformMode ? <TransformToolbar mode={transformMode} onChange={setTransformMode} /> :
                        <div className="cake-view-instruction absolute top-4 left-1/2 -translate-x-1/2 z-30 bg-[#FFFDF9]/90 backdrop-blur border border-[#E6CCA2] px-4 py-1.5 rounded-full text-[11px] font-medium text-[#A05A2C] shadow-sm select-none pointer-events-none tracking-wide uppercase whitespace-nowrap flex items-center gap-1.5">
                            <MousePointer className="w-3.5 h-3.5" /> Drag to rotate · Scroll to zoom
                        </div>}
                        <CakeCompass
                            cakeGroupRef={cakeGroupRef}
                            controlsRef={orbitControlsRef}
                            onReset={handleResetView}
                        />
                    </div>
                </div>

                {/* Configurator Side Column - Scrolls independently within the desktop viewport */}
                <div className="w-full lg:w-auto lg:h-full lg:min-h-0 lg:shrink-0">
                    <Configurator
                        selectedTierIndex={selectedTierIndex}
                        setSelectedTierIndex={setSelectedTierIndex}
                        selectedSize={selectedSize}
                        setSelectedSize={setSelectedSize}
                        capturePreview={() => capturePreviewRef.current?.()}
                    />
                </div>
            </div>
        </div>
    );
}

export default function BuildBentoPage() {
    const location = useLocation();
    const reorderCustomization = location.state?.reorderCustomization;

    return (
        <CustomizationProvider initialState={reorderCustomization}>
            <ToppingDragProvider>
            <BuildBentoContent />
            </ToppingDragProvider>
        </CustomizationProvider>
    );
}
