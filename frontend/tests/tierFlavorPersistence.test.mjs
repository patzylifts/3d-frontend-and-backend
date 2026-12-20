import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformWithOxc } from "vite";
import * as THREE from "three";
import { DEFAULT_CAKE_MESSAGE_LAYOUT, normalizeCakeMessage, normalizeCakeMessageLayout } from "../src/utils/cakeMessage.js";
import { DEFAULT_CHOCOLATE_LAYOUT, hydrateChocolateLayouts, resizeChocolateLayouts } from "../src/utils/chocolateQuantity.js";
import { updateChocolateRotation } from "../src/utils/chocolateRotation.js";
import { CAKE_TEXTURES, createCakeMaterials, loadCakeTexture } from "../src/components/cake/cakeTextures.js";
import { candleSummary, createCakeCustomization } from "../src/utils/cakeCustomization.js";
import * as tierConfig from "../src/components/cake/tierConfig.js";

async function compile(relativePath, names) {
    const source = readFileSync(new URL(relativePath, import.meta.url), "utf8")
        .replace(/^import .+;\r?$/gm, "")
        .replace(/^export /gm, "")
        .replace("import.meta.env.VITE_DJANGO_BASE_URL", "undefined");
    const { code } = await transformWithOxc(source, relativePath, { jsx: { runtime: "classic" } });
    return `${code}\n;({ ${names.join(", ")} });`;
}

const providerCode = await compile("../src/contexts/Customization.jsx", [
    "CustomizationProvider", "CAKE_SIZES", "DEFAULT_FLAVOR", "FLAVOR_OPTIONS", "TOPPING_SIZES", "TIER_FLAVOR_LABELS", "roseLabels",
]);
const React = { createElement: (type, props, ...children) => ({ type, props: { ...props, children } }) };
const plain = (value) => JSON.parse(JSON.stringify(value));

function createBuilder(initialState, fetch) {
    const requests = [];
    const slots = [];
    let cursor = 0;
    const exports = runInNewContext(providerCode, {
        CAKE_TEXTURES,
        React, DEFAULT_CAKE_MESSAGE_LAYOUT, normalizeCakeMessage, normalizeCakeMessageLayout, DEFAULT_CHOCOLATE_LAYOUT, hydrateChocolateLayouts, resizeChocolateLayouts, updateChocolateRotation,
        createContext: () => ({ Provider: "Provider" }),
        fetch, AbortController, setTimeout(fn) { requests.push(fn()); },
        useEffect(effect) { if (fetch) effect(); },
        useState(initial) {
            const index = cursor++;
            if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
            return [slots[index], (next) => { slots[index] = typeof next === "function" ? next(slots[index]) : next; }];
        },
    });
    const render = () => {
        cursor = 0;
        return exports.CustomizationProvider({ initialState }).props.value;
    };
    const select = (index) => { render().setSelectedTierIndex(index); return render(); };
    return { ...exports, render, select, settle: () => Promise.all(requests) };
}

test("each enabled candle contributes one line and one charge, including after reload", async () => {
    const builder = createBuilder();
    builder.render().setCandleNumber(37);
    const single = { key: "candle_single", label: "Single Candle", quantity: 1, amount: 50 };
    const number = { key: "candle_number", label: "Number Candle (#37)", quantity: 1, amount: 100 };
    for (const expected of [[single, number], [number], [single], []]) {
        builder.render().setSingleCandle(expected.includes(single));
        builder.render().setNumberCandle(expected.includes(number));
        assert.deepEqual(candleSummary(saveDesign(builder)).map(item => item.label), expected.map(item => item.label));
        const base = 900;
        const restored = createBuilder(saveDesign(builder), async (_, options) => {
            if (!options) return { ok: true, json: () => ({}) };
            const { topping_layout, candle_number } = JSON.parse(options.body);
            assert.equal(candle_number, 37);
            const lines = [topping_layout.candle.enabled && single, topping_layout.numberCandle.enabled && number].filter(Boolean);
            return { ok: true, json: () => ({ items: lines, total: base + lines.reduce((sum, item) => sum + item.amount, 0) }) };
        });
        restored.render();
        await restored.settle();
        const state = restored.render();
        assert.deepEqual(plain(state.getPriceBreakdown().items), expected);
        assert.equal(state.calculatePrice(), base + expected.reduce((sum, item) => sum + item.amount, 0));
    }
});

