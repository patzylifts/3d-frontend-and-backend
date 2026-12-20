// src/contexts/Customization.jsx
import { createContext, useContext, useEffect, useState } from "react";
import { DEFAULT_CAKE_MESSAGE_LAYOUT, normalizeCakeMessage, normalizeCakeMessageLayout } from "../utils/cakeMessage";
import { DEFAULT_CHOCOLATE_LAYOUT, hydrateChocolateLayouts, resizeChocolateLayouts } from "../utils/chocolateQuantity";
import { updateChocolateRotation } from "../utils/chocolateRotation";
import { CAKE_TEXTURES } from "../components/cake/cakeTextures";

const cakeColors = [
    { color: "#683434", name: "brown" },
    { color: "#70fd9d", name: "mint" },
    { color: "#52e7d4", name: "blue" },
    { color: "#ffa500", name: "orange" },
    { color: "#851722", name: "red" },
    { color: "#222222", name: "black" },
    { color: "#ececec", name: "white" },
    { color: "#dda0dd", name: "lavender" },
    { color: "#896599", name: "mauve" },
    { color: "#74A12E", name: "lime green" },
    { color: "#ffe4b5", name: "peach" },
    { color: "#ff69b4", name: "hot pink" },
    { color: "#f3e5ab", name: "vanilla" },
];

const icingColors = [
    { color: "#3B1F18", name: "chocolate" },
    { color: "#F6ECC9", name: "vanilla cream" },
    { color: "#F7A8C8", name: "pink" },
    { color: "#B980F0", name: "ube" },
    { color: "#AEE8D5", name: "mint" },
    { color: "#F3C96B", name: "caramel" },
    { color: "#851722", name: "red" },
];

export const FLAVOR_OPTIONS = [
  { id: "chocolateMoistMousseStrawberry", label: "Chocolate Moist with Mousse Filling and Strawberry" },
  { id: "vanillaCustard", label: "Vanilla with Custard Filling" },
  { id: "vanillaStrawberry", label: "Vanilla with Strawberry Filling" },
  { id: "mochaMousse", label: "Mocha with Mousse Filling" },
  { id: "ubeCustard", label: "Ube with Custard Filling" },
];
export const DEFAULT_FLAVOR = FLAVOR_OPTIONS[0].id;
const flavors = FLAVOR_OPTIONS.map(option => option.id);

// The pricing endpoint accepts the original three base flavor keys.
const baseFlavor = {
    chocolateMoistMousseStrawberry: "Choco Moist",
    vanillaCustard: "Vanilla Chiffon",
    vanillaStrawberry: "Vanilla Chiffon",
    mochaMousse: "Choco Moist",
    ubeCustard: "Ube Chiffon",
};

export const defaultCakeColor = {
    "Choco Moist": "#683434",
    "Vanilla Chiffon": "#f3e5ab",
    "Ube Chiffon": "#a56bff",
};

export const TEXT_FONT_OPTIONS = [
    { value: "classic", label: "Cursive", path: "https://pub-b6dbdfd663ae44429f46f08964320068.r2.dev/fonts/customization/cursive.ttf" },
    { value: "elegant", label: "Elegant", path: "https://pub-b6dbdfd663ae44429f46f08964320068.r2.dev/fonts/customization/elegant.otf" },
    { value: "playful", label: "Playful", path: "https://pub-b6dbdfd663ae44429f46f08964320068.r2.dev/fonts/customization/playful.ttf" },
];

export const INSCRIPTION_COLOR_OPTIONS = [
    { value: "#EF4444", label: "Red" },
    { value: "#FACC15", label: "Yellow" },
    { value: "#22C55E", label: "Green" },
    { value: "#3B82F6", label: "Blue" },
    { value: "#FFFFFF", label: "White" },
    { value: "#000000", label: "Black" },
    { value: "#D4AF37", label: "Gold" },
    { value: "#848482", label: "Silver" },
    { value: "#ff1493", label: "Pink" },
];

export const TOPPING_OPTIONS = [
    { key: "candle", label: "Single Candle", color: "#FFD700" },
    { key: "numberCandle", label: "Number Candle", color: "#FFD700" },
    { key: "chocolate", label: "Chocolate", color: "#8B4513" },
    { key: "balls", label: "Balls", color: "#D4AF37" },
    { key: "nuts", label: "Nuts", color: "#A0522D" },
    { key: "cherry", label: "Cherry", color: "#DC143C" },
    { key: "sprinkles", label: "Sprinkles", color: "#F4D35E" },
];

export const TOPPING_SIZES = {
    small: 0.8,
    medium: 1.0,
    large: 1.2,
};

const OCCASION_TOPPER_IDS = new Set([
    "birthday_topper1",
    "birthday_topper2",
    "wedding_topper",
    "happy_anniv_topper",
    "love_topper",
    "congrats_topper",
    "congrats_topper_rect",
]);
const THEME_SPECIFIC_DECORATION_IDS = new Set([...OCCASION_TOPPER_IDS, "figurine"]);
export const TOPPER_DECORATION_IDS = new Set([
    "birthday_topper1",
    "birthday_topper2",
    "happy_anniv_topper",
    "wedding_topper",
    "congrats_topper",
    "love_topper",
    "figurine",
]);
const OCCASION_TOPPERS_BY_THEME = {
    birthday: new Set(["birthday_topper1", "birthday_topper2"]),
    wedding: new Set(["wedding_topper", "happy_anniv_topper", "love_topper"]),
    others: new Set(["congrats_topper", "congrats_topper_rect"]),
};

const getInitialSelectedDecorations = (initialState) => {
    const saved = initialState?.topping_layout?._decorations?.selected;
    const requested = Array.isArray(saved)
        ? saved.filter(Boolean)
        : typeof initialState?.decoration === "string" ? [initialState.decoration] : [];
    const theme = ["birthday", "wedding", "others"].includes(initialState?.cake_theme)
        ? initialState.cake_theme
        : "birthday";
    let hasOccasionTopper = false;
    const counts = new Map();
    return requested.filter((id) => {
        const count = (counts.get(id) || 0) + 1;
        counts.set(id, count);
        if (count > (DECORATION_OPTIONS.find(option => option.id === id)?.max ?? 1)) return false;
        if (id === "figurine") return theme === "wedding";
        if (!OCCASION_TOPPER_IDS.has(id)) return true;
        if (!OCCASION_TOPPERS_BY_THEME[theme]?.has(id)) return false;
        if (hasOccasionTopper) return false;
        hasOccasionTopper = true;
        return true;
    });
};

