// src/pages/BuildBentoPage.jsx
import { useRef, Suspense, useState, useEffect, Component } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, ContactShadows } from "@react-three/drei";
import { DndContext, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors } from "@dnd-kit/core";
import { useLocation, useNavigate } from "react-router-dom";
import * as THREE from "three";
import { BALL_IDS, BUTTERFLY_COLORS, CAKE_SIZES, CustomizationProvider, DECORATION_OPTIONS, FLAVOR_OPTIONS, GIFT_BOX_COLORS, giftBoxColor, INSCRIPTION_COLOR_OPTIONS, isRose, ROSE_COLORS, roseColor, TEXT_FONT_OPTIONS, TIER_FLAVOR_LABELS, TOPPER_DECORATION_IDS, TOPPING_OPTIONS, TOPPING_SIZES, useCustomization } from "../contexts/Customization";
import { PiButterfly } from "react-icons/pi";
import { useCart } from "../context/CartContext";
import CakeModel, { TierLoadingFallback } from "../components/cake/CakeModel";
import { clearCakeAsset, preloadCakeAsset } from "../components/cake/cakeAssets";
import { CAKE_TEXTURES, loadCakeMap } from "../components/cake/cakeTextures";
import { TIER_TOP_RADIUS } from "../components/cake/tierConfig";
import CakeCompass from "../components/CakeCompass";
import CakePreviewCapture from "../components/CakePreviewCapture";
import { MAX_CAKE_MESSAGE_LENGTH } from "../utils/cakeMessage";
import { normalizeChocolateRotation } from "../utils/chocolateRotation";
import { createCakeCustomization } from "../utils/cakeCustomization";
import { ToppingDragIndicator, ToppingDragProvider, useToppingDragMarker, useToppingDragStore } from "../components/ToppingDragControls";
import {
    Cake,
    Circle,
    Square,
    Flame,
    Cookie,
    Sparkles,
    Wheat,
    Cherry,
    Hash,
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
    Leaf,
    Flower2,
    Gift,
    Wine,
    Candy,
    Ribbon,
    PartyPopper,
    Crown,
    ChevronDown,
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

const clampToppingToBoard = (x, y, form, markerDiameter, width, height) => {
    // Failsafe para sa tamang numbers
    const safeX = Number.isFinite(Number(x)) ? Number(x) : 50;
    const safeY = Number.isFinite(Number(y)) ? Number(y) : 50;

    let finalX = safeX;
    let finalY = safeY;

    // Kapag nag-load ang component at 0 pa ang width/height
    if (!width || !height) {
        if (form === 1) { // Round Cake
            const dx = safeX - 50;
            const dy = safeY - 50;
            const dist = Math.hypot(dx, dy);
            // Limit distance to 40% from center safely
            if (dist > 40 && dist > 0) {
                finalX = 50 + (dx / dist) * 40;
                finalY = 50 + (dy / dist) * 40;
            }
        } else { // Rectangle Cake
            finalX = Math.max(10, Math.min(90, safeX));
            finalY = Math.max(10, Math.min(90, safeY));
        }
    } else {
        // Normal na clamping logic kapag nakuha na ang exact DOM dimensions
        const marginPx = (markerDiameter / 2) + 8; // Exact safety gap
        const marginPctX = (marginPx / width) * 100;
        const marginPctY = (marginPx / height) * 100;

        if (form === 1) {
            const maxRadiusX = Math.max(5, 50 - marginPctX);
            const maxRadiusY = Math.max(5, 50 - marginPctY);
            const dx = safeX - 50;
            const dy = safeY - 50;

            // Normalized distance computation
            const dist = Math.hypot(dx / maxRadiusX, dy / maxRadiusY);

            // FIX: Dito nangyari ang bug. Tinanggal na natin ang pag-multiply 
            // ulit sa maxRadius kaya hinding hindi na ito tatalon pa-labas.
            if (dist > 1 && dist > 0) {
                finalX = 50 + (dx / dist);
                finalY = 50 + (dy / dist);
            }
        } else {
            const cornerRadius = Math.min(16, width / 2, height / 2);
            const safeCornerRadius = Math.max(0, cornerRadius - marginPx);
            const cornerStart = marginPx + safeCornerRadius;

            let boundedX = Math.max(marginPctX, Math.min(100 - marginPctX, safeX));
            let boundedY = Math.max(marginPctY, Math.min(100 - marginPctY, safeY));

            const pixelX = (boundedX / 100) * width;
            const pixelY = (boundedY / 100) * height;
            const isLeftCorner = pixelX < cornerStart;
            const isRightCorner = pixelX > width - cornerStart;
            const isTopCorner = pixelY < cornerStart;
            const isBottomCorner = pixelY > height - cornerStart;

            if ((isLeftCorner || isRightCorner) && (isTopCorner || isBottomCorner)) {
                const centerX = isLeftCorner ? cornerRadius : width - cornerRadius;
                const centerY = isTopCorner ? cornerRadius : height - cornerRadius;
                const dx = pixelX - centerX;
                const dy = pixelY - centerY;
                const distance = Math.hypot(dx, dy);

                if (distance > safeCornerRadius && safeCornerRadius > 0) {
                    const directionX = distance > 0 ? dx / distance : (isLeftCorner ? -1 : 1) / Math.SQRT2;
                    const directionY = distance > 0 ? dy / distance : (isTopCorner ? -1 : 1) / Math.SQRT2;
                    boundedX = ((centerX + directionX * safeCornerRadius) / width) * 100;
                    boundedY = ((centerY + directionY * safeCornerRadius) / height) * 100;
                }
            }
            finalX = Math.max(marginPctX, Math.min(100 - marginPctX, boundedX));
            finalY = Math.max(marginPctY, Math.min(100 - marginPctY, boundedY));
        }
    }

    // Ultimate Guardrail: I-force ang X at Y na laging may valid number (0 hanggang 100)
    // para imposible nang mawala ang indicator sa screen.
    if (Number.isNaN(finalX)) finalX = 50;
    if (Number.isNaN(finalY)) finalY = 50;

    return [
        Math.max(0, Math.min(100, finalX)),
        Math.max(0, Math.min(100, finalY))
    ];
};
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
    return (
        <>
            <hemisphereLight intensity={0.85} color="#fffaf2" groundColor="#c8956c" />
            <directionalLight
                position={[4, 7, 5]}
                intensity={2.1}
                color="#fff5e8"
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
            <directionalLight position={[-5, 3, 2]} intensity={0.85} color="#e8f0ff" />
        </>
    );
}

