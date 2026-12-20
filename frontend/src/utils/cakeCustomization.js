import { normalizeCakeMessage } from "./cakeMessage.js";

export function candleSummary(design) {
    const { candle, numberCandle } = design?.topping_layout || {};
    const legacyNumber = (design?.candle_mode || candle?.mode) === "number";
    const legacy = design?.has_candle && candle?.enabled == null && numberCandle?.enabled == null;
    const color = design?.candle_color || candle?.color || "gold";
    const items = [];
    if (candle?.enabled || (legacy && !legacyNumber)) {
        items.push({ key: "candle_single", label: "Single Candle", color });
    }
    if (numberCandle?.enabled || (legacy && legacyNumber)) {
        items.push({ key: "candle_number", label: `Number Candle (#${design.candle_number || 1})`, color: numberCandle?.color || color });
    }
    return items;
}

export function createCakeCustomization(state, { tier, labels, previewImage, markers }) {
    const layerFlavors = state.tierFlavorLabels.slice(0, labels.length);
    // Copy the complete design at submission time so later builder edits cannot
    // change the cart's saved cake or its per-layer material colors.
    return JSON.parse(JSON.stringify({
        shape: state.form === 1 ? "round" : state.form === 3 ? "heart" : "rectangle",
        cake_color: state.cakeColor.color,
        icing_color: state.icingColor.color,
        flavor: state.pricingFlavor,
        tier: tier.tier,
        size: state.selectedSize,
        tier_flavors: Object.fromEntries(labels.map((label, index) => [label, layerFlavors[index]])),
        inscription_text: normalizeCakeMessage(state.inscriptionText),
        text_font: state.textFont,
        inscription_color: state.inscriptionColor,
        has_candle: state.candle,
        candle_number: state.candleNumber,
        candle_mode: state.candleMode,
        candle_color: state.candleColor,
        topping_layout: {
            ...state.toppingLayout,
            inscription: state.form === 2 ? { ...state.toppingLayout.inscription, face: "front" } : state.toppingLayout.inscription,
            _preview: { version: 1, image: previewImage },
            _design: {
                version: 1,
                theme: state.cakeTheme,
                style: state.designStyle,
                texture: state.cakeTexture.selectedTexture,
            },
            _decorations: {
                version: 1,
                selected: state.selectedDecorations,
                active: state.activeDecoration,
                transforms: state.decorationTransforms,
                placements: markers && Object.fromEntries(Array.from(markers, ([id, { tier, wall }]) => [id, { tier, wall }])),
                metals: state.decorationMetals,
                butterfly_colors: state.butterflyColors,
            },
            cherry: state.cherryLayouts,
            chocolate: state.chocolateLayouts,
            candle: { ...state.toppingLayout.candle, mode: state.candleMode, color: state.candleColor },
        },
        has_chocolate: state.chocolate,
        has_balls: state.balls,
        has_nuts: state.nuts,
        has_cherry: state.cherry,
        has_sprinkles: state.sprinkles,
    }));
}