test("blocked additions and Floral side changes leave the saved arrangement intact", () => {
    const b = createBuilder();
    b.render().chooseFloralSide("Left");
    assert.deepEqual(plain(b.render().selectedDecorations), []);
    b.render().finishPlacement(true);
    assert.equal(b.render().floralSide, "Left");
    b.render().setSelectedDecoration("giftbox");
    const before = plain(saveDesign(b).topping_layout._decorations);
    b.render().chooseFloralSide("Right");
    b.render().finishPlacement(false);
    b.render().requestPlacement("giftbox", () => b.render().setDecorationCount("giftbox", 5), 1, 5);
    assert.equal(b.render().pendingPlacement.pieces.length, 4);
    b.render().finishPlacement(false);
    assert.deepEqual(plain(saveDesign(b).topping_layout._decorations), before);
    assert.equal(createBuilder(saveDesign(b)).render().floralSide, "Left");
});

test("Oreo keeps five independent poses and figurine ignores stale colors", () => {
    const b = createBuilder({ cake_theme: "wedding", topping_layout: { _decorations: {
        selected: ["figurine", "oreo"], metals: { figurine: "gold" },
        transforms: { figurine: { color: "red", spin: 1 } },
    } } });
    b.render().setDecorationCount("oreo", 7);
    b.render().setDecorationTransform("oreo-4", { orientation: "upright" });
    b.render().setDecorationTransform("oreo-4", { spin: 1 });
    b.render().setDecorationMetal("figurine", "silver");
    const saved = saveDesign(b).topping_layout._decorations;
    assert.equal(saved.selected.filter(id => id === "oreo").length, 5);
    assert.deepEqual(saved.transforms["oreo-4"], { orientation: "upright", spin: 1 });
    assert.deepEqual(saved.transforms.figurine, { spin: 1 });
    assert.equal(saved.metals.figurine, undefined);
    b.render().setDecorationCount("oreo", 2);
    assert.equal(b.render().decorationTransforms["oreo-4"], undefined);
});

test("Strawberry and Cream and nuts replace each other without changing tier flavors", () => {
    const builder = createBuilder({ has_nuts: true, has_sprinkles: true });
    const flavors = saveDesign(builder).tier_flavors;
    builder.render().setSelectedDecoration("strawberry_cream");
    const saved = saveDesign(builder);
    assert.equal(saved.has_nuts, false);
    assert.equal(saved.has_sprinkles, true);
    assert.deepEqual(saved.tier_flavors, flavors);
    const restored = createBuilder({ ...saved, has_nuts: true });
    assert.equal(restored.render().strawberryCream, true);
    assert.equal(restored.render().nuts, false);
    restored.render().setNuts(true);
    assert.equal(restored.render().nuts, true);
    assert.equal(restored.render().strawberryCream, false);
    assert.equal(saveDesign(restored).topping_layout._decorations.selected.includes("strawberry_cream"), false);
});

test("cherries discard saved sizes, ignore size edits, and save only their fixed-size placements", () => {
    const legacy = { x: 61, y: 42, position: [0.2, 1.2, 0.3], size: "large" };
    for (const cherry of [legacy, [legacy]]) {
        const builder = createBuilder({ has_cherry: true, topping_layout: { cherry } });
        let state = builder.render();
        assert.equal(Object.hasOwn(state.toppingLayout.cherry, "size"), false);
        assert.deepEqual(plain(state.cherryLayouts[0]), { x: 61, y: 42, position: [0.2, 1.2, 0.3] });
        state.setToppingSize("cherry-0", "medium");
        state.setToppingSize("cherry", "small");
        state.setCherryCount(3);
        state.setToppingSize("candle", "large");
        state = builder.render();
        assert.ok(state.cherryLayouts.every(layout => !Object.hasOwn(layout, "size")));
        assert.equal(Object.hasOwn(state.toppingLayout.cherry, "size"), false);
        assert.equal(state.toppingLayout.candle.size, "large");
        const payload = saveDesign(builder);
        assert.ok(payload.topping_layout.cherry.every(layout => !Object.hasOwn(layout, "size")));
        assert.deepEqual(plain(createBuilder(payload).render().cherryLayouts), payload.topping_layout.cherry);
    }
});