export const DECORATION_OPTIONS = [
    { id: "ginko_leaf", label: "Ginkgo Leaf", themeGroup: "All Themes" },
    { id: "cute_flower", label: "White Flower", themeGroup: "All Themes" },
    { id: "giftbox", label: "Gift Box", themeGroup: "All Themes", max: 5 },
    { id: "heart_topper", label: "Heart Topper", themeGroup: "All Themes", max: 5 },
    { id: "star_topper", label: "Star Topper", themeGroup: "All Themes", max: 5 },
    { id: "strawberry_cream", label: "Strawberry and Cream", themeGroup: "All Themes" },
    { id: "mini_liquor", label: "Small Bottle", themeGroup: "All Themes", max: 5 },
    { id: "hershey_kisses", label: "Chocolate Kiss", themeGroup: "All Themes", max: 12 },
    { id: "ribbon", label: "Bow Ribbon", themeGroup: "All Themes" },
    { id: "oreo", label: "Oreo Cookie", themeGroup: "All Themes", max: 5 },
    { id: "flower1", label: "Rose 1", themeGroup: "All Themes", max: 5 },
    { id: "flower2", label: "Rose 2", themeGroup: "All Themes", max: 5 },
    { id: "floral", label: "Floral", themeGroup: "All Themes" },
    { id: "butterfly", label: "Butterfly", themeGroup: "All Themes", max: 5 },
    { id: "ball1", label: "Gold Ball", themeGroup: "All Themes", max: 5 },
];

export const BUTTERFLY_COLORS = { red: "#D91F36", purple: "#8B3BC6", pink: "#F361A6" };
export const GIFT_BOX_COLORS = { Red: "#E63946", Yellow: "#F4D35E", Blue: "#3A86FF", White: "#FFFFFF", Black: "#111111" };
export const giftBoxColor = color => Object.values(GIFT_BOX_COLORS).includes(color) ? color : GIFT_BOX_COLORS.Red;
export const isShapeTopper = id => id === "heart_topper" || id === "star_topper";
export const ROSE_COLORS = { Red: "#C81D25", White: "#F8F6F0", Yellow: "#F4C430", Pink: "#F283A6" };
export const isRose = id => id === "flower1" || id === "flower2";
export const roseColor = (id, color) => Object.values(ROSE_COLORS).includes(color)
    ? color : id === "flower1" ? ROSE_COLORS.Pink : ROSE_COLORS.Red;

export function roseLabels(layout) {
    const selected = layout?._decorations?.selected;
    if (!Array.isArray(selected)) return [];
    return DECORATION_OPTIONS.filter(({ id }) => isRose(id) && selected.includes(id)).map(({ id, label }) => {
        const count = selected.filter(key => key === id).length;
        return count > 1 ? `${label} × ${count}` : label;
    });
}

// Keep the original key for the first piece so older cakes still load.
export const BALL_IDS = ["balls", "balls-1", "balls-2", "balls-3", "balls-4"];

const DEFAULT_TOPPING_LAYOUT = {
    inscription: DEFAULT_CAKE_MESSAGE_LAYOUT,
    candle: { x: 50, y: 50, size: "small", mode: "gold", color: "gold" },
    numberCandle: { x: 50, y: 50, size: "small", color: "gold" },
    chocolate: DEFAULT_CHOCOLATE_LAYOUT,
    balls: { x: 50, y: 50, size: "small" },
    nuts: { x: 50, y: 50, size: "medium" },
    cherry: { x: 60, y: 40 },
    sprinkles: { x: 50, y: 50, size: "medium" },
};

export const CAKE_SIZES = [
    {
        tier: "1 Tier Cake",
        tierKey: "tier1",
        sizes: ["Bento Cake", "Tall Bento Cake", "Standard", "Tall Cake"],
    },
    {
        tier: "Mini 2 Tier",
        tierKey: "tier2",
        sizes: ["6x4 & 4x4", "6x6 Cake", "6x8 Cake", "8x5 Cake"],
    },
    {
        tier: "3 Tier Cake",
        tierKey: "tier3",
        sizes: ["4x5, 6x6 & 8x5"],
    },
    {
        tier: "4 Tier Cake",
        tierKey: "tier4",
        sizes: ["4x4 & 6x6, 8x5 & 10x4"],
    },
];

export const TIER_FLAVOR_LABELS = {
    1: ["Cake"],
    2: ["Bottom Tier", "Top Tier"],
    3: ["Bottom Tier", "Middle Tier", "Top Tier"],
    4: ["Bottom Tier", "Second Tier", "Third Tier", "Top Tier"],
};

const hydrateTierFlavors = (initialState, count) => TIER_FLAVOR_LABELS[count].map((label, index) => {
    const saved = initialState?.tier_flavors?.[label] ?? (index === 0 ? initialState?.flavor : null);
    return FLAVOR_OPTIONS.find(option => option.label === saved || option.id === saved)?.id
        ?? flavors.find(id => baseFlavor[id] === saved) ?? DEFAULT_FLAVOR;
});

const fixedCherryLayout = (layout = {}) => {
    const fixed = { ...DEFAULT_TOPPING_LAYOUT.cherry, ...layout };
    delete fixed.size;
    return fixed;
};

const hydrateToppingLayout = (initialState) => {
    const savedLayout = initialState?.topping_layout || {};

    const layout = Object.fromEntries(
        Object.entries(DEFAULT_TOPPING_LAYOUT).map(([key, defaultLayout]) => [
            key,
            key === "inscription" ? normalizeCakeMessageLayout(savedLayout[key]) : key === "cherry"
                ? fixedCherryLayout(Array.isArray(savedLayout.cherry) ? savedLayout.cherry[0] : savedLayout.cherry) : {
                ...defaultLayout,
                ...(key === "chocolate" && Array.isArray(savedLayout[key]) ? savedLayout[key][0] : (savedLayout[key] || {})),
            },
        ])
    );
    if (!savedLayout.numberCandle && savedLayout.candle?.mode === "number") {
        layout.numberCandle = { ...layout.candle };
    }
    for (const id of BALL_IDS.slice(1)) {
        if (!savedLayout[id]) break;
        layout[id] = { ...DEFAULT_TOPPING_LAYOUT.balls, ...savedLayout[id] };
    }
    return layout;
};

