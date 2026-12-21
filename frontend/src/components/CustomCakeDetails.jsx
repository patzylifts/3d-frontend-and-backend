import { useState } from "react";
import { createPortal } from "react-dom";
import { Box, Cake } from "lucide-react";
import { BALL_IDS, CAKE_SIZES, DECORATION_OPTIONS, GIFT_BOX_COLORS, INSCRIPTION_COLOR_OPTIONS,
    ROSE_COLORS, TEXT_FONT_OPTIONS, TIER_FLAVOR_LABELS, TOPPER_DECORATION_IDS, cakeColors, icingColors,
    giftBoxColor, isRose, isShapeTopper, roseColor } from "../contexts/Customization";
import { CAKE_TEXTURES } from "./cake/cakeTextures";
import { getCakePreviewImage } from "../utils/cakePreviewSnapshot";
import { candleSummary } from "../utils/cakeCustomization";
import { CustomCakeModal } from "./admin/CustomCakeModal";

const names = {
    ...Object.fromEntries(DECORATION_OPTIONS.map(({ id, label }) => [id, label])),
    birthday_topper1: "Birthday Topper 1", birthday_topper2: "Birthday Topper 2", wedding_topper: "Wedding Topper",
    happy_anniv_topper: "Happy Anniversary Topper", love_topper: "Love Topper", congrats_topper: "Congrats Topper",
    figurine: "Figurine", chocolate: "Chocolate", balls: "Balls", nuts: "Nuts", sprinkles: "Sprinkles", cherry: "Cherry",
};
const title = value => value?.replaceAll("_", " ").replace(/\b\w/g, c => c.toUpperCase());
const pesos = value => "₱" + Number(value).toFixed(2);
const paletteName = (palette, value) => Object.keys(palette).find(key => palette[key] === value);

export function CakeThumbnail({ design }) {
    const image = getCakePreviewImage(design);
    const [open, setOpen] = useState(false);
    return <>
        <button type="button" className="flex w-[4.5rem] shrink-0 flex-col items-center justify-center overflow-hidden rounded-xl border border-[#E6CCA2] bg-[#FCF8EE] text-[#884210] hover:bg-[#FBE8CB] sm:w-20"
            onClick={() => setOpen(true)}>
            {image ? <img src={image} className="h-12 w-full object-contain" alt="" /> : <Cake className="mt-2 size-8" />}
            <span className="flex items-center gap-1 py-1.5 text-xs font-bold"><Box size={14} />View 3D</span>
        </button>
        {open && createPortal(<CustomCakeModal isOpen customization={design} onClose={() => setOpen(false)} />, document.body)}
    </>;
}

export function CakeItemSummary({ design, showFinish = false }) {
    if (!design) return null;
    const style = design.topping_layout?._design ?? {};
    const colors = design.topping_layout?._tierColors;
    const color = colors?.customizeCakeColorPerTier ? "Per-tier colors"
        : colors && !colors.tiers?.some(t => t.cakeColorOverride) && !style.texture ? null
        : title(cakeColors.find(c => c.color === design.cake_color)?.name) || design.cake_color;
    return <div className="text-xs leading-5 text-[#6E473B] [overflow-wrap:anywhere] sm:text-sm">
        <p>{[title(design.shape), design.tier, design.size].filter(Boolean).join(" · ")}</p>
        {showFinish && <p className="text-stone-600">
            {[title(style.style || design.design_style || "simple"), title(style.theme), color,
                CAKE_TEXTURES[style.texture]?.label].filter(Boolean).join(" · ")}
        </p>}
    </div>;
}

function Color({ value }) {
    const name = !value ? "Default" : [...cakeColors, ...icingColors].find(c => c.color === value)?.name || INSCRIPTION_COLOR_OPTIONS.find(c => c.value === value)?.label;
    return <span className="inline-flex items-center gap-1 align-middle">
        <span className="size-3 shrink-0 rounded-full border border-black/20" style={{ backgroundColor: value || "#E5B869" }} />{title(name) || value}
    </span>;
}