test("legacy cherry size choices cannot change the fixed per-cherry price", () => {
    const price = size => createBuilder({ has_cherry: true, topping_layout: { cherry: [{ x: 60, y: 40, size }, { x: 40, y: 60, size }] } }).render().calculatePrice();
    assert.equal(price("small"), price("medium"));
    assert.equal(price("small"), price("large"));
    assert.equal(price("small"), price(undefined));
});

test("tier flavors are independent, bottom first, and removed tiers reset when added again", () => {
    const builder = createBuilder();
    const first = builder.DEFAULT_FLAVOR;
    assert.deepEqual(plain(builder.render().selectedTierFlavors), [first]);
    builder.render().setTierLayerFlavor(0, "vanillaStrawberry");
    builder.select(3);
    assert.deepEqual(plain(builder.render().selectedTierFlavors), ["vanillaStrawberry", first, first, first]);
    builder.render().setTierLayerFlavor(1, "ubeCustard");
    builder.render().setTierLayerFlavor(2, "ubeCustard");
    builder.render().setTierLayerFlavor(3, "mochaMousse");
    const saved = saveDesign(builder);
    assert.deepEqual(Object.values(saved.tier_flavors), [
        "Vanilla with Strawberry Filling", "Ube with Custard Filling", "Ube with Custard Filling", "Mocha with Mousse Filling",
    ]);
    assert.equal(saved.flavor, "Vanilla Chiffon");
    assert.deepEqual(saveDesign(createBuilder(saved)), saved);
    builder.select(1);
    assert.deepEqual(plain(builder.select(3).selectedTierFlavors), ["vanillaStrawberry", "ubeCustard", first, first]);
    builder.render().setForm(3);
    assert.deepEqual(plain(builder.render().selectedTierFlavors), ["vanillaStrawberry"]);
    builder.render().setForm(1);
    assert.deepEqual(plain(builder.select(2).selectedTierFlavors), ["vanillaStrawberry", first, first]);
    builder.render().resetTierFlavorOverrides();
    assert.deepEqual(plain(builder.render().selectedTierFlavors), [first, first, first]);
});

test("legacy saved layers retain their flavor family and missing layers use the default", () => {
    const builder = createBuilder({ tier: "3 Tier Cake", tier_flavors: {
        "Bottom Tier": "Vanilla Chiffon", "Top Tier": "Ube Chiffon",
    } });
    assert.deepEqual(plain(builder.render().selectedTierFlavors), ["vanillaCustard", builder.DEFAULT_FLAVOR, "ubeCustard"]);
});

function cakeMaterials(builder) {
    const state = builder.render();
    const colors = state.tierColors.slice(0, state.selectedTierIndex + 1).map(t => t.cakeColorOverride ?? state.cakeColor.color);
    return plain(createCakeMaterials(state.cakeTexture, colors, null).map(material => material.color.getHexString()));
}

function saveDesign(builder) {
    const state = builder.render();
    return createCakeCustomization(state, {
        tier: builder.CAKE_SIZES[state.selectedTierIndex],
        labels: builder.TIER_FLAVOR_LABELS[state.selectedTierIndex + 1],
        previewImage: "data:image/png;base64,Y2FrZQ==",
    });
}

test("rectangle restores and saves front even after a stale side edit, keeping theme and marker tier", () => {
    const builder = createBuilder({ shape: "rectangle", topping_layout: {
        inscription: { surface: "side", face: "back" },
        _design: { theme: "wedding", style: "wafer_paper" },
    } });
    assert.equal(builder.render().inscriptionLayout.face, "front");
    builder.select(2);
    builder.render().setForm(1);
    builder.render().setInscriptionLayout({ face: "left", tier: 1, surface: "side" });
    builder.render().setForm(2);
    builder.render().setInscriptionLayout({ face: "right" });
    const state = builder.render();
    const previewImage = "data:image/webp;base64,Y2FrZQ==";
    const design = createCakeCustomization(state, {
        tier: builder.CAKE_SIZES[2], labels: builder.TIER_FLAVOR_LABELS[3], previewImage,
        markers: new Map([["flower1", { tier: 1, wall: true, x: 0.5 }]]),
    });
    assert.equal(design.topping_layout.inscription.face, "front");
    assert.equal(design.topping_layout.inscription.tier, 1);
    assert.equal(design.topping_layout._preview.image, previewImage);
    assert.deepEqual(design.topping_layout._decorations.placements.flower1, { tier: 1, wall: true });
    assert.equal(createBuilder(design).render().cakeTheme, "wedding");
});