// ──────── DraggableTopping ────────
function DraggableTopping({ topping, layout, isEnabled = true, form, boardWidth, boardHeight }) {
    const livePosition = useToppingDragMarker(topping.key);
    const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
        id: topping.key,
    });

    const safeX = Number.isFinite(layout?.x) ? layout.x : 50;
    const safeY = Number.isFinite(layout?.y) ? layout.y : 50;
    const sizeStr = topping.key.startsWith("cherry-") ? "small" : (layout?.size || "medium").toLowerCase();
    const markerDiameter = { small: 22, medium: 28, large: 36 }[sizeStr] ?? 28;

    let displayX = livePosition?.x ?? safeX;
    let displayY = livePosition?.y ?? safeY;

    if (!livePosition && transform && boardWidth > 0 && boardHeight > 0) {
        const tentativeX = safeX + (transform.x / boardWidth) * 100;
        const tentativeY = safeY + (transform.y / boardHeight) * 100;
        [displayX, displayY] = clampToppingToBoard(
            tentativeX,
            tentativeY,
            form,
            markerDiameter,
            boardWidth,
            boardHeight
        );
    }

    const shortLabelText = topping?.shortLabel || topping?.label?.[0] || "";

    return (
        <button
            ref={setNodeRef}
            type="button"
            className={`topping-marker topping-marker--${sizeStr} ${isDragging ? "topping-marker--dragging" : ""} ${isEnabled ? "" : "opacity-50"}`}
            style={{
                left: `${displayX}%`,
                top: `${displayY}%`,
                backgroundColor: topping?.color || "#FFD700",
                transform: "translate(-50%, -50%)",
            }}
            aria-label={`Move ${topping?.label || "topping"}`}
            {...listeners}
            {...attributes}
        >
            {shortLabelText}
        </button>
    );
}