function decorations(design, labels) {
    const layout = design.topping_layout ?? {};
    const saved = layout._decorations ?? {};
    const groups = new Map();
    function piece(asset, id, size, color, customLabel) {
        const transform = saved.transforms?.[id] ?? {};
        const { tier = 0, wall } = saved.placements?.[id] ?? {};
        const level = tier === 0 ? "Top Tier" : tier === labels.length - 1 ? "Bottom Tier" : "Tier " + (labels.length - tier);
        let location = level + (wall ? " wall" : "");
        if (asset === "numberCandle") location += " · Front";
        if (asset === "floral") location = transform.side || "Right";
        if (["nuts", "sprinkles"].includes(asset)) location = "Exposed tiers";
        if (isRose(asset)) color = paletteName(ROSE_COLORS, roseColor(asset, transform.color));
        if (isShapeTopper(asset) || asset === "giftbox") color = paletteName(GIFT_BOX_COLORS, giftBoxColor(transform.color));
        if (asset === "butterfly") color = saved.butterfly_colors?.[id] || "red";
        if (TOPPER_DECORATION_IDS.has(asset)) color = asset === "figurine" ? "Original texture" : saved.metals?.[asset] || "gold";
        if (isRose(asset) || isShapeTopper(asset)) size = transform.size || "small";
        if (["ball1", "butterfly"].includes(asset)) size = transform.size || "medium";
        const pose = asset === "oreo" && (tier || transform.orientation === "upright" ? "Stand Up" : "Lay Flat");
        const label = customLabel || names[asset] || title(asset);
        if (!groups.has(label)) groups.set(label, []);
        groups.get(label).push([location, title(size), color === "Original texture" ? color : title(color), pose].filter(Boolean).join(" · "));
    }
    const counts = new Map();
    for (const asset of saved.selected ?? []) {
        const n = counts.get(asset) || 0;
        piece(asset, n ? asset + "-" + n : asset);
        counts.set(asset, n + 1);
    }
    for (const candle of candleSummary(design)) {
        const id = candle.key === "candle_number" ? "numberCandle" : "candle";
        piece(id, id, layout[id]?.size || "small", candle.color === "white" ? "silver" : candle.color, candle.label);
    }
    for (const key of ["chocolate", "cherry"]) {
        if (design["has_" + key]) [layout[key] || {}].flat().forEach((item, i) =>
            piece(key, key + "-" + i, key === "chocolate" ? item.size || "small" : undefined));
    }
    if (design.has_balls) for (const id of BALL_IDS) {
        if (id === "balls" || layout[id]) piece("balls", id, layout[id]?.size || "small");
    }
    for (const key of ["nuts", "sprinkles"]) if (design["has_" + key]) piece(key, key);
    return [...groups];
}

export default function CustomCakeDetails({ design, quantity = 1 }) {
    const layout = design.topping_layout ?? {};
    const style = layout._design ?? {};
    const text = layout.inscription ?? {};
    const count = CAKE_SIZES.findIndex(row => row.tier === design.tier) + 1 || 1;
    const labels = TIER_FLAVOR_LABELS[count];
    const items = decorations(design, labels);
    const sizes = design.size?.match(/\d+x\d+/g);
    const perTier = sizes?.length === count ? (count > 2 ? sizes.reverse() : sizes) : null;
    const colors = layout._tierColors;
    const font = TEXT_FONT_OPTIONS.find(f => f.value === design.text_font)?.label || design.text_font || "Cursive";
    const placement = text.surface === "side" && design.shape !== "heart"
        ? (labels[Math.min(text.tier || 0, count - 1)] + (design.shape === "rectangle" ? " · Front" : " · Side")) : "Top";
    return <div className="mt-3 min-w-0 space-y-2 rounded-xl border border-[#F3E5D0] bg-[#FFFBF4] p-3 text-xs leading-relaxed text-[#6E473B] [overflow-wrap:anywhere]">
        <p className="font-bold">{title(design.shape)} · {design.tier} · {design.size}</p>
        <p>Design style · {title(style.style || design.design_style || "simple")}{style.theme && " · " + title(style.theme)}</p>
        <p>Cake color · <Color value={colors && !colors.tiers?.some(t => t.cakeColorOverride) && !style.texture ? null : design.cake_color} /></p>
        <p>Exterior texture · {CAKE_TEXTURES[style.texture]?.label || "Default"}</p>
        {design.icing_color && <p>Icing · <Color value={design.icing_color} /></p>}
        <section><h4 className="font-bold">Tier flavor layout</h4>
            {labels.map((label, i) => <p key={label}>{label}{perTier && " · " + perTier[i]} · {design.tier_flavors?.[label] || design.flavor}
                {colors?.customizeCakeColorPerTier && <> · <Color value={colors.tiers?.[i]?.cakeColorOverride ?? design.cake_color} /></>}</p>)}
        </section>
        <p><strong>Cake message</strong> · {design.inscription_text ? <>“{design.inscription_text}” · {font} · {text.textSize ?? 70}% · <Color value={design.inscription_color} /> · {placement}</> : "None"}</p>
        <section><h4 className="font-bold">Decorations</h4>
            {!items.length && "None"}
            {items.map(([name, pieces]) => <div key={name} className="mt-1">
                <span className="font-semibold">{name} × {pieces.length}</span>
                {pieces.map((piece, i) => <p key={i}>{pieces.length > 1 && (i + 1) + ". "}{piece}</p>)}
            </div>)}
        </section>
        {design.price_breakdown && <details className="border-t border-[#ECD9B4] pt-2 tabular-nums">
            <summary className="cursor-pointer font-bold">Price breakdown · {pesos(design.price * quantity)}</summary>
            {design.price_breakdown.map(line => <p key={line.key} className="mt-1 flex justify-between gap-2">
                <span>{line.section} · {line.label}{line.quantity > 1 && " × " + line.quantity}</span><span>{pesos(line.amount)}</span>
            </p>)}
            <p className="mt-2 font-semibold">{pesos(design.price)} × {quantity} = {pesos(design.price * quantity)}</p>
        </details>}
    </div>;
}