test("message position, text size and curve survive tier navigation and saved previews", () => {
    const builder = createBuilder();
    const initial = builder.render();
    initial.setInscriptionText("Happy Birthday Ana!");
    initial.setInscriptionLayout({ x: 65, y: 40, width: 45, curve: -60 });
    initial.setTextSize(150);
    const expected = { x: 65, y: 40, width: 45, curve: -60, textSize: 150 };
    for (const index of [3, 1, 0, 2]) {
        const state = builder.select(index);
        assert.deepEqual(plain(state.inscriptionLayout), expected);
        assert.equal(state.textSize, 150);
        assert.equal(state.inscriptionText, "Happy Birthday Ana!");
    }
    const saved = saveDesign(builder);
    const restored = createBuilder(saved);
    assert.deepEqual(plain(restored.render().inscriptionLayout), expected);
    assert.deepEqual(saveDesign(restored), saved);
    builder.render().setTextSize((previous) => previous + 25);
    assert.equal(builder.render().textSize, 175);
    assert.deepEqual(saved.topping_layout.inscription, expected);
    assert.deepEqual(plain(restored.render().inscriptionLayout), expected);
    assert.deepEqual(plain(builder.render().toppingLayout.cherry), plain(initial.toppingLayout.cherry));
});

test("older saved messages default their text size without moving their position", () => {
    const builder = createBuilder({ topping_layout: { inscription: { x: 72, y: 35, width: 60, curve: 45 } } });
    assert.deepEqual(plain(builder.render().inscriptionLayout), { x: 72, y: 35, width: 60, curve: 45, textSize: 70 });
    builder.render().setTextSize(500);
    assert.equal(builder.render().textSize, 200);
    builder.render().setTextSize(0);
    assert.equal(builder.render().textSize, 50);
    assert.equal(builder.render().inscriptionLayout.x, 72);
    assert.equal(builder.render().inscriptionLayout.y, 35);
});

test("tier tabs retain the same scene component identity for the draggable message", async () => {
    const source = readFileSync(new URL("../src/components/cake/CakeModel.jsx", import.meta.url), "utf8")
        .replace(/^import .+;\r?$/gm, "").replace(/^export default /gm, "").replace(/^export /gm, "");
    const { code } = await transformWithOxc(source, "CakeModel.jsx", { jsx: { runtime: "classic" } });
    const { CakeModel } = runInNewContext(`${code}\n;({ CakeModel });`, {
        React, lazy: (load) => ({ load }), useLayoutEffect() {}, Html: "Html", ...tierConfig,
    });
    const initial = CakeModel({ selectedTierIndex: 0 });
    for (const selectedTierIndex of [3, 1, 0, 2, 0]) {
        const next = CakeModel({ selectedTierIndex });
        assert.equal(next.type, initial.type, "tier selection updates props instead of replacing the message's ancestor");
        assert.equal(next.props.key, initial.props.key);
        assert.equal(next.props.selectedTierIndex, selectedTierIndex);
    }
});

test("decorative balls keep up to five independent placements across saved designs", () => {
    const builder = createBuilder({ has_balls: true, topping_layout: { balls: { x: 35, y: 50 } } });
    assert.deepEqual(plain(builder.render().ballIds), ["balls"]);
    builder.render().setBallCount(6);
    assert.equal(builder.render().ballIds.length, 5);
    builder.render().setToppingPosition("balls-4", 65, 90, [0.3, 1, 0.8]);
    builder.render().setDecorationTransform("balls-4", { spin: 1 });
    const restored = createBuilder(saveDesign(builder));
    const state = restored.render();
    assert.equal(state.ballIds.length, 5);
    assert.equal(state.toppingLayout.balls.x, 35);
    assert.deepEqual(plain(state.toppingLayout["balls-4"].position), [0.3, 1, 0.8]);
    assert.equal(state.decorationTransforms["balls-4"].spin, 1);
    state.removeDecoration("balls-3");
    state.removeDecoration("balls-4");
    assert.equal(restored.render().ballIds.length, 3);
    state.setBallCount(0);
    assert.equal(restored.render().ballIds.length, 1);
    assert.equal(restored.render().decorationTransforms["balls-4"], undefined);
    assert.equal(restored.render().toppingLayout["balls-4"], undefined);
});