// ────── ToppingPlacementBoard ──────
function ToppingPlacementBoard({ form, selectedTierIndex, activeToppings, toppingLayout, cherryLayouts, candleEnabled, onMove }) {
    const dragStore = useToppingDragStore();
    const dragStartLayout = useRef(null);
    const boardRef = useRef(null);
    const [boardDimensions, setBoardDimensions] = useState({ width: 0, height: 0 });
    const { setNodeRef } = useDroppable({ id: "cake-placement" });
    const sensors = useSensors(
        useSensor(MouseSensor, {
            activationConstraint: { distance: 4 },
        }),
        useSensor(TouchSensor, {
            activationConstraint: { delay: 100, tolerance: 8 },
        }),
    );

    const setBoardNode = (node) => {
        boardRef.current = node;
        setNodeRef(node);
        if (node) {
            const w = node.clientWidth;
            const h = node.clientHeight;
            if (w && h) {
                setBoardDimensions((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
            }
        }
    };

    useEffect(() => {
        const board = boardRef.current;
        if (!board || typeof ResizeObserver === "undefined") return;

        const clampActiveToppings = () => {
            const width = board.clientWidth;
            const height = board.clientHeight;
            if (!width || !height) return;

            setBoardDimensions((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));

            activeToppings.forEach((topping) => {
                // Geometry validation owns the positions of individually placed
                // meshes. Pixel-sized marker margins must not move them again.
                if (dragStore.controller?.entries.has(topping.key)) return;
                const layout = topping.key.startsWith("cherry-")
                    ? cherryLayouts[Number.parseInt(topping.key.slice("cherry-".length), 10)]
                    : toppingLayout[topping.key];
                if (!layout) return;

                const markerDiameter = topping.key.startsWith("cherry-") ? 22 : { small: 22, medium: 28, large: 36 }[layout.size] ?? 28;
                // Treat an already-corrupted (non-finite) stored value as
                // needing correction too, using the board center as the
                // starting point to clamp from.
                const safeCurrentX = Number.isFinite(layout.x) ? layout.x : 50;
                const safeCurrentY = Number.isFinite(layout.y) ? layout.y : 50;
                const [nextX, nextY] = clampToppingToBoard(
                    safeCurrentX,
                    safeCurrentY,
                    form,
                    markerDiameter,
                    width,
                    height
                );

                if (
                    Number.isFinite(nextX) &&
                    Number.isFinite(nextY) &&
                    (!Number.isFinite(layout.x) ||
                        !Number.isFinite(layout.y) ||
                        Math.abs(nextX - layout.x) > 0.01 ||
                        Math.abs(nextY - layout.y) > 0.01)
                ) {
                    onMove(topping.key, nextX, nextY);
                }
            });
        };

        const observer = new ResizeObserver(clampActiveToppings);
        observer.observe(board);
        clampActiveToppings();

        // Belt-and-suspenders: re-run once more after the browser has
        // actually painted, in case clientWidth/clientHeight was still 0 on
        // the very first pass (e.g. right when this accordion section opens
        // or when switching to a smaller tier). ResizeObserver doesn't
        // always fire a second time if the size settles immediately.
        const raf = requestAnimationFrame(clampActiveToppings);

        return () => {
            observer.disconnect();
            cancelAnimationFrame(raf);
        };
    }, [activeToppings, form, toppingLayout, cherryLayouts, onMove, selectedTierIndex, dragStore]);

    const handleDragStart = ({ active }) => {
        const key = active.id;
        dragStartLayout.current = key.startsWith("cherry-")
            ? cherryLayouts[Number.parseInt(key.slice("cherry-".length), 10)]
            : toppingLayout[key];
    };

    const handleDragMove = ({ active, delta }) => {
        const start = dragStartLayout.current;
        const board = boardRef.current;
        if (!start || !board?.clientWidth || !board.clientHeight) return false;
        return dragStore.controller?.moveMarker(active.id,
            start.x + (delta.x / board.clientWidth) * 100,
            start.y + (delta.y / board.clientHeight) * 100);
    };

    const handleDragEnd = ({ active, delta }) => {
        if (handleDragMove({ active, delta })) {
            dragStore.controller.end();
            dragStartLayout.current = null;
            return;
        }
        const key = active?.id;
        if (!key || !boardRef.current) return;

        const currentLayout = key.startsWith("cherry-")
            ? cherryLayouts[Number.parseInt(key.slice("cherry-".length), 10)]
            : toppingLayout[key];

        if (!currentLayout) return;

        const width = boardRef.current.clientWidth;
        const height = boardRef.current.clientHeight;
        const markerDiameter = { small: 22, medium: 28, large: 36 }[currentLayout.size] ?? 28;
        const [nextX, nextY] = clampToppingToBoard(
            currentLayout.x + (delta.x / width) * 100,
            currentLayout.y + (delta.y / height) * 100,
            form,
            markerDiameter,
            width,
            height
        );

        onMove(key, nextX, nextY);
    };

    const tierScale = TIER_TOP_RADIUS[selectedTierIndex] ?? TIER_TOP_RADIUS[0];

    return (
        <DndContext sensors={sensors} onDragStart={handleDragStart} onDragMove={handleDragMove} onDragEnd={handleDragEnd} onDragCancel={() => { dragStore.controller?.cancel(); dragStartLayout.current = null; }}>
            <div className="topping-board">
                <div
                    ref={setBoardNode}
                    className={`topping-board__cake ${form === 1 ? "topping-board--round" : "topping-board--rectangle"}`}
                    style={{ width: `${tierScale * 100}%`, height: `${tierScale * 100}%` }}
                >
                    {activeToppings.map((topping) => (
                        <DraggableTopping
                            key={topping.key}
                            topping={topping}
                            form={form}
                            boardWidth={boardDimensions.width}
                            boardHeight={boardDimensions.height}
                            isEnabled={topping.key !== "candle" || candleEnabled}
                            layout={topping.key.startsWith("cherry-")
                                ? cherryLayouts[Number.parseInt(topping.key.slice("cherry-".length), 10)]
                                : toppingLayout[topping.key]}
                        />
                    ))}
                </div>
            </div>
        </DndContext>
    );
}

function ConfiguratorSection({
    title,
    isOpen,
    onToggle,
    children,
}) {
    return (
        <section className="rounded-xl bg-[#FDF6E2] border border-[#ECD9B4] shadow-sm overflow-hidden">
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
        selectedDecoration, setSelectedDecoration,
        selectedDecorations, setDecorationCount,
        butterflyColors, setButterflyColor,
        decorationTransforms, setDecorationTransform,
        loadingDecorations,
        activeDecoration, setActiveDecoration,
        decorationMetals, setDecorationMetal,
        form, setForm,
        candle, setCandle,
        candleMode, setCandleMode,
        candleMetal, setCandleColor,
        candleNumber, setCandleNumber,
        chocolate, setChocolate,
        chocolateCount, setChocolateCount, chocolateLayouts, setChocolateRotation,
        balls, setBalls, ballIds, setBallCount,
        nuts, setNuts,
        cherry, setCherry,
        cherryCount, setCherryCount, cherryLayouts,
        sprinkles, setSprinkles,
        generateRandomCake,
        calculatePrice,
        pricingLoading,
        pricingError,
        addonPrices,
        toppingLayout,
        setToppingPosition,
        setToppingSize,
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
    const placementLayout = {
        ...toppingLayout,
        ...Object.fromEntries(chocolateLayouts.map((layout, index) => [`chocolate-${index}`, layout])),
    };
    const toppingEnabled = { candle, chocolate, balls, nuts, cherry, sprinkles };
    const activeToppings = TOPPING_OPTIONS
        .filter((topping) => toppingEnabled[topping.key])
        .filter((topping) => topping.key !== "nuts" && topping.key !== "sprinkles")
        .flatMap((topping) => topping.key === "cherry"
            ? cherryLayouts.map((_, index) => ({ ...topping, key: `cherry-${index}`, label: `Cherry ${index + 1}` }))
            : topping.key === "chocolate"
                ? chocolateLayouts.map((_, index) => ({ ...topping, key: `chocolate-${index}`, label: `Chocolate ${index + 1}` }))
                : topping.key === "balls"
                    ? ballIds.map((key, index) => ({ ...topping, key, label: `Balls ${index + 1}`, shortLabel: `B${index + 1}` }))
                    : [topping]);
    const placementToppings = activeToppings.some((topping) => topping.key === "candle")
        ? activeToppings
        : [TOPPING_OPTIONS.find((topping) => topping.key === "candle"), ...activeToppings];
    const activeTierLabels = TIER_FLAVOR_LABELS[selectedTierIndex + 1] || TIER_FLAVOR_LABELS[1];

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
        <aside className="w-full lg:w-[400px] h-auto lg:h-full lg:min-h-0 lg:overflow-y-auto lg:overscroll-y-contain lg:[&>*]:shrink-0 bg-[#FFFDF9]/95 backdrop-blur-xl border border-[#E6CCA2] rounded-2xl p-4 sm:p-6 shadow-xl flex flex-col gap-4 sm:gap-6 custom-scrollbar">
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
                onToggle={() => toggleSection("decorations")}
            >
                {(() => {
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
                    const icons = {
                        ginko_leaf: Leaf, cute_flower: Flower2, giftbox: Gift, mini_liquor: Wine,
                        hershey_kisses: Candy, ribbon: Ribbon, oreo: Cookie, flower1: Flower2,
                        flower2: Flower2, butterfly: PiButterfly, ball1: Circle,
                    };
                    const allDecorations = [...themeDecorations, ...DECORATION_OPTIONS];
                    return (
                        <div className="grid grid-cols-2 gap-2 mb-3">
                            {allDecorations
                                .filter(({ id }) => {
                                    const addon = (addonPrices || []).find((item) => item.key === id);
                                    return !addon || addon.active !== false;
                                })
                                .map(({ id, label, Icon = icons[id] }) => {
                                const isOn = (selectedDecorations || []).includes(id);
                                return (
                                    <button
                                        key={id}
                                        type="button"
                                        className={`flex justify-between items-center px-3.5 py-2.5 text-xs font-medium rounded-xl border transition-all duration-200 cursor-pointer focus:outline-none active:scale-95 ${isOn
                                            ? "bg-[#C05A11]/10 border-[#C05A11] text-[#A84E0E] font-semibold shadow-inner"
                                            : "bg-white border-[#E6CCA2] text-[#6E473B] hover:bg-[#FFFDF9]"
                                            }`}
                                        onClick={() => setSelectedDecoration(id)}
                                        aria-pressed={isOn}
                                    >
                                        <span className="flex items-center gap-1.5"><Icon className="w-3.5 h-3.5" /> {label}</span>
                                        <span className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold tracking-wider ${isOn ? "bg-[#C05A11] text-white" : "bg-[#E6CCA2] text-[#6E473B]"}`}>
                                            {loadingDecorations.some(key => key.split("-")[0] === id)
                                                ? <span className="inline-flex items-center gap-1"><LoaderCircle className="w-3 h-3 animate-spin" /> Loading</span>
                                                : isOn ? "ON" : "OFF"}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    );
                })()}
                {DECORATION_OPTIONS.filter(({ id, max }) => max && selectedDecorations.includes(id)).map(({ id, label, max }) => (
                    <label key={id} className="mb-3 flex items-center justify-between gap-3 text-xs font-semibold text-[#6E473B]">
                        {label} quantity
                        <input
                            type="number" min="1" max={max} step="1"
                            value={selectedDecorations.filter(key => key === id).length}
                            onChange={event => setDecorationCount(id, event.target.value)}
                            className="w-16 rounded-lg border border-[#E6CCA2] bg-[#FFFDF9] px-2 py-1.5 text-center text-sm font-bold focus:border-[#C05A11]"
                        />
                    </label>
                ))}
                {DECORATION_OPTIONS.filter(({ id }) => isRose(id) || id === "butterfly" || id === "ball1").map(({ id: asset, label }) =>
                    selectedDecorations.filter(key => key === asset).map((_, index) => {
                        const id = index ? `${asset}-${index}` : asset;
                        const rose = isRose(asset);
                        const selected = decorationTransforms[id]?.size ?? (rose ? "small" : "medium");
                        const color = rose && roseColor(asset, decorationTransforms[id]?.color);
                        const piece = rose ? `${label} · Piece ${index + 1}` : `${label} ${index + 1}`;
                        const title = `${piece} size`;
                        return (
                            <div key={id} role="group" aria-label={title} className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#6E473B]">
                                <span>{rose ? piece : title}{activeDecoration === id && " · Selected"}</span>
                                <div className="flex shrink-0 gap-1 rounded-lg border border-[#ECD9B4] bg-[#FDF6E2] p-1">
                                    {["small", "medium"].map(size => (
                                        <button key={size} type="button" aria-pressed={selected === size}
                                            className="cursor-pointer rounded-md px-2.5 py-2 capitalize hover:bg-white aria-pressed:bg-[#C05A11] aria-pressed:text-white focus-visible:outline-2 focus-visible:outline-[#6E473B]"
                                            onClick={() => {
                                                setActiveDecoration(id);
                                                setDecorationTransform(id, { size });
                                            }}>
                                            {size}
                                        </button>
                                    ))}
                                </div>
                                {rose && (
                                    <fieldset className="grid w-full grid-cols-4 gap-2">
                                        <legend className="sr-only">{piece} color</legend>
                                        {Object.entries(ROSE_COLORS).map(([name, value]) => (
                                            <label key={name} className={`flex cursor-pointer flex-col items-center gap-1 rounded-lg border py-1.5 focus-within:ring-2 focus-within:ring-[#C05A11] ${color === value
                                                ? "border-[#C05A11] bg-[#FFF5E6]" : "border-transparent hover:bg-[#FFF5E6]"}`}>
                                                <input type="radio" name={`rose_color-${id}`} value={value} className="sr-only"
                                                    checked={color === value} onClick={() => setActiveDecoration(id)}
                                                    onChange={() => setDecorationTransform(id, { color: value })} />
                                                <span aria-hidden="true" className="grid size-6 place-items-center rounded-full border border-black/15" style={{ backgroundColor: value }}>
                                                    {color === value && <Check size={15} strokeWidth={3} color={name === "Red" ? "white" : "#111111"} />}
                                                </span>
                                                {name}
                                            </label>
                                        ))}
                                    </fieldset>
                                )}
                            </div>
                        );
                    })
                )}
                {selectedDecorations.filter(id => id === "giftbox").map((asset, index) => {
                    const id = index ? `${asset}-${index}` : asset;
                    const selected = giftBoxColor(decorationTransforms[id]?.color);
                    return (
                        <fieldset key={id} className="mb-3 text-xs font-semibold text-[#6E473B]">
                            <legend className="mb-1.5">Gift Box {index + 1} color{activeDecoration === id && " · Selected"}</legend>
                            <div className="grid grid-cols-5 gap-1">
                                {Object.entries(GIFT_BOX_COLORS).map(([name, color]) => (
                                    <label key={name} className={`flex cursor-pointer flex-col items-center gap-1 rounded-lg border py-1.5 text-[11px] focus-within:ring-2 focus-within:ring-[#C05A11] ${selected === color
                                        ? "border-[#C05A11] bg-[#FFF5E6]" : "border-transparent hover:bg-[#FFF5E6]"}`}>
                                        <input type="radio" name={`giftbox_color-${index}`} value={color} className="sr-only"
                                            checked={selected === color} onClick={() => setActiveDecoration(id)}
                                            onChange={() => setDecorationTransform(id, { color })} />
                                        <span aria-hidden="true" className="grid size-6 place-items-center rounded-full border border-black/15" style={{ backgroundColor: color }}>
                                            {selected === color && <Check size={15} strokeWidth={3} color={name === "Red" || name === "Black" ? "white" : "#111111"} />}
                                        </span>
                                        {name}
                                    </label>
                                ))}
                            </div>
                        </fieldset>
                    );
                })}
                {selectedDecorations.filter(id => id === "butterfly").map((asset, index) => {
                    const id = index ? `${asset}-${index}` : asset;
                    const butterflyColor = butterflyColors[id] || "red";
                    return (
                        <fieldset key={id} className="mb-3 text-xs font-semibold text-[#6E473B]">
                            <legend className="mb-2">Butterfly {index + 1} color{activeDecoration === id && " · Selected"}</legend>
                            <div className="flex flex-wrap gap-2">
                                {Object.entries(BUTTERFLY_COLORS).map(([name, color]) => (
                                    <label key={name} className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-2 capitalize focus-within:ring-2 focus-within:ring-[#C05A11] ${butterflyColor === name
                                        ? "border-[#C05A11] bg-[#C05A11]/10 text-[#A84E0E]" : "border-[#E6CCA2] bg-white"}`}>
                                        <input type="radio" name={`butterfly_color-${index}`} value={name} className="sr-only"
                                            checked={butterflyColor === name} onChange={() => setButterflyColor(id, name)} />
                                        <span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ backgroundColor: color }} />
                                        {name}
                                    </label>
                                ))}
                            </div>
                        </fieldset>
                    );
                })}
                {TOPPER_DECORATION_IDS.has(activeDecoration) && (
                    <div className="mt-2 flex items-center justify-between gap-3 border-t border-[#E6CCA2]/70 pt-2">
                        <span className="text-[11px] font-semibold text-[#6E473B]">Topper color</span>
                        <div className="flex rounded-lg border border-[#E6CCA2] overflow-hidden bg-[#FDF6E2]">
                            {["gold", "silver"].map((metal) => (
                                <button
                                    key={metal}
                                    type="button"
                                    className={`px-3 py-1.5 text-[10px] font-bold uppercase ${metal === (decorationMetals?.[activeDecoration] || "gold")
                                        ? "bg-[#C05A11] text-white"
                                        : "text-[#6E473B] hover:text-[#A84E0E]"}`}
                                    onClick={() => setDecorationMetal(activeDecoration, metal)}
                                    aria-pressed={metal === (decorationMetals?.[activeDecoration] || "gold")}
                                >
                                    {metal}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                    {[
                        { label: "Candle", Icon: Flame, value: candle, set: setCandle },
                        { label: "Chocolate", Icon: Cookie, value: chocolate, set: setChocolate },
                        { label: "Balls", Icon: Sparkles, value: balls, set: setBalls },
                        { label: "Nuts", Icon: Wheat, value: nuts, set: setNuts },
                        { label: "Cherry", Icon: Cherry, value: cherry, set: setCherry },
                        { label: "Sprinkles", Icon: Sparkles, value: sprinkles, set: setSprinkles },
                    ].map(({ label, Icon, value, set }) => (
                        <button
                            key={label}
                            type="button"
                            className={`flex justify-between items-center px-3.5 py-2.5 text-xs font-medium rounded-xl border transition-all duration-200 cursor-pointer focus:outline-none active:scale-95 ${value
                                ? "bg-[#C05A11]/10 border-[#C05A11] text-[#A84E0E] font-semibold shadow-inner"
                                : "bg-white border-[#E6CCA2] text-[#6E473B] hover:bg-[#FFFDF9]"
                                }`}
                            aria-pressed={value}
                            onClick={() => {
                                const key = label.toLowerCase();
                                const id = key === "cherry" || key === "chocolate" ? `${key}-0` : key;
                                set(!value);
                                if (!value) setActiveDecoration(id);
                                else if (activeDecoration?.split("-")[0] === key) setActiveDecoration(null);
                            }}
                        >
                            <span className="flex items-center gap-1.5"><Icon className="w-3.5 h-3.5" /> {label}</span>
                            <span className={`px-2 py-0.5 rounded text-[10px] uppercase font-bold tracking-wider ${value ? "bg-[#C05A11] text-white" : "bg-[#E6CCA2] text-[#6E473B]"}`}>
                                {loadingDecorations.some((id) => id.split("-")[0] === label.toLowerCase())
                                    ? <LoaderCircle className="w-3 h-3 animate-spin" aria-label="Loading" />
                                    : value ? "ON" : "OFF"}
                            </span>
                        </button>
                    ))}
                </div>

                {balls && (
                    <label className="mt-3 flex items-center justify-between gap-3 text-xs font-semibold text-[#6E473B]">
                        Decorative balls quantity
                        <select value={ballIds.length} onChange={event => setBallCount(event.target.value)}
                            className="h-11 w-16 rounded-lg border border-[#E6CCA2] bg-[#FFFDF9] px-2 text-center text-sm font-bold focus:border-[#C05A11]">
                            {BALL_IDS.map((id, index) => <option key={id} value={index + 1}>{index + 1}</option>)}
                        </select>
                    </label>
                )}

                {/* ── Candle Style & Number (1-100) ── */}
                {candle && (
                    <div className="mt-3 p-3 bg-white rounded-xl border border-[#E6CCA2] shadow-sm">
                        <div className="flex items-center justify-between gap-3 mb-3">
                            <span className="text-xs font-semibold text-[#6E473B] flex items-center gap-1.5">
                                <Flame className="w-3.5 h-3.5 text-amber-500" /> Candle Style
                            </span>
                            <div className="flex rounded-lg border border-[#E6CCA2] overflow-hidden bg-[#FDF6E2]">
                                <button
                                    type="button"
                                    className={`px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer ${candleMode === "gold"
                                        ? "bg-[#C05A11] text-white"
                                        : "text-[#6E473B] hover:text-[#A84E0E]"
                                        }`}
                                    onClick={() => setCandleMode("gold")}
                                >
                                    Single
                                </button>
                                <button
                                    type="button"
                                    className={`px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer border-l border-[#E6CCA2] ${candleMode === "number"
                                        ? "bg-[#C05A11] text-white"
                                        : "text-[#6E473B] hover:text-[#A84E0E]"
                                        }`}
                                    onClick={() => setCandleMode("number")}
                                >
                                    Number
                                </button>
                            </div>
                        </div>

                        <div className="flex items-center justify-between gap-3 mb-3">
                            <span className="text-xs font-semibold text-[#6E473B]">Candle Color</span>
                            <div className="flex rounded-lg border border-[#E6CCA2] overflow-hidden bg-[#FDF6E2]">
                                {["gold", "silver"].map((color) => (
                                    <button
                                        key={color}
                                        type="button"
                                        className={`px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer ${candleMetal === color
                                            ? "bg-[#C05A11] text-white"
                                            : "text-[#6E473B] hover:text-[#A84E0E]"
                                            } ${color === "silver" ? "border-l border-[#E6CCA2]" : ""}`}
                                        onClick={() => setCandleColor(color)}
                                        aria-pressed={candleMetal === color}
                                    >
                                        {color === "gold" ? "Gold" : "Silver"}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {candleMode === "number" && (
                            <>
                                <label className="flex items-center justify-between gap-3">
                                    <span className="text-xs font-semibold text-[#6E473B] flex items-center gap-1.5">
                                        <Hash className="w-3.5 h-3.5 text-amber-600" /> Candle Number
                                    </span>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            className="w-7 h-7 flex items-center justify-center rounded-lg bg-[#FDF6E2] border border-[#ECD9B4] text-[#6E473B] font-bold text-sm hover:bg-[#C05A11] hover:text-white hover:border-[#C05A11] transition-all cursor-pointer active:scale-90"
                                            onClick={() => setCandleNumber(Math.max(1, candleNumber - 1))}
                                            disabled={candleNumber <= 1}
                                        >
                                            −
                                        </button>
                                        <input
                                            type="number"
                                            min="1"
                                            max="100"
                                            value={candleNumber}
                                            onChange={(e) => {
                                                const val = parseInt(e.target.value, 10);
                                                if (!isNaN(val)) setCandleNumber(Math.max(1, Math.min(100, val)));
                                            }}
                                            className="w-14 text-center px-2 py-1.5 text-sm font-bold rounded-lg bg-[#FFFDF9] border border-[#E6CCA2] text-[#6E473B] focus:outline-none focus:border-[#C05A11] focus:ring-1 focus:ring-[#C05A11]/30 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                        />
                                        <button
                                            type="button"
                                            className="w-7 h-7 flex items-center justify-center rounded-lg bg-[#FDF6E2] border border-[#ECD9B4] text-[#6E473B] font-bold text-sm hover:bg-[#C05A11] hover:text-white hover:border-[#C05A11] transition-all cursor-pointer active:scale-90"
                                            onClick={() => setCandleNumber(Math.min(100, candleNumber + 1))}
                                            disabled={candleNumber >= 100}
                                        >
                                            +
                                        </button>
                                    </div>
                                </label>
                                <div className="mt-2">
                                    <input
                                        type="range"
                                        min="1"
                                        max="100"
                                        value={candleNumber}
                                        onChange={(e) => setCandleNumber(parseInt(e.target.value, 10))}
                                        className="w-full h-1.5 rounded-full appearance-none cursor-pointer accent-[#C05A11] bg-[#E6CCA2]"
                                    />
                                    <div className="flex justify-between text-[9px] text-[#A07060] mt-0.5 font-medium">
                                        <span>1</span>
                                        <span>25</span>
                                        <span>50</span>
                                        <span>75</span>
                                        <span>100</span>
                                    </div>
                                </div>
                            </>
                        )}
                    </div>
                )}
            </ConfiguratorSection>

            {/* ── Topping Placement ── */}
            <ConfiguratorSection
                title="10. Toppings Placement"
                isOpen={openSection === "placement"}
                onToggle={() => toggleSection("placement")}
            >
                <p className="mb-3 text-xs leading-relaxed text-[#6E473B]">
                    Cherries, balls, and number candles can be placed on lower ledges. Chocolates and single candles stay on the top tier.
                </p>
                {placementToppings.length > 0 ? (
                    <div className="flex flex-col gap-5">
                        <div className="flex justify-center p-2 bg-[#FFFDF9] rounded-2xl border border-[#E6CCA2]">
                            <ToppingPlacementBoard
                                form={form}
                                selectedTierIndex={selectedTierIndex}
                                activeToppings={placementToppings}
                                toppingLayout={placementLayout}
                                cherryLayouts={cherryLayouts}
                                candleEnabled={candle}
                                onMove={setToppingPosition}
                            />
                        </div>

                        <div className="flex flex-col gap-2.5">
                            {activeToppings.map((topping) => (
                                !topping.key.startsWith("cherry-") &&
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 bg-white rounded-xl border border-[#E6CCA2] shadow-sm" key={topping.key}>
                                    <span className="flex items-center gap-2 text-xs font-semibold text-[#6E473B]">
                                        <span
                                            className="w-2.5 h-2.5 rounded-full inline-block shadow-sm"
                                            style={{ backgroundColor: topping.color }}
                                        />
                                        {topping.label}
                                    </span>
                                    {topping.key !== "sprinkles" && !topping.key.startsWith("cherry-") && (
                                        <div className="flex gap-1 bg-[#FDF6E2] p-1 rounded-lg border border-[#ECD9B4]" aria-label={`${topping.label} size`}>
                                            {Object.keys(TOPPING_SIZES).map((size) => (
                                                <button
                                                    key={size}
                                                    type="button"
                                                    className={`px-3 py-1 text-[10px] font-bold tracking-wider uppercase rounded-md transition-all cursor-pointer ${(placementLayout[topping.key] || { size: "M" }).size === size
                                                        ? "bg-[#C05A11] text-white shadow-sm"
                                                        : "text-[#A07060] hover:text-[#6E473B]"
                                                        }`}
                                                    onClick={() => setToppingSize(topping.key, size)}
                                                >
                                                    {size}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            ))}

                            {chocolate && chocolateLayouts.map((layout, index) => (
                                <fieldset key={`chocolate-rotation-${index}`} aria-label={`Chocolate ${index + 1} rotation`} className="flex flex-col gap-3 p-3 bg-white rounded-xl border border-[#E6CCA2] shadow-sm">
                                    <span className="text-xs font-semibold text-[#6E473B]">Chocolate {index + 1} rotation</span>
                                    {["x", "y"].map((axis) => (
                                        <label key={axis} className="flex flex-col gap-2">
                                            <span className="flex items-center justify-between text-xs font-semibold text-[#6E473B]">
                                                {axis.toUpperCase()} axis
                                                <output>{normalizeChocolateRotation(layout.rotation)[axis]}°</output>
                                            </span>
                                            <input
                                                type="range"
                                                aria-label={`Chocolate ${index + 1} ${axis.toUpperCase()} rotation`}
                                                min="0"
                                                max="360"
                                                step="5"
                                                value={normalizeChocolateRotation(layout.rotation)[axis]}
                                                onChange={(event) => setChocolateRotation(index, axis, event.target.value)}
                                                className="w-full h-1.5 rounded-full appearance-none cursor-pointer accent-[#C05A11] bg-[#E6CCA2]"
                                            />
                                        </label>
                                    ))}
                                </fieldset>
                            ))}

                            {chocolate && (
                                <div className="flex items-center justify-between p-3 bg-white rounded-xl border border-[#E6CCA2] shadow-sm">
                                    <label htmlFor="chocolate-count" className="text-xs font-semibold text-[#6E473B]">Number of chocolates</label>
                                    <input
                                        id="chocolate-count"
                                        type="number"
                                        min="1"
                                        max="3"
                                        step="1"
                                        value={chocolateCount}
                                        onChange={(event) => setChocolateCount(event.target.value)}
                                        className="w-16 text-center px-2 py-1.5 text-sm font-bold rounded-lg bg-[#FFFDF9] border border-[#E6CCA2] text-[#6E473B] focus:outline-none focus:border-[#C05A11]"
                                    />
                                </div>
                            )}

                            {cherry && (
                                <div className="flex items-center justify-between p-3 bg-white rounded-xl border border-[#E6CCA2] shadow-sm">
                                    <span className="text-xs font-semibold text-[#6E473B]">Number of cherries</span>
                                    <input
                                        type="number"
                                        min="1"
                                        max="12"
                                        value={cherryCount}
                                        onChange={(event) => setCherryCount(event.target.value)}
                                        className="w-16 text-center px-2 py-1.5 text-sm font-bold rounded-lg bg-[#FFFDF9] border border-[#E6CCA2] text-[#6E473B] focus:outline-none focus:border-[#C05A11]"
                                    />
                                </div>
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="text-center py-6 text-xs text-[#A07060] italic bg-[#FFFDF9] rounded-xl border border-dashed border-[#E6CCA2]">
                        Select a decoration first.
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

            {/* ── Price ── */}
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

            {orderStatus === "success" && (
                <div className="fixed bottom-6 right-6 z-50 bg-[#2E7D32] text-white font-semibold text-sm px-5 py-3.5 rounded-xl shadow-xl flex items-center gap-2 animate-bounce">
                    <CheckCircle2 className="w-5 h-5 text-white" /> Added to cart! Redirecting...
                </div>
            )}
            {orderStatus === "error" && (
                <div className="fixed bottom-6 right-6 z-50 bg-[#C62828] text-white font-semibold text-sm px-5 py-3.5 rounded-xl shadow-xl flex items-center gap-2">
                    <XCircle className="w-5 h-5 text-white" /> {errorMessage}
                </div>
            )}
        </aside>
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
        form,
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
    const cakeAsset = form === 3 ? "heart" : `tier${selectedTierIndex + 1}`;
    // Start just the selected base while the canvas and lazy scene initialize.
    useEffect(() => { preloadCakeAsset(cakeAsset); }, [cakeAsset]);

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
        <div className="cake-builder-page min-h-screen lg:h-dvh lg:min-h-0 lg:overflow-hidden w-full max-w-full overflow-x-clip lg:overflow-x-hidden bg-[#FCF8EE] pt-2 flex flex-col antialiased font-sans">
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
                                setIsCakeReady(true);
                            }}>
                                <Canvas
                                    dpr={[1, 2]}
                                    camera={{ fov: 40, position: [0, 4, 5] }}
                                    shadows={{ type: THREE.PCFShadowMap }}
                                    gl={{
                                        toneMapping: THREE.ACESFilmicToneMapping,
                                        toneMappingExposure: 0.98,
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