const hydrateCherryLayouts = (initialState) => {
    const savedCherryLayout = initialState?.topping_layout?.cherry;
    const layouts = Array.isArray(savedCherryLayout)
        ? savedCherryLayout
        : savedCherryLayout
            ? [savedCherryLayout]
            : [DEFAULT_TOPPING_LAYOUT.cherry];

    return layouts.map(fixedCherryLayout);
};

const normalizeCandleNumber = (value) => {
    const parsed = Number.parseInt(value, 10);
    if (Number.isNaN(parsed)) return 1;
    return Math.max(1, Math.min(100, parsed));
};

const normalizeCandleMode = (value) => value === "number" ? "number" : "gold";
// Keep older saved candle colors intact. White uses the silver finish in the customizer.
const normalizeCandleColor = (value) => value === "silver" || value === "white" ? value : "gold";

const DEFAULT_CAKE_PRICES = {
    tier1: { "Choco Moist": 1000, "Vanilla Chiffon": 900, "Ube Chiffon": 900 },
    tier2: { "Choco Moist": 1800, "Vanilla Chiffon": 1600, "Ube Chiffon": 1600 },
    tier3: { "Choco Moist": 2800, "Vanilla Chiffon": 2500, "Ube Chiffon": 2500 },
    tier4: { "Choco Moist": 3800, "Vanilla Chiffon": 3400, "Ube Chiffon": 3400 },
};

const DEFAULT_ADDON_PRICES = {
    candle_single: 50,
    candle_number: 100,
    chocolate_small: 100,
    chocolate_medium: 150,
    chocolate_large: 200,
    balls_small: 75,
    balls_medium: 100,
    balls_large: 125,
    cherry_small: 30,
    cherry_medium: 50,
    cherry_large: 70,
    nuts: 75,
    sprinkles: 50,
    candle: 100,
    chocolate: 150,
    balls: 100,
    cherry: 50,
};

const CustomizationContext = createContext({});