test("both rose styles retain per-piece colors, sizes and rotation in saved orders", () => {
    const builder = createBuilder();
    for (const [id, defaultColor] of [["flower1", "#F283A6"], ["flower2", "#C81D25"]]) {
        builder.render().setSelectedDecoration(id);
        builder.render().setDecorationCount(id, 6);
        builder.render().setDecorationTransform(id, { spin: 1 });
        const copy = id + "-1";
        builder.render().setDecorationTransform(copy, { color: "#F8F6F0" });
        builder.render().setDecorationTransform(copy, { size: "medium" });
        builder.render().setDecorationTransform(copy, { spin: 2 });
        const saved = saveDesign(builder);
        const restored = createBuilder(saved).render().decorationTransforms;
        assert.deepEqual(plain(restored[id]), { color: defaultColor, size: "small", spin: 1 });
        assert.deepEqual(plain(restored[copy]), { color: "#F8F6F0", size: "medium", spin: 2 });
    }
    assert.deepEqual(plain(builder.roseLabels(saveDesign(builder).topping_layout)), ["Rose 1 × 5", "Rose 2 × 5"]);
});

test("new cakes and unsupported saved finishes use the model without requesting a texture", () => {
    assert.deepEqual(Object.keys(CAKE_TEXTURES), ["buttercream", "cream", "drip", "fondant"]);
    assert.equal(CAKE_TEXTURES.buttercream.label, "Combed Buttercream");
    for (const texture of [undefined, null, "unknown"]) {
        const builder = createBuilder({ topping_layout: { _design: { texture } } });
        const state = builder.select(3);
        assert.deepEqual(plain(state.cakeTexture), { selectedTexture: null, applied: null, maps: null, loading: false });
        assert.equal(saveDesign(builder).topping_layout._design.texture, null);
    }
});

test("flavor and size changes preserve the texture and independent tier tints", () => {
    const builder = createBuilder();
    const state = builder.select(1);
    state.setCakeColor(state.cakeColors[2]);
    state.setCakeTexture({ selectedTexture: "fondant", applied: "fondant", loading: false });
    builder.render().setCustomizeCakeColorPerTier(true);
    builder.render().setTierCakeColorOverride(1, "#ff0000");
    for (const id of state.flavors) {
        builder.render().setTierLayerFlavor(0, id);
        builder.render().setTierLayerFlavor(1, id);
        assert.deepEqual(cakeMaterials(builder), ["52e7d4", "ff0000"]);
    }
    builder.select(3);
    const saved = saveDesign(builder);
    assert.equal(saved.topping_layout._design.texture, "fondant");
    const restored = createBuilder(saved);
    assert.equal(restored.render().cakeTexture.selectedTexture, "fondant");
    assert.deepEqual(cakeMaterials(restored), cakeMaterials(builder));
});

test("cart snapshots restore the complete design and exact per-layer materials", () => {
    for (let count = 1; count <= 4; count++) {
        const builder = createBuilder();
        builder.select(count - 1);
        for (let layer = 0; layer < count; layer++) builder.render().setTierLayerFlavor(layer, builder.render().flavors[layer % 3]);
        let state = builder.render();
        state.setForm(2);
        state.setSelectedSize(builder.CAKE_SIZES[count - 1].sizes.at(-1));
        state.setCakeColor(state.cakeColors[2]);
        state.setIcingColor(state.icingColors[2]);
        state.setInscriptionText("Happy Birthday Ana!");
        state.setTextFont("playful");
        state.setInscriptionColor("#FFFFFF");
        state.setCandle(true);
        state.setCandleNumber(27);
        state.setCandleMode("number");
        state.setCandleColor("white");
        state.setChocolateCount(3);
        state.setCherryCount(2);
        state.setBalls(true);
        state.setNuts(true);
        state.setSprinkles(true);
        state = builder.render();
        state.setToppingPosition("chocolate-0", 25, 35, [-0.4, 2.8, 0.2]);
        state.setToppingPosition("cherry-1", 70, 60, [0.3, 2.9, 0.2]);
        state.setToppingPosition("candle", 50, 50, [0, 2.85, 0]);
        state.setToppingSize("chocolate-1", "large");
        state.setChocolateRotation(0, "x", 30);
        const payload = saveDesign(builder);
        const original = cakeMaterials(builder);
        const restored = createBuilder(JSON.parse(JSON.stringify(payload)));
        assert.deepEqual(saveDesign(restored), payload);
        assert.deepEqual(cakeMaterials(restored), original);
        const preserved = JSON.stringify(payload);
        builder.render().setTierLayerFlavor(0, "ubeCustard");
        builder.render().setToppingPosition("chocolate-0", 80, 80, [1, 3, 1]);
        assert.equal(JSON.stringify(payload), preserved);
        assert.deepEqual(cakeMaterials(restored), original);
    }
});