export const CustomizationProvider = (props) => {
    const BASEURL = import.meta.env.VITE_DJANGO_BASE_URL;

    const initialState = props.initialState;
    const [form, setForm] = useState(
        () => initialState?.shape === "heart" ? 3 : initialState?.shape === "rectangle" ? 2 : 1
    );
    const [selectedTierIndex, setSelectedTierIndex] = useState(
        () => {
            if (initialState?.shape === "heart") return 0;
            if (!initialState?.tier) return 0;
            const idx = CAKE_SIZES.findIndex(t => t.tier === initialState.tier);
            return idx === -1 ? 0 : idx;
        }
    );
    const [selectedSize, setSelectedSize] = useState(
        () => initialState?.size || CAKE_SIZES[0].sizes[0]
    );
    const savedCandles = initialState?.topping_layout;
    const legacyNumber = savedCandles?.candle?.mode === "number";
    const [singleCandle, setSingleCandle] = useState(savedCandles?.candle?.enabled ?? (!!initialState?.has_candle && !legacyNumber));
    const [numberCandle, setNumberCandle] = useState(savedCandles?.numberCandle?.enabled ?? (!!initialState?.has_candle && legacyNumber));
    // Keep the existing single-mode interface for older saved designs and consumers.
    const candle = singleCandle || numberCandle;
    const [candleNumber, setCandleNumberState] = useState(
        () => normalizeCandleNumber(initialState?.candle_number)
    );
    const [preferredCandle, setCandleModeState] = useState(
        () => normalizeCandleMode(initialState?.topping_layout?.candle?.mode)
    );
    const candleMode = numberCandle ? "number" : singleCandle ? "gold" : preferredCandle;
    const setCandle = enabled => {
        setSingleCandle(enabled && candleMode === "gold");
        setNumberCandle(enabled && candleMode === "number");
    };
    const [candleColor, setCandleColorState] = useState(
        () => normalizeCandleColor(initialState?.topping_layout?.candle?.color)
    );
    const [chocolate, setChocolate] = useState(!!initialState?.has_chocolate);
    const [chocolateLayouts, setChocolateLayouts] = useState(
        () => hydrateChocolateLayouts(initialState?.topping_layout?.chocolate)
    );
    const [balls, setBalls] = useState(!!initialState?.has_balls);
    const [cherry, setCherry] = useState(!!initialState?.has_cherry);
    const [cherryLayouts, setCherryLayouts] = useState(
        () => hydrateCherryLayouts(initialState)
    );
    const [sprinkles, setSprinkles] = useState(!!initialState?.has_sprinkles);
    const [cakeColor, setCakeColor] = useState(
        () => cakeColors.find(c => c.color === initialState?.cake_color) || cakeColors[0]
    );
    const [tierColors, setTierColors] = useState(
        () => {
            const savedColors = initialState?.topping_layout?._tierColors;
            return CAKE_SIZES.map((_, index) => ({
                cakeColorOverride: savedColors
                    ? savedColors.tiers?.[index]?.cakeColorOverride ?? null
                    : initialState?.cake_color ? cakeColor.color : null,
                cakeColorFollowsGlobal: savedColors?.tiers?.[index]?.cakeColorFollowsGlobal === true,
            }));
        }
    );
    const [customizeCakeColorPerTier, setCustomizeCakeColorPerTierState] = useState(
        () => initialState?.topping_layout?._tierColors?.customizeCakeColorPerTier === true
    );
    const setGlobalCakeColor = (color) => {
        const nextColor = typeof color === "function" ? color(cakeColor) : color;
        setCakeColor(nextColor);
        setTierColors((previous) => previous.map((tier) => {
            if (customizeCakeColorPerTier && tier.cakeColorOverride !== null && !tier.cakeColorFollowsGlobal) return tier;
            return { ...tier, cakeColorOverride: nextColor.color, cakeColorFollowsGlobal: true };
        }));
    };
    const setCustomizeCakeColorPerTier = (enabled) => {
        setCustomizeCakeColorPerTierState(enabled);
        setTierColors((previous) => previous.map((tier) => ({
            ...tier,
            cakeColorOverride: enabled ? tier.cakeColorOverride ?? cakeColor.color : null,
            cakeColorFollowsGlobal: false,
        })));
    };
    const setTierCakeColorOverride = (layerIndex, color) => {
        if (!Number.isInteger(layerIndex) || layerIndex < 0 || layerIndex > selectedTierIndex) return;
        setTierColors((previous) => previous.map((tier, index) => (
            index === layerIndex ? { ...tier, cakeColorOverride: color, cakeColorFollowsGlobal: false } : tier
        )));
    };
    const resetTierCakeColors = () => {
        setTierColors((previous) => previous.map((tier) => ({ ...tier, cakeColorOverride: null, cakeColorFollowsGlobal: false })));
    };
    const [icingColor, setIcingColor] = useState(
        () => icingColors.find(c => c.color === initialState?.icing_color) || icingColors[0]
    );
    const designStyles = form === 3 ? ["simple", "coquette"] : ["simple", "drip", "wafer_paper"];
    const savedDesignStyle = initialState?.topping_layout?._design?.style || initialState?.design_style;
    const [designStyle, setDesignStyleState] = useState(() =>
        designStyles.includes(savedDesignStyle) ? savedDesignStyle : "simple"
    );
    const setDesignStyle = (style) => {
        if (!designStyles.includes(style)) return;
        setDesignStyleState(style);
    };
    const [cakeTheme, setCakeThemeState] = useState(
        () => ["birthday", "wedding", "others"].includes(initialState?.cake_theme) ? initialState.cake_theme : "birthday"
    );
    const [selectedDecoration, setSelectedDecorationState] = useState(
        () => {
            const selected = getInitialSelectedDecorations(initialState);
            return selected.includes(initialState?.decoration) ? initialState.decoration : selected[0] || null;
        }
    );
    const [selectedDecorations, setSelectedDecorations] = useState(
        () => getInitialSelectedDecorations(initialState)
    );
    const strawberryCream = selectedDecorations.includes("strawberry_cream");
    const [nutsSelected, setNutsSelected] = useState(!!initialState?.has_nuts && !strawberryCream);
    const nuts = nutsSelected && !strawberryCream;
    const setNuts = value => {
        if (value && strawberryCream) removeDecoration("strawberry_cream");
        setNutsSelected(value);
    };
    const [activeDecoration, setActiveDecorationState] = useState(
        () => {
            const selected = getInitialSelectedDecorations(initialState);
            return selected.includes(initialState?.decoration) ? initialState.decoration : selected[0] || null;
        }
    );
    const [decorationFocusRequest, setDecorationFocusRequest] = useState(null);
    const setActiveDecoration = (decoration, options) => {
        setActiveDecorationState(decoration);
        if (options?.source === "3d" && typeof decoration === "string") {
            setDecorationFocusRequest({ id: decoration });
        }
    };
    const [transformMode, setTransformMode] = useState(null);
    const [decorationTransforms, setDecorationTransforms] = useState(() => {
        const saved = savedCandles?._decorations?.transforms;
        const transforms = typeof saved === "object" ? { ...saved } : {};
        if (legacyNumber && !savedCandles.numberCandle && transforms.candle) transforms.numberCandle = transforms.candle;
        if (transforms.figurine) {
            transforms.figurine = { ...transforms.figurine };
            delete transforms.figurine.color;
        }
        return transforms;
    });
    const [decorationMetals, setDecorationMetals] = useState(() => {
        const metals = { ...savedCandles?._decorations?.metals };
        delete metals.figurine;
        return metals;
    });
    const [loadingDecorations, setLoadingDecorations] = useState([]);
    const [pendingPlacement, setPendingPlacement] = useState(null);
    const [blockedSide, setBlockedSide] = useState(null);
    const floralSide = decorationTransforms.floral?.side === "Left" ? "Left" : "Right";
    const requestPlacement = (asset, commit, start = 0, count = 1, side = floralSide) => {
        if (pendingPlacement) return;
        if (asset === "nuts" || asset === "sprinkles" || count <= start) return commit();
        const layouts = asset === "chocolate" ? resizeChocolateLayouts(chocolateLayouts, start ? count : chocolateLayouts.length)
            : asset === "cherry" ? resizedCherries(start ? count : cherryLayouts.length)
            : asset === "balls" ? BALL_IDS.slice(0, start ? count : ballIds.length).map(id => toppingLayout[id] || DEFAULT_TOPPING_LAYOUT.balls)
            : null;
        const pieces = Array.from({ length: layouts?.length ?? count }, (_, i) => ({
            id: i || asset === "chocolate" || asset === "cherry" ? `${asset}-${i}` : asset,
            layout: layouts?.[i] ?? (asset === "numberCandle" || asset === "candle" ? toppingLayout[asset] : undefined),
        })).slice(start);
        setPendingPlacement({ asset, pieces, side, commit });
    };
    const finishPlacement = (fits, failed = false) => {
        setPendingPlacement(null);
        if (pendingPlacement.asset === "floral") setBlockedSide(fits ? null : pendingPlacement.side);
        if (fits && !failed) pendingPlacement.commit();
    };
    const chooseFloralSide = side => requestPlacement("floral", () => {
        setDecorationTransform("floral", { side });
        if (!selectedDecorations.includes("floral")) setSelectedDecoration("floral");
    }, 0, 1, side);
    const [butterflyColors, setButterflyColors] = useState(() => {
        const saved = initialState?.topping_layout?._decorations;
        const colors = saved?.butterfly_colors ?? { butterfly: saved?.butterfly_color };
        return Object.fromEntries(Object.entries(colors).filter(([, color]) => Object.hasOwn(BUTTERFLY_COLORS, color)));
    });
    const setButterflyColor = (id, color) => {
        if (!Object.hasOwn(BUTTERFLY_COLORS, color)) return;
        setButterflyColors(previous => ({ ...previous, [id]: color }));
        setActiveDecoration(id);
    };

    const setCakeTheme = (theme) => {
        if (theme === cakeTheme) return;
        setCakeThemeState(theme);
        setSelectedDecorations((previous) => {
            const next = previous.filter((id) => !THEME_SPECIFIC_DECORATION_IDS.has(id));
            setSelectedDecorationState(next[0] || null);
            return next;
        });
        setActiveDecoration(null);
    };
    const trimCopies = (id, count) => {
        setDecorationTransforms(previous => {
            const next = { ...previous };
            for (let i = count; i < 5; i++) delete next[i ? `${id}-${i}` : id];
            return next;
        });
    };
    const setSelectedDecoration = (decoration) => {
        if (decoration === "strawberry_cream") setNuts(false);
        if (decoration === "giftbox" || decoration === "ball1" || decoration === "oreo" || isRose(decoration) || isShapeTopper(decoration)) trimCopies(decoration, 0);
        if (OCCASION_TOPPER_IDS.has(decoration) && !OCCASION_TOPPERS_BY_THEME[cakeTheme]?.has(decoration)) return;
        if (OCCASION_TOPPER_IDS.has(decoration) && TOPPER_DECORATION_IDS.has(decoration)) trimCopies(decoration, 0);
        setSelectedDecorations((previous) => {
            const removing = previous.includes(decoration);
            const next = removing
                ? previous.filter((id) => id !== decoration)
                : OCCASION_TOPPER_IDS.has(decoration)
                    ? [...previous.filter((id) => !OCCASION_TOPPER_IDS.has(id)), decoration]
                    : [...previous, decoration];
            setSelectedDecorationState(removing ? next[0] || null : decoration);
            setActiveDecoration(removing ? null : decoration);
            return next;
        });
    };
    const setDecorationCount = (id, value) => {
        const max = DECORATION_OPTIONS.find(option => option.id === id)?.max;
        if (!max || !selectedDecorations.includes(id)) return;
        const count = Math.min(max, Math.max(1, Math.trunc(Number(value)) || 1));
        if (id === "giftbox" || id === "ball1" || id === "oreo" || isRose(id) || isShapeTopper(id)) trimCopies(id, count);
        // Keep one price key per piece. Only scene instances need unique IDs.
        setSelectedDecorations(previous => [
            ...previous.filter(key => key !== id), ...Array(count).fill(id),
        ]);
        setActiveDecoration(count === 1 ? id : `${id}-${count - 1}`);
    };
    const removeDecoration = (decoration) => {
        if (!decoration) return;
        if (decoration === "candle") setSingleCandle(false);
        else if (decoration === "numberCandle") setNumberCandle(false);
        else if (decoration === "balls") setBalls(false);
        else if (decoration.startsWith("balls-")) return setBallCount(BALL_IDS.indexOf(decoration), true);
        else if (decoration === "nuts") setNuts(false);
        else if (decoration === "sprinkles") setSprinkles(false);
        else if (decoration === "chocolate") setChocolate(false);
        else if (/^chocolate-\d+$/.test(decoration) || /^cherry-\d+$/.test(decoration)) {
            rejectToppingAdditions([decoration]);
        } else if (decoration === "cherry") setCherry(false);
        else if (decoration.includes("-")) {
            const [id, index] = decoration.split("-");
            setSelectedDecorations(previous => {
                // Several identical pieces can run out of room in the same render.
                let occurrence = 0;
                return previous.filter(key => key !== id || occurrence++ < Number(index));
            });
        } else {
            setSelectedDecorations((previous) => {
                const next = previous.filter((id) => id !== decoration);
                setSelectedDecorationState(next[0] || null);
                return next;
            });
        }
        setActiveDecoration((active) => active === decoration ? null : active);
        setDecorationTransforms((previous) => {
            const next = { ...previous };
            delete next[decoration];
            const match = /^(chocolate|cherry)-(\d+)$/.exec(decoration);
            if (match) {
                const [, kind, index] = match;
                const count = kind === "chocolate" ? chocolateLayouts.length : cherryLayouts.length;
                for (let i = Number(index); i + 1 < count; i++) {
                    next[`${kind}-${i}`] = previous[`${kind}-${i + 1}`];
                    delete next[`${kind}-${i + 1}`];
                }
            }
            return next;
        });
    };
    const setDecorationMetal = (decoration, metal) => {
        if (decoration === "figurine" || !TOPPER_DECORATION_IDS.has(decoration) || !["gold", "silver"].includes(metal)) return;
        setDecorationMetals((previous) => ({ ...previous, [decoration]: metal }));
    };
    const setDecorationTransform = (decoration, transform) => {
        if (!decoration) return;
        const asset = decoration.split("-")[0];
        setDecorationTransforms(previous => {
            let next = transform;
            if (asset === "giftbox" || isShapeTopper(asset)) {
                next = { ...previous[decoration], ...transform, color: giftBoxColor(transform.color ?? previous[decoration]?.color) };
                if (isShapeTopper(asset)) next.size = next.size === "medium" ? "medium" : "small";
            } else if (isRose(asset)) {
                next = { ...previous[decoration], ...transform };
                next.color = roseColor(asset, next.color);
                next.size = next.size === "medium" ? "medium" : "small";
            } else if (asset === "oreo") {
                next = { ...previous[decoration], ...transform };
                next.orientation = next.orientation === "upright" ? "upright" : "flat";
            } else if (asset === "figurine") {
                next = { ...previous[decoration], ...transform };
                delete next.color;
            } else if (asset === "butterfly" || asset === "ball1") {
                const size = transform.size ?? previous[decoration]?.size;
                next = { ...previous[decoration], ...transform, size: size === "small" ? "small" : "medium" };
            }
            return { ...previous, [decoration]: next };
        });
    };
    const setCakeForm = (nextForm) => {
        setForm(nextForm);
        if (nextForm === 3) {
            setSelectedTierIndex(0);
            resizeFlavors(1);
        }
        if (nextForm === 3 && (form !== 3 || designStyle === "drip")) setDesignStyleState("simple");
        if (nextForm !== 3 && designStyle === "coquette") setDesignStyleState("simple");
        if (nextForm === 3) {
            setSelectedDecorations((previous) => {
                const next = previous.filter((id) => id !== "congrats_topper_rect");
                if (!next.includes(activeDecoration)) setActiveDecoration(null);
                setSelectedDecorationState(next[0] || null);
                return next;
            });
        }
    };
    const [basePrices, setBasePrices] = useState([]);
    const [addonPrices, setAddonPrices] = useState([]);
    const [pricingLoading, setPricingLoading] = useState(true);
    const [pricingError, setPricingError] = useState("");
    // LANDMARK: init topping layout (ADMIN FIX)
    const [toppingLayout, setToppingLayout] = useState(
        () => hydrateToppingLayout(initialState)
    );
    const ballIds = BALL_IDS.filter(id => toppingLayout[id]);
    const setBallCount = (value, rejected = false) => {
        const count = Math.max(1, Math.min(BALL_IDS.length, Math.trunc(Number(value)) || 1));
        setToppingLayout(previous => {
            const next = { ...previous };
            // Several copies can fail to fit together. A later rejection must not restore an earlier one.
            if (!rejected) {
                for (const id of BALL_IDS.slice(1, count)) next[id] ??= { ...DEFAULT_TOPPING_LAYOUT.balls };
            }
            for (const id of BALL_IDS.slice(count)) delete next[id];
            return next;
        });
        trimCopies("balls", count);
        setActiveDecoration(rejected ? null : BALL_IDS[count - 1]);
    };
    // LANDMARK: init tier flavors from admin payload
    const [selectedTierFlavors, setTierFlavors] = useState(() => hydrateTierFlavors(initialState, selectedTierIndex + 1));
    const [cakeTexture, setCakeTexture] = useState(() => {
        const saved = initialState?.topping_layout?._design?.texture;
        const selectedTexture = Object.hasOwn(CAKE_TEXTURES, saved) ? saved : null;
        return { selectedTexture, applied: null, maps: null, loading: selectedTexture !== null };
    });
    const resizeFlavors = (count) => setTierFlavors(previous =>
        Array.from({ length: count }, (_, i) => previous[i] ?? DEFAULT_FLAVOR)
    );
    // LANDMARK: inscription + font hydrate fix
    const [inscriptionText, setInscriptionText] = useState(
        () => normalizeCakeMessage(initialState?.inscription_text)
    );

    const [textFont, setTextFont] = useState(
        () => initialState?.text_font || TEXT_FONT_OPTIONS[0].value
    );
    const [inscriptionColor, setInscriptionColor] = useState(
        () => initialState?.inscription_color || INSCRIPTION_COLOR_OPTIONS[0].value
    );
    const setInscriptionLayout = (changes) => {
        setToppingLayout((previous) => ({
            ...previous,
            inscription: normalizeCakeMessageLayout({ ...previous.inscription, ...changes }),
        }));
    };
    const setTextSize = (size) => {
        setToppingLayout((previous) => ({
            ...previous,
            inscription: normalizeCakeMessageLayout({
                ...previous.inscription,
                textSize: typeof size === "function" ? size(previous.inscription.textSize) : size,
            }),
        }));
    };

    const tier = CAKE_SIZES[selectedTierIndex] ?? CAKE_SIZES[0];
    const flavor = selectedTierFlavors[0];
    const pricingFlavor = baseFlavor[flavor];
    const tierFlavorLabels = selectedTierFlavors.map(id => FLAVOR_OPTIONS.find(option => option.id === id).label);

    const setToppingPosition = (key, x, y, position, relativePlacement) => {
        const coordinates = position ? { position: [...position] } : {};
        if (key.startsWith("chocolate-")) {
            const index = Number(key.slice("chocolate-".length));
            setChocolateLayouts((prev) => prev.map((layout, layoutIndex) => (
                layoutIndex === index ? { ...layout, x, y, ...coordinates } : layout
            )));
            return;
        }
        if (key.startsWith("cherry-")) {
            const index = Number.parseInt(key.slice("cherry-".length), 10);
            if (Number.isNaN(index)) return;

            setCherryLayouts((prev) => prev.map((layout, layoutIndex) => (
                layoutIndex === index ? { ...layout, x, y, ...coordinates } : layout
            )));
            return;
        }

        setToppingLayout((prev) => {
            const layout = { ...prev[key], x, y, ...coordinates };
            if (key === "candle" || key === "numberCandle") {
                if (position === null) delete layout.position;
                if (relativePlacement) layout.relativePlacement = { ...relativePlacement };
                else delete layout.relativePlacement;
            }
            return { ...prev, [key]: layout };
        });
    };

    const rejectToppingAdditions = (keys) => {
        const rejected = new Set(keys);
        if (rejected.has("candle")) setSingleCandle(false);
        if (rejected.has("numberCandle")) setNumberCandle(false);
        if (rejected.has("chocolate")) setChocolate(false);
        if (rejected.has("balls")) setBalls(false);
        if (rejected.has("nuts")) setNuts(false);

        const chocolateIndexes = new Set(keys.filter((key) => key.startsWith("chocolate-")).map((key) => Number(key.slice(10))));
        if (chocolateIndexes.size) {
            if (chocolateLayouts.every((_, index) => chocolateIndexes.has(index))) setChocolate(false);
            setChocolateLayouts((prev) => {
                const remaining = prev.filter((_, index) => !chocolateIndexes.has(index));
                return remaining.length ? remaining : [{ ...DEFAULT_CHOCOLATE_LAYOUT }];
            });
        }

        const cherryIndexes = new Set(keys.filter((key) => key.startsWith("cherry-")).map((key) => Number(key.slice(7))));
        if (cherryIndexes.size) {
            if (cherryLayouts.every((_, index) => cherryIndexes.has(index))) setCherry(false);
            setCherryLayouts((prev) => {
                const remaining = prev.filter((_, index) => !cherryIndexes.has(index));
                return remaining.length ? remaining : [{ ...DEFAULT_TOPPING_LAYOUT.cherry }];
            });
        }
    };

    const setToppingSize = (key, size) => {
        if (key === "cherry" || key.startsWith("cherry-")) return;
        if (key.startsWith("chocolate-")) {
            const index = Number(key.slice("chocolate-".length));
            setChocolateLayouts((prev) => prev.map((layout, layoutIndex) => (
                layoutIndex === index ? { ...layout, size } : layout
            )));
            return;
        }
        setToppingLayout((prev) => ({
            ...prev,
            [key]: { ...prev[key], size },
        }));
    };

    const setChocolateCount = (count) => {
        setChocolate(true);
        setChocolateLayouts((prev) => resizeChocolateLayouts(prev, count));
    };

    const setChocolateRotation = (index, axis, value) => {
        setChocolateLayouts((prev) => updateChocolateRotation(prev, index, axis, value));
    };

    const resizedCherries = count => Array.from({ length: Math.max(1, Math.min(12, Number(count) || 1)) }, (_, index) => (
            cherryLayouts[index] || {
                ...DEFAULT_TOPPING_LAYOUT.cherry,
                x: 35 + ((index * 17) % 35),
                y: 35 + ((index * 23) % 30),
            }
        ));
    const setCherryCount = (count) => {
        setCherry(true);
        setCherryLayouts(resizedCherries(count));
    };

    const setTierLayerFlavor = (layerIdx, newFlavor) => {
        if (!flavors.includes(newFlavor)) return;
        setTierFlavors(previous => previous.map((value, i) => i === layerIdx ? newFlavor : value));
    };
    const resetTierFlavorOverrides = () => setTierFlavors(previous => previous.map(() => DEFAULT_FLAVOR));

    const setCandleNumber = (value) => {
        setCandleNumberState(normalizeCandleNumber(value));
    };

    const setCandleMode = (value) => {
        const mode = normalizeCandleMode(value);
        setCandleModeState(mode);
        if (candle) {
            setSingleCandle(mode === "gold");
            setNumberCandle(mode === "number");
        }
        setToppingLayout((prev) => {
            const candle = { ...prev.candle, mode };
            if (mode === "gold") delete candle.relativePlacement;
            return { ...prev, candle };
        });
    };

    const setCandleColor = (value, id = "candle") => {
        const normalizedColor = normalizeCandleColor(value);
        if (id === "candle") setCandleColorState(normalizedColor);
        setToppingLayout((prev) => ({
            ...prev,
            [id]: {
                ...prev[id],
                color: normalizedColor,
            },
        }));
    };

    useEffect(() => {
        let isMounted = true;

        async function fetchPricing() {
            setPricingLoading(true);
            setPricingError("");

            try {
                const res = await fetch(`${BASEURL}/api/custom-pricing/`);
                if (!res.ok) throw new Error("Failed to load custom cake pricing");
                const data = await res.json();

                if (isMounted) {
                    setBasePrices(data.base_prices || []);
                    setAddonPrices(data.addon_prices || []);
                }
            } catch (error) {
                if (isMounted) {
                    setPricingError(error.message);
                }
            } finally {
                if (isMounted) {
                    setPricingLoading(false);
                }
            }
        }

        fetchPricing();

        return () => {
            isMounted = false;
        };
    }, [BASEURL]);

    const getBasePrice = () => {
        const currentShape = form === 1 ? "round" : form === 3 ? "heart" : "rectangle";
        const configuredPrice = basePrices.find((item) =>
            (item.shape || "round") === currentShape &&
            item.tier === tier.tier &&
            item.size === selectedSize &&
            item.flavor === pricingFlavor
        );

        if (configuredPrice) return Number(configuredPrice.price);
        return DEFAULT_CAKE_PRICES[tier.tierKey]?.[pricingFlavor] ?? 1000;
    };

    const getAddonPrice = (key) => {
        const configuredAddon = addonPrices.find((item) => item.key === key);
        if (key === "candle_single" || key === "candle_number") {
            return configuredAddon && configuredAddon.active !== false ? Number(configuredAddon.price) : DEFAULT_ADDON_PRICES[key];
        }
        if (configuredAddon) return Number(configuredAddon.price);

        // Fallbacks if specific key not present
        if (key.startsWith("chocolate_")) {
            const fallback = addonPrices.find((item) => item.key === "chocolate");
            if (fallback) return Number(fallback.price);
        }
        if (key.startsWith("balls_")) {
            const fallback = addonPrices.find((item) => item.key === "balls");
            if (fallback) return Number(fallback.price);
        }
        if (key.startsWith("cherry_")) {
            const fallback = addonPrices.find((item) => item.key === "cherry");
            if (fallback) return Number(fallback.price);
        }

        return DEFAULT_ADDON_PRICES[key] ?? 0;
    };

    const getPriceBreakdown = () => {
        const base = getBasePrice();
        let addons = 0;
        const items = [];
        const addItem = (key, label, amount, quantity = 1) => {
            addons += amount;
            const existing = items.find((item) => item.key === key);
            if (existing) {
                existing.quantity += quantity;
                existing.amount += amount;
            } else {
                items.push({ key, label, quantity, amount });
            }
        };

        if (singleCandle) addItem("candle_single", "Single Candle", getAddonPrice("candle_single"));
        if (numberCandle) addItem("candle_number", `Number Candle (#${candleNumber})`, getAddonPrice("candle_number"));

        // Chocolate pricing: per piece, based on size.
        if (chocolate) {
            chocolateLayouts.forEach((layout) => {
                const chocSize = (layout.size || "medium").toLowerCase();
                const chocLabel = chocSize[0].toUpperCase() + chocSize.slice(1);
                addItem(`chocolate_${chocSize}`, `Chocolate (${chocLabel})`, getAddonPrice(`chocolate_${chocSize}`));
            });
        }

        // Balls pricing: small, medium, large
        if (balls) {
            const ballsSize = (toppingLayout.balls?.size || "medium").toLowerCase();
            const ballsLabel = ballsSize[0].toUpperCase() + ballsSize.slice(1);
            const key = `balls_${ballsSize}`;
            addItem(key, `Balls (${ballsLabel})`, getAddonPrice(key));
        }

        // Nuts pricing
        if (nuts) {
            addItem("nuts", "Nuts", getAddonPrice("nuts"));
        }

        // Cherries have one fixed size and one per-cherry price.
        if (cherry) {
            const count = Math.max(1, cherryLayouts.length);
            addItem("cherry_small", "Cherry", count * getAddonPrice("cherry_small"), count);
        }

        // Sprinkles pricing
        if (sprinkles) {
            addItem("sprinkles", "Sprinkles", getAddonPrice("sprinkles"));
        }

        (selectedDecorations || []).forEach((decorationKey) => {
            if (decorationKey === "candle_single" || decorationKey === "candle_number") return;
            const addon = addonPrices.find((item) => item.key === decorationKey);
            if (addon && addon.active !== false) {
                addItem(decorationKey, addon.name || addon.label || null, Number(addon.price));
            }
        });

        return { base, items, addons, total: base + addons };
    };

    const calculatePrice = () => getPriceBreakdown().total;

    const handleTierChange = (idx) => {
        if (form === 3) return;
        setSelectedTierIndex(idx);
        resizeFlavors(idx + 1);
        setSelectedSize(CAKE_SIZES[idx].sizes[0]);
    };

    const generateRandomCake = () => {
        const randomForm = [1, 2, 3][Math.floor(Math.random() * 3)];
        const randomTierIdx = Math.floor(Math.random() * CAKE_SIZES.length);
        const randomCakeColor = cakeColors[Math.floor(Math.random() * cakeColors.length)];
        const decorationOptions = ["candle", "chocolate", "balls", "nuts", "cherry", "sprinkles"];
        const randomDecoration = decorationOptions[Math.floor(Math.random() * decorationOptions.length)];

        setCakeForm(randomForm);
        setSelectedTierIndex(randomForm === 3 ? 0 : randomTierIdx);
        setSelectedSize(CAKE_SIZES[randomForm === 3 ? 0 : randomTierIdx].sizes[0]);
        setCakeColor(randomCakeColor);
        setIcingColor(icingColors[Math.floor(Math.random() * icingColors.length)]);
        setCandleNumber(Math.floor(Math.random() * 100) + 1);
        setTierFlavors(Array.from({ length: randomForm === 3 ? 1 : randomTierIdx + 1 },
            () => flavors[Math.floor(Math.random() * flavors.length)]));
        setTierColors((previous) => previous.map((tier) => ({
            ...tier,
            cakeColorOverride: randomCakeColor.color,
            cakeColorFollowsGlobal: true,
        })));

        setCandle(false);
        setChocolate(false);
        setChocolateLayouts([{ ...DEFAULT_CHOCOLATE_LAYOUT }]);
        setBalls(false);
        setNuts(false);
        setCherry(false);
        setCherryLayouts([DEFAULT_TOPPING_LAYOUT.cherry]);
        setSprinkles(false);
        switch (randomDecoration) {
            case "candle":
                if (Math.random() < 0.5) setSingleCandle(true);
                else setNumberCandle(true);
                break;
            case "chocolate":
                setChocolate(true);
                break;
            case "balls":
                setBalls(true);
                break;
            case "nuts":
                setNuts(true);
                break;
            case "cherry":
                setCherry(true);
                break;
            case "sprinkles":
                setSprinkles(true);
                break;
            default:
                break;
        }
    };

    return (
        <CustomizationContext.Provider
            value={{
                form,
                setForm: setCakeForm,
                selectedTierIndex,
                setSelectedTierIndex: handleTierChange,
                selectedSize,
                setSelectedSize,
                cakeColors,
                cakeColor,
                setCakeColor: setGlobalCakeColor,
                defaultCakeColor,
                tierColors,
                customizeCakeColorPerTier,
                setCustomizeCakeColorPerTier,
                setTierCakeColorOverride,
                resetTierCakeColors,
                icingColors,
                icingColor,
                setIcingColor,
                designStyles,
                designStyle,
                setDesignStyle,
                cakeTheme,
                setCakeTheme,
                selectedDecoration,
                setSelectedDecoration,
                selectedDecorations,
                pendingPlacement, requestPlacement, finishPlacement, floralSide, chooseFloralSide, blockedSide,
                strawberryCream,
                setDecorationCount,
                butterflyColors,
                setButterflyColor,
                loadingDecorations,
                setLoadingDecorations,
                removeDecoration,
                activeDecoration,
                setActiveDecoration,
                decorationFocusRequest,
                transformMode,
                setTransformMode,
                decorationTransforms,
                setDecorationTransform,
                decorationMetals,
                setDecorationMetal,
                flavors,
                flavor,
                setFlavor: value => setTierLayerFlavor(0, value),
                pricingFlavor,
                cakeTexture,
                setCakeTexture,
                TEXT_FONT_OPTIONS,
                INSCRIPTION_COLOR_OPTIONS,
                selectedTierFlavors,
                resetTierFlavorOverrides,
                singleCandle, setSingleCandle,
                numberCandle, setNumberCandle,
                candle,
                setCandle,
                candleMode,
                setCandleMode,
                candleColor,
                candleMetal: candleColor === "white" ? "silver" : candleColor,
                setCandleColor,
                candleNumber,
                setCandleNumber,
                chocolate,
                setChocolate,
                chocolateLayouts,
                chocolateCount: chocolateLayouts.length,
                setChocolateCount,
                setChocolateRotation,
                balls,
                setBalls,
                ballIds,
                setBallCount,
                nuts,
                setNuts,
                cherry,
                setCherry,
                cherryCount: cherryLayouts.length,
                setCherryCount,
                cherryLayouts,
                sprinkles,
                setSprinkles,
                generateRandomCake,
                calculatePrice,
                getPriceBreakdown,
                pricingLoading,
                pricingError,
                basePrices,
                addonPrices,
                toppingLayout: {
                    ...toppingLayout,
                    candle: { ...toppingLayout.candle, enabled: singleCandle },
                    numberCandle: { ...toppingLayout.numberCandle, enabled: numberCandle },
                    _tierColors: {
                        tiers: tierColors.slice(0, selectedTierIndex + 1),
                        customizeCakeColorPerTier,
                    },
                },
                setToppingPosition,
                rejectToppingAdditions,
                setToppingSize,
                setTierLayerFlavor,
                tierFlavorLabels,
                inscriptionText,
                setInscriptionText,
                textFont,
                setTextFont,
                inscriptionColor,
                setInscriptionColor,
                inscriptionLayout: form === 3 && toppingLayout.inscription.surface === "side"
                    ? { ...toppingLayout.inscription, surface: "top" } : toppingLayout.inscription,
                setInscriptionLayout,
                textSize: toppingLayout.inscription.textSize,
                setTextSize,
            }}
        >
            {props.children}
        </CustomizationContext.Provider>
    );
};

export const useCustomization = () => useContext(CustomizationContext);