test("number-candle relative placement survives tier navigation and cart serialization without sharing mutable state", () => {
    const builder = createBuilder();
    builder.select(3);
    builder.render().setCandle(true);
    builder.render().setCandleMode("number");
    const relativePlacement = { angle: 0.7, normalizedRadius: 0.86, ledgeIndex: 3, tierCount: 4, form: 1 };
    const expected = { ...relativePlacement };
    builder.render().setToppingPosition("candle", 61, 79, [0.6, 1.2, 0.8], relativePlacement);
    relativePlacement.angle = -2;
    for (const index of [1, 0, 2, 3]) {
        const state = builder.select(index);
        assert.deepEqual(plain(state.toppingLayout.candle.relativePlacement), expected);
    }
    const payload = saveDesign(builder);
    const restored = createBuilder(JSON.parse(JSON.stringify(payload)));
    assert.deepEqual(plain(restored.render().toppingLayout.candle.relativePlacement), expected);
    assert.deepEqual(saveDesign(restored), payload);
    builder.render().setToppingPosition("candle", 25, 35, [-0.4, 2.8, 0.2]);
    assert.equal(builder.render().toppingLayout.candle.relativePlacement, undefined, "an explicit legacy XYZ edit must invalidate stale relative coordinates");
    assert.deepEqual(payload.topping_layout.candle.relativePlacement, expected);
    restored.render().setCandleMode("gold");
    assert.equal(Object.hasOwn(restored.render().toppingLayout.candle, "relativePlacement"), false, "single candles must not retain number-candle ledge metadata");
});

test("clearing a rejected number-candle placement keeps its style and lets the OFF toggle turn ON again", () => {
    const builder = createBuilder();
    builder.render().setCandle(true);
    builder.render().setCandleMode("number");
    builder.render().setCandleColor("white");
    builder.render().setToppingPosition("candle", 70, 80, [1, 1.2, 1.4], {
        angle: 0.7, normalizedRadius: 0.9, ledgeIndex: 2, tierCount: 3, form: 1,
    });
    builder.render().setCandle(false);
    builder.render().setToppingPosition("candle", 50, 50, null);
    const state = builder.render();
    assert.equal(state.candle, false);
    assert.equal(state.toppingLayout.candle.position, undefined);
    assert.equal(state.toppingLayout.candle.relativePlacement, undefined);
    assert.equal(state.toppingLayout.candle.x, 50);
    assert.equal(state.toppingLayout.candle.y, 50);
    assert.equal(state.candleMode, "number");
    assert.equal(state.candleColor, "white");
    state.setCandle(true);
    assert.equal(builder.render().candle, true);
});

test("an oversized number-candle size can reset to Small while preserving its ledge, position and ON toggle", () => {
    const builder = createBuilder();
    builder.select(3);
    builder.render().setCandle(true);
    builder.render().setCandleMode("number");
    builder.render().setCandleColor("white");
    const position = [0, 3.001, 0.75];
    const relative = { angle: Math.PI / 2, normalizedRadius: 0.94, ledgeIndex: 1, tierCount: 4, form: 1 };
    builder.render().setToppingPosition("candle", 50, 81, position, relative);
    builder.render().setToppingSize("candle", "large");
    builder.render().setToppingSize("candle", "small");
    builder.render().setToppingPosition("candle", 50, 81, position, relative);
    const state = builder.render();
    assert.equal(state.candle, true);
    assert.equal(state.toppingLayout.candle.size, "small");
    assert.deepEqual(plain(state.toppingLayout.candle.position), position);
    assert.deepEqual(plain(state.toppingLayout.candle.relativePlacement), relative);
    assert.equal(state.candleColor, "white");
    assert.equal(state.candleMode, "number");
    const restored = createBuilder(saveDesign(builder));
    assert.equal(restored.render().candle, true);
    assert.equal(restored.render().toppingLayout.candle.size, "small");
    assert.deepEqual(plain(restored.render().toppingLayout.candle.position), position);
});

test("different saved cakes keep their own flavors, material tints, shape and toppings", () => {
    const first = createBuilder();
    first.select(2);
    first.render().setTierLayerFlavor(1, "ubeCustard");
    first.render().setTierLayerFlavor(2, "vanillaCustard");
    first.render().setCakeColor(first.render().cakeColors[2]);
    const firstPayload = saveDesign(first);
    const second = createBuilder();
    second.render().setFlavor("vanillaCustard");
    second.render().setForm(2);
    second.render().setChocolateCount(2);
    const secondPayload = saveDesign(second);
    for (const payload of [firstPayload, secondPayload, firstPayload]) {
        const preview = createBuilder(payload);
        assert.deepEqual(saveDesign(preview), payload);
        assert.deepEqual(cakeMaterials(preview), cakeMaterials(payload === firstPayload ? first : second));
    }
});

test("randomizing clears previous material overrides and keeps the shared tier design consistent", () => {
    const builder = createBuilder();
    builder.select(3);
    for (let layer = 0; layer < 4; layer++) builder.render().setTierLayerFlavor(layer, "ubeCustard");
    builder.render().generateRandomCake();
    const state = builder.render();
    assert.equal(state.selectedTierFlavors.length, state.selectedTierIndex + 1);
    assert.ok(state.selectedTierFlavors.every(id => state.flavors.includes(id)));
    const payload = saveDesign(builder);
    const restored = createBuilder(payload);
    assert.deepEqual(saveDesign(restored), payload);
    assert.deepEqual(cakeMaterials(restored), cakeMaterials(builder));
});

test("texture sets load on demand, retry failures, and cache maps with the correct channels", async t => {
    const requests = [];
    let fail = true;
    t.mock.method(THREE.TextureLoader.prototype, "loadAsync", async url => {
        requests.push(url);
        if (fail && url === CAKE_TEXTURES.drip.height) throw new Error("offline");
        return new THREE.Texture();
    });
    const renderer = { capabilities: { getMaxAnisotropy: () => 16 } };
    const buttercream = await loadCakeTexture("buttercream", renderer);
    assert.equal(requests.length, 4);
    assert.ok(requests.every(url => url.includes("/Buttercream/")));
    await assert.rejects(loadCakeTexture("drip", renderer), /offline/);
    fail = false;
    for (const key of Object.keys(CAKE_TEXTURES)) {
        const maps = await loadCakeTexture(key, renderer);
        assert.equal(await loadCakeTexture(key, renderer), maps);
        const [mat] = createCakeMaterials({ applied: key, maps }, ["#ff0000"], null);
        assert.equal(mat.color.getHexString(), "ff0000");
        const frosting = key === "cream" || key === "buttercream";
        if (key === "cream") {
            assert.ok(mat.isMeshPhysicalMaterial);
            assert.deepEqual([mat.roughness, mat.clearcoat, mat.clearcoatRoughness, mat.sheen, mat.sheenRoughness],
                [0.56, 0.16, 0.48, 0.25, 0.7]);
            assert.ok(mat.bumpScale < 0.006 && mat.normalScale.x < 0.55);
        } else {
            assert.equal(mat.roughness, frosting ? 0.8 : 1);
            assert.equal(mat.bumpScale, frosting ? 0.006 : 0.012);
            assert.equal(mat.normalScale.x, frosting ? 0.55 : 1);
        }
        assert.equal(mat.envMapIntensity, 0.35);
        assert.equal(mat.metalness, 0);
        assert.equal(mat.map.colorSpace, THREE.SRGBColorSpace);
        for (const map of [mat.bumpMap, mat.normalMap, mat.roughnessMap]) {
            assert.equal(map.colorSpace, THREE.NoColorSpace);
            assert.equal(map.anisotropy, 8);
            assert.equal(map.channel, 0);
            assert.equal(map.wrapS, frosting ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping);
            assert.equal(map.wrapT, map.wrapS);
        }
    }
    assert.equal(await loadCakeTexture("buttercream", renderer), buttercream);
    assert.equal(requests.length, 17);
});
