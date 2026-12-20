import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, useDraggable, useSensor, useSensors } from "@dnd-kit/core";
import { Check, ChevronDown, Minus, Plus, Sparkles } from "lucide-react";
import { BUTTERFLY_COLORS, GIFT_BOX_COLORS, giftBoxColor, isRose, isShapeTopper, ROSE_COLORS,
    roseColor, TOPPER_DECORATION_IDS, TOPPING_SIZES, useCustomization } from "../../contexts/Customization";
import { normalizeChocolateRotation } from "../../utils/chocolateRotation";
import { useToppingDragMarker, useToppingDragStore } from "../ToppingDragControls";

const codes = {
    birthday_topper1: "BT1", birthday_topper2: "BT2", wedding_topper: "WT", happy_anniv_topper: "AT",
    love_topper: "LT", congrats_topper: "CT", figurine: "F", ginko_leaf: "GL", cute_flower: "WF",
    heart_topper: "HT", star_topper: "ST", floral: "FL",
    giftbox: "G", mini_liquor: "L", hershey_kisses: "K", ribbon: "BR", oreo: "OR-", flower1: "R1-",
    flower2: "R2-", butterfly: "BF", ball1: "GB", chocolate: "C", cherry: "CH", balls: "B", candle: "SC", numberCandle: "NC",
};
const typeColors = {
    ginko_leaf: "#D4AF37", cute_flower: "#FFFFFF", mini_liquor: "#946239", hershey_kisses: "#693724",
    ribbon: "#DC1924", oreo: "#301F1B", ball1: "#D4AF37", floral: "#9E5B74",
};
const metals = { gold: "#D4AF37", silver: "#C0C0C0" };
const inputStyle = "h-10 w-14 rounded-lg border border-[#E6CCA2] bg-[#FFFDF9] text-center text-sm font-bold";
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#853B0B]";

function tierLabel(index, count) {
    if (!index) return "Top tier";
    if (index === count - 1) return "Bottom tier";
    return count === 3 ? "Middle tier" : `Tier ${count - index}`;
}

function Badge({ piece }) {
    return <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#E6CCA2] bg-white px-1.5 py-1 text-[11px] font-bold leading-none text-[#512E20]">
        <span aria-hidden="true" className="size-2.5 rounded-full border border-black/20" style={{ backgroundColor: piece.color }} />
        {piece.code}
    </span>;
}

// Keep the anchor on the cake. Only the label moves when pieces sit close together.
function mapLabels(pieces, positions) {
    const labels = [];
    for (const piece of pieces) {
        const point = positions.get(piece.id);
        if (!point) continue;
        const x = Math.min(96, Math.max(4, point.x));
        let best = { x, y: point.y };
        let distance = Infinity;
        for (let row = -6; row <= 6; row++) {
            for (let col = -2; col <= 2; col++) {
                const left = x + col * 34, top = point.y + row * 18;
                const d = Math.hypot(col * 34, row * 18);
                if (d >= distance || left < 4 || left > 96 || top < 0 || top > 100) continue;
                if (labels.some(p => Math.abs(p.x - left) < 33 && Math.abs(p.y - top) < 17)) continue;
                best = { x: left, y: top };
                distance = d;
            }
        }
        labels.push({ piece, point, ...best });
    }
    return labels;
}

function Marker({ piece, x, y, active, select }) {
    const locked = piece.id === "floral";
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: piece.id, disabled: locked });
    if (locked) return <button type="button" aria-pressed={active} onClick={() => select(piece.id)}
        className={`absolute z-10 grid -translate-y-1/2 cursor-pointer justify-items-center rounded-lg bg-white/95 p-1 text-[10px] shadow-sm ${focus}`}
        style={{ [x < 50 ? "left" : "right"]: "-6%", top: y + "%" }}>
        <Badge piece={piece} />
        {piece.summary}
    </button>;
    return <button ref={setNodeRef} type="button" {...attributes} {...listeners}
        aria-label={`Move ${piece.label}, ${piece.code}`} aria-pressed={active}
        onClick={() => select(piece.id)}
        className={`absolute flex min-h-7 -translate-x-1/2 -translate-y-1/2 touch-none items-center rounded-full focus-visible:z-20 ${focus}
            ${isDragging ? "cursor-grabbing" : "cursor-grab"} ${active ? "z-10 ring-2 ring-[#A84E0E]" : "hover:z-10"}`}
        style={{ left: x + "%", top: y + "%" }}>
        <Badge piece={piece} />
    </button>;
}

function PlacementMap({ pieces, onSelectPiece }) {
    const { form, activeDecoration } = useCustomization();
    const store = useToppingDragStore();
    const board = useRef(null);
    const start = useRef(null);
    const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 100, tolerance: 8 } }), useSensor(KeyboardSensor));
    const positions = useSyncExternalStore(store.subscribe, store.getPositions, store.getPositions);
    const labels = mapLabels([...pieces].sort((a, b) => Number(b.id === "floral") - Number(a.id === "floral")), positions);
    const rings = labels[0]?.point.rings || [];
    function move({ active, delta }) {
        if (!start.current || !board.current) return;
        store.controller?.moveMarker(active.id, start.current.x + 100 * delta.x / board.current.clientWidth,
            start.current.y + 100 * delta.y / board.current.clientHeight);
    }
    return <div className="rounded-xl border border-[#ECD9B4] bg-[#FFFDF9] p-3">
        <div className="flex items-center justify-between gap-2">
            <h5 className="text-sm font-bold text-[#6E473B]">Placement map</h5>
            <span className="rounded-full bg-[#FDF6E2] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#A05A2C]">
                {pieces.length} {pieces.length === 1 ? "piece" : "pieces"}
            </span>
        </div>
        <p className="mt-1 font-normal leading-relaxed text-[#7E574C]">
            Drag a marker to move a piece. Single Candle stays on top. Number Candle stays on the front half of each tier.
        </p>
        <DndContext sensors={sensors}
            onDragStart={({ active }) => {
                start.current = store.get(active.id);
                onSelectPiece(active.id, false);
            }}
            onDragMove={move}
            onDragEnd={event => { move(event); store.controller?.end(); start.current = null; }}
            onDragCancel={() => { store.controller?.cancel(); start.current = null; }}>
            <div className="mx-5 my-4">
                <div ref={board} className="relative mx-auto aspect-square max-w-52">
                    {rings.map(({ width, height }, i) => <div key={i} aria-hidden="true"
                        className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 border ${form === 1 ? "rounded-full" : "rounded-xl"}`}
                        style={{ width: width + "%", height: height + "%", borderColor: rimColors[i],
                            backgroundColor: rimColors[i] + "18", zIndex: rings.length - i }} />)}
                    <div className="absolute inset-0 z-[5]">
                        <svg aria-hidden="true" className="pointer-events-none absolute size-full overflow-visible" viewBox="0 0 100 100">
                            {labels.map(({ piece, point, x, y }) => <g key={piece.id}>
                                <line x1={point.x} y1={point.y} x2={x} y2={y} stroke="#804723" strokeWidth=".6" />
                                <circle cx={point.x} cy={point.y} r="2.1" fill={piece.color} stroke="white" strokeWidth=".6" />
                            </g>)}
                        </svg>
                        {labels.map(({ piece, x, y }) => <Marker key={piece.id} piece={piece} x={x} y={y}
                            active={activeDecoration === piece.id} select={id => onSelectPiece(id, true)} />)}
                    </div>
                </div>
            </div>
        </DndContext>
        <div className="border-t border-[#ECD9B4]/80 pt-2.5">
            <h6 className="text-[11px] font-bold text-[#A05A2C]">Legend</h6>
            <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-medium text-[#6E473B]">
                {rings.map((_, i) => <li key={i} className="flex items-center gap-1">
                    <span className={`size-3 border-2 ${form === 1 ? "rounded-full" : "rounded-sm"}`} style={{ borderColor: rimColors[i] }} />
                    {tierLabel(i, rings.length)}
                </li>)}
            </ul>
        </div>
        <div className="mt-2.5 border-t border-[#ECD9B4]/80 pt-2.5">
            <h6 className="text-[11px] font-bold text-[#A05A2C]">Quick select</h6>
            <div className="mt-1.5 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin]">
                {pieces.map(piece => <button key={piece.id} type="button" aria-pressed={activeDecoration === piece.id}
                    onClick={() => onSelectPiece(piece.id, true)}
                    className={`flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-[#ECD9B4] bg-white px-2 py-1 text-left text-[11px] font-semibold text-[#512E20] transition-colors hover:bg-[#FDF6E2] aria-pressed:border-[#A84E0E] aria-pressed:bg-[#FAE4CA] ${focus}`}>
                    <Badge piece={piece} />
                    <span>{piece.label}</span>
                </button>)}
            </div>
        </div>
    </div>;
}

const rimColors = ["#8B431F", "#AF743D", "#986448", "#7E574C"];

function Choices({ label, options, selected, change }) {
    return <div role="group" aria-label={label} className={`grid w-full min-w-0 gap-1 rounded-lg border border-[#ECD9B4] bg-[#FDF6E2] p-1 ${options.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
        {options.map(option => <button key={option} type="button" aria-pressed={selected === option}
            onClick={() => change(option)}
            className={`min-h-9 min-w-0 rounded-md text-[11px] font-bold hover:bg-white aria-pressed:bg-[#A84E0E] aria-pressed:text-white ${focus} ${options.length === 3 ? "uppercase" : "capitalize"}`}>
            {option}
        </button>)}
    </div>;
}

function NumberCandleControls() {
    const { candleNumber, setCandleNumber } = useCustomization();
    return <>
        <div className="flex flex-wrap items-center justify-between gap-1">
            <label htmlFor="candle-number">Candle number</label>
            <div className="flex items-center gap-1">
                <button type="button" aria-label="Decrease candle number" disabled={candleNumber <= 1}
                    className="grid size-8 place-items-center rounded-lg bg-[#FDF6E2] disabled:opacity-40" onClick={() => setCandleNumber(candleNumber - 1)}><Minus size={15} /></button>
                <input type="number" id="candle-number" min="1" max="100" className={inputStyle} value={candleNumber}
                    onChange={e => setCandleNumber(Math.min(100, Math.max(1, Math.trunc(Number(e.target.value)))))} />
                <button type="button" aria-label="Increase candle number" disabled={candleNumber >= 100}
                    className="grid size-8 place-items-center rounded-lg bg-[#FDF6E2] disabled:opacity-40" onClick={() => setCandleNumber(candleNumber + 1)}><Plus size={15} /></button>
            </div>
        </div>
        <input type="range" aria-label="Candle number slider" min="1" max="100" value={candleNumber}
            className="w-full accent-[#A84E0E]" onChange={e => setCandleNumber(Number(e.target.value))} />
        <div className="flex justify-between text-[10px]">{[1, 25, 50, 75, 100].map(n => <span key={n}>{n}</span>)}</div>
    </>;
}

function pieceInfo(state, group, id, index) {
    const { asset, label, max } = group;
    const transform = state.decorationTransforms[id];
    const rose = isRose(asset);
    const shapeTopper = isShapeTopper(asset);
    const giftPalette = asset === "giftbox" || shapeTopper;
    const layout = asset === "chocolate" ? state.chocolateLayouts[index] : state.toppingLayout[id];
    const sizes = rose || shapeTopper || asset === "ball1" || asset === "butterfly" ? ["small", "medium"]
        : ["candle", "numberCandle", "chocolate", "balls"].includes(asset) ? Object.keys(TOPPING_SIZES) : null;
    const size = sizes?.length === 2 ? transform?.size ?? (rose || shapeTopper ? "small" : "medium") : sizes && layout?.size;
    const palette = rose ? ROSE_COLORS : giftPalette ? GIFT_BOX_COLORS
        : asset === "butterfly" ? BUTTERFLY_COLORS : null;
    const metal = asset === "candle" ? state.candleMetal
        : asset === "numberCandle" ? layout.color === "gold" ? "gold" : "silver"
        : asset !== "figurine" && TOPPER_DECORATION_IDS.has(asset) ? state.decorationMetals[asset] || "gold" : null;
    const color = rose ? roseColor(asset, transform?.color)
        : giftPalette ? giftBoxColor(transform?.color)
        : asset === "butterfly" ? BUTTERFLY_COLORS[state.butterflyColors[id] || "red"]
        : metals[metal] || typeColors[asset] || group.color;
    const colorName = palette ? Object.keys(palette).find(name => palette[name] === color) : metal;
    const summary = asset === "floral" ? `Locked · ${state.floralSide}` : [size, colorName, asset === "numberCandle" && "#" + state.candleNumber]
        .filter(Boolean).join(" · ") || "Fixed size";
    return { id, asset, index, sizes, size, palette, color, metal, summary, layout,
        code: codes[asset] + (max ? String(index + 1) : ""),
        label: rose || shapeTopper ? `${label} · Piece ${index + 1}` : max ? `${label} ${index + 1}` : label };
}

function PieceControls({ piece, tier }) {
    const { id, asset, index, label, sizes, size, palette, color, metal, layout } = piece;
    const { decorationTransforms, setDecorationTransform, setButterflyColor,
        setCandleColor, setDecorationMetal, setToppingSize, setChocolateRotation } = useCustomization();
    return <div className="grid min-w-0 grid-cols-1 gap-2.5">
        {asset === "numberCandle" && <NumberCandleControls />}
        {asset === "oreo" && (tier === 0 ? <>
            <span>Orientation</span>
            <Choices label={label + " orientation"} options={["Lay Flat", "Stand Up"]}
                selected={decorationTransforms[id]?.orientation === "upright" ? "Stand Up" : "Lay Flat"}
                change={value => setDecorationTransform(id, { orientation: value === "Stand Up" ? "upright" : "flat" })} />
        </> : <p>Stand Up. Change orientation on the top tier only.</p>)}
        {metal && <>
            <span>{asset === "candle" || asset === "numberCandle" ? "Candle" : "Topper"} color</span>
            <Choices label={label + " color"} options={["gold", "silver"]} selected={metal}
                change={value => asset === "candle" || asset === "numberCandle" ? setCandleColor(value, id) : setDecorationMetal(id, value)} />
        </>}
        {sizes && <>
            <span>Size</span>
            <Choices label={label + " size"} options={sizes} selected={size}
                change={value => sizes.length === 2 ? setDecorationTransform(id, { size: value }) : setToppingSize(id, value)} />
        </>}
        {palette && <fieldset className="min-w-0">
            <legend className="mb-1">Color</legend>
            <div className="grid gap-1" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(40px,1fr))" }}>
                {Object.entries(palette).map(([name, value]) => (
                    <label key={name} className={`flex cursor-pointer flex-col items-center gap-1 rounded-lg border py-1.5 text-[11px] capitalize focus-within:ring-2 focus-within:ring-[#A84E0E] ${color === value ? "border-[#C05A11] bg-[#FDF6E2]" : "border-transparent"}`}>
                        <input type="radio" name={asset + "_color-" + index} value={value} className="sr-only"
                            checked={color === value} onChange={() => asset === "butterfly" ? setButterflyColor(id, name) : setDecorationTransform(id, { color: value })} />
                        <span aria-hidden="true" className="grid size-6 place-items-center rounded-full border border-black/15" style={{ backgroundColor: value }}>
                            {color === value && <Check size={15} strokeWidth={3} color={["yellow","white","pink"].includes(name.toLowerCase()) ? "#111111" : "white"} />}
                        </span>
                        {name}
                    </label>
                ))}
            </div>
        </fieldset>}
        {asset === "chocolate" && <fieldset className="grid min-w-0 gap-2">
            <legend className="mb-1">{label} rotation</legend>
            {["x", "y"].map(axis => {
                const degrees = normalizeChocolateRotation(layout.rotation)[axis];
                return <label key={axis} className="grid min-w-0 gap-1">
                    <span className="flex justify-between">{axis.toUpperCase()} axis <output className="tabular-nums">{degrees}°</output></span>
                    <input type="range" aria-label={label + " " + axis.toUpperCase() + " rotation"} min="0" max="360" step="5"
                        value={degrees} onChange={event => setChocolateRotation(index, axis, event.target.value)}
                        className="w-full min-w-0 cursor-pointer accent-[#A84E0E]" />
                </label>;
            })}
        </fieldset>}
    </div>;
}

function QuantityInput({ asset, label, value, max, onChange }) {
    return <label className="flex shrink-0 items-center gap-2 text-xs font-semibold text-[#6E473B]" onClick={event => event.stopPropagation()}>
        Quantity
        <input type="number" aria-label={asset === "chocolate" ? "Number of chocolates" : asset === "cherry" ? "Number of cherries" : label + " quantity"}
            min="1" max={max} step="1" value={value} className={inputStyle}
            onChange={event => onChange(event.target.value)} />
    </label>;
}

function PieceRow({ piece }) {
    const { id, label, sizes, palette, metal } = piece;
    const { activeDecoration, setActiveDecoration } = useCustomization();
    const marker = useToppingDragMarker(id);
    const selected = activeDecoration === id;
    const adjustable = !!(sizes || palette || metal || piece.asset === "oreo");
    const location = marker ? tierLabel(marker.tier, marker.rings.length) + (marker.wall ? " wall" : "") : "Loading";
    return <div data-decoration-piece={id} className={`scroll-mt-16 scroll-mb-24 lg:scroll-mt-24 lg:scroll-mb-6 min-w-0 rounded-lg border ${selected ? "border-[#C05A11] bg-[#FFF8EE]" : "border-[#ECD9B4] bg-[#FFFDF9]"}`}>
        <button type="button" aria-pressed={selected} aria-expanded={adjustable ? selected : undefined}
            onClick={() => setActiveDecoration(selected ? null : id)}
            className={`block w-full cursor-pointer rounded-lg p-2 text-left ${focus}`}>
            <span className="flex items-center gap-1.5">
                <Badge piece={piece} />
                <span className="min-w-0 flex-1 font-bold">{label}</span>
                {adjustable && <ChevronDown aria-hidden="true" size={15} className={`shrink-0 transition-transform ${selected ? "rotate-180" : ""}`} />}
            </span>
            <span className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px]">
                <span className="rounded-full bg-[#F8EBD8] px-2 py-0.5">{location}</span>
                {piece.summary && <span className="rounded-full bg-[#F5EFE8] px-2 py-0.5 capitalize">{piece.summary}</span>}
                {selected && <span className="rounded-full bg-[#A84E0E] px-2 py-0.5 text-white">Selected</span>}
            </span>
        </button>
        {selected && adjustable && <div className="px-2.5 pb-3 pt-1">
            <PieceControls piece={piece} tier={marker?.tier} />
        </div>}
    </div>;
}

function SinglePieceCard({ group, piece, expanded, onToggle }) {
    const { asset, label, max, change } = group;
    const { activeDecoration, floralSide, chooseFloralSide } = useCustomization();
    const marker = useToppingDragMarker(piece.id);
    const selected = activeDecoration === piece.id;
    const adjustable = !!(piece.sizes || piece.palette || piece.metal || asset === "oreo");
    const location = asset === "floral" ? "All tiers" : marker ? tierLabel(marker.tier, marker.rings.length) + (marker.wall ? " wall" : "") : "Loading";
    return <section data-decoration-card={asset} data-decoration-piece={piece.id} aria-label={label}
        className={`scroll-mt-16 scroll-mb-24 lg:scroll-mt-24 lg:scroll-mb-6 min-w-0 rounded-xl border transition-colors ${selected ? "border-[#C05A11] bg-[#FFF8EE]" : "border-[#E6CCA2] bg-white"}`}>
        <button type="button" aria-expanded={expanded} onClick={onToggle}
            className={`block w-full cursor-pointer rounded-xl p-3 text-left ${focus}`}>
            <span className="flex items-center gap-2">
                <Badge piece={piece} />
                <span className="min-w-0 flex-1 text-sm font-bold text-[#6E473B]">{label}</span>
                {selected && <span className="rounded-full bg-[#A84E0E] px-2 py-0.5 text-[10px] font-bold text-white">Selected</span>}
                <ChevronDown aria-hidden="true" size={16} className={`shrink-0 text-[#A05A2C] transition-transform ${expanded ? "rotate-180" : ""}`} />
            </span>
            <span className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                <span className="rounded-full bg-[#F8EBD8] px-2 py-0.5 text-[#6E473B]">{location}</span>
                {piece.summary && <span className="rounded-full bg-[#F5EFE8] px-2 py-0.5 capitalize text-[#6E473B]">{piece.summary}</span>}
            </span>
        </button>
        {expanded && <div className="grid min-w-0 grid-cols-1 gap-2.5 border-t border-[#ECD9B4]/80 px-3 pb-3 pt-2.5">
            {max && <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#6E473B]">Count (max {max})</span>
                <QuantityInput asset={asset} label={label} value={group.ids.length} max={max} onChange={change} />
            </div>}
            {asset === "floral" ? <Choices label="Floral placement" options={["Left", "Right"]}
                selected={floralSide} change={side => { if (side !== floralSide) chooseFloralSide(side); }} />
                : adjustable ? <PieceControls piece={piece} tier={marker?.tier} />
                : !max && <p className="font-normal text-[#7E574C]">Drag this piece on the cake or placement map to move it.</p>}
        </div>}
    </section>;
}

function MultiPieceCard({ group, groupPieces, expanded, onToggle }) {
    const { asset, label, ids, max, change } = group;
    const { activeDecoration } = useCustomization();
    const hasSelected = ids.includes(activeDecoration);
    const previewPiece = { ...groupPieces[0], code: codes[asset].replace(/-$/, "") };
    return <section data-decoration-card={asset} aria-label={label}
        className={`scroll-mt-16 scroll-mb-24 lg:scroll-mt-24 lg:scroll-mb-6 min-w-0 rounded-xl border transition-colors ${hasSelected ? "border-[#C05A11] bg-[#FFF8EE]" : "border-[#E6CCA2] bg-white"}`}>
        <div className="flex items-center gap-2 p-2.5">
            <button type="button" aria-expanded={expanded} onClick={onToggle}
                className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg p-0.5 text-left ${focus}`}>
                <Badge piece={previewPiece} />
                <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-[#6E473B]">{label}</span>
                        <span className="rounded-full bg-[#F8EBD8] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#A05A2C]">×{ids.length}</span>
                        {hasSelected && <span className="rounded-full bg-[#A84E0E] px-1.5 py-0.5 text-[10px] font-bold text-white">Active</span>}
                    </span>
                </span>
                <ChevronDown aria-hidden="true" size={16} className={`shrink-0 text-[#A05A2C] transition-transform ${expanded ? "rotate-180" : ""}`} />
            </button>
        </div>
        {expanded && <div className="grid min-w-0 grid-cols-1 gap-2 border-t border-[#ECD9B4]/80 px-2.5 pb-2.5 pt-2.5">
            {max && <div className="flex items-center justify-between gap-2 px-0.5">
                <span className="text-xs font-semibold text-[#6E473B]">Pieces (max {max})</span>
                <QuantityInput asset={asset} label={label} value={ids.length} max={max} onChange={change} />
            </div>}
            {groupPieces.map(piece => <PieceRow key={piece.id} piece={piece} />)}
        </div>}
    </section>;
}

function ScatterCard({ group, expanded, onToggle }) {
    const { asset, label, color } = group;
    const isCream = asset === "strawberry_cream";
    const { activeDecoration } = useCustomization();
    return <section data-decoration-card={asset} aria-label={label}
        className={`scroll-mt-16 scroll-mb-24 lg:scroll-mt-24 lg:scroll-mb-6 min-w-0 rounded-xl border ${activeDecoration === asset ? "border-[#C05A11] bg-[#FFF8EE]" : "border-[#E6CCA2] bg-white"}`}>
        <button type="button" aria-expanded={expanded} onClick={onToggle}
            className={`flex w-full cursor-pointer items-center gap-2 rounded-xl p-3 text-left ${focus}`}>
            <span aria-hidden="true" className="size-3 shrink-0 rounded-full border border-black/15" style={{ backgroundColor: color || "#C05A11" }} />
            <span className="min-w-0 flex-1 text-sm font-bold text-[#6E473B]">{label}</span>
            <span className="rounded-full bg-[#F8EBD8] px-2 py-0.5 text-[11px] font-medium text-[#6E473B]">
                {isCream ? "Top tier" : "Exposed tiers"}
            </span>
            <ChevronDown aria-hidden="true" size={16} className={`shrink-0 text-[#A05A2C] transition-transform ${expanded ? "rotate-180" : ""}`} />
        </button>
        {expanded && <p className="border-t border-[#ECD9B4]/80 px-3 pb-3 pt-2.5 font-normal text-[#7E574C]">
            {isCream ? "Covers the top tier. Includes pistachios." : "Scattered across the exposed tiers."}
        </p>}
    </section>;
}

export default function CustomizedDecorations({ groups, onBrowseDecorations, scrollTarget, onScrollTarget }) {
    const state = useCustomization();
    const containerRef = useRef(null);
    const pieces = groups.flatMap(group => codes[group.asset]
        ? group.ids.map((id, i) => pieceInfo(state, group, id, i)) : []);
    const activeAsset = groups.find(group => group.ids.includes(state.activeDecoration))?.asset;
    const [expandedAsset, setExpandedAsset] = useState(activeAsset || groups[0]?.asset);

    // A 3D click can select the same piece again after its card was collapsed.
    useLayoutEffect(() => {
        if (activeAsset) setExpandedAsset(activeAsset);
    }, [activeAsset, scrollTarget]);

    useEffect(() => {
        const target = scrollTarget;
        if (!target) return;
        const frame = requestAnimationFrame(() => {
            const root = containerRef.current;
            const node = root?.querySelector(`[data-decoration-piece="${target.id}"]`)
                || root?.querySelector(`[data-decoration-card="${target.id}"]`);
            const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            node?.querySelector("button")?.focus({ preventScroll: true });
            node?.scrollIntoView({ behavior: reduceMotion ? "instant" : "smooth", block: "start" });
        });
        return () => cancelAnimationFrame(frame);
    }, [scrollTarget]);

    const handleSelectPiece = (id, shouldScroll) => {
        state.setActiveDecoration(id);
        setExpandedAsset(pieces.find(piece => piece.id === id)?.asset);
        if (shouldScroll) onScrollTarget({ id });
    };

    const toggleAsset = (asset, selectId) => {
        const opening = expandedAsset !== asset;
        setExpandedAsset(opening ? asset : null);
        if (opening && selectId) state.setActiveDecoration(selectId);
    };

    if (!groups.length) {
        return <div className="mt-1 flex flex-col items-center rounded-xl border border-dashed border-[#E6CCA2] bg-[#FFFDF9] px-4 py-8 text-center">
            <span aria-hidden="true" className="grid size-11 place-items-center rounded-full bg-[#FAE4CA]/70 text-[#A84E0E]">
                <Sparkles size={20} />
            </span>
            <p className="mt-3 text-sm font-bold text-[#6E473B]">No decorations selected yet</p>
            <p className="mt-1 max-w-[260px] text-xs leading-relaxed text-[#7E574C]">
                Turn on toppers, flowers, or toppings to customize their details and move them on the map.
            </p>
            {onBrowseDecorations && <button type="button" onClick={onBrowseDecorations}
                className={`mt-4 inline-flex cursor-pointer items-center justify-center rounded-xl bg-[#C05A11] px-4 py-2 text-xs font-bold text-white shadow-sm transition-colors hover:bg-[#A84E0E] active:scale-95 ${focus}`}>
                Browse Decorations
            </button>}
        </div>;
    }

    return <div ref={containerRef} className="grid min-w-0 grid-cols-1 gap-3.5 text-xs font-semibold text-[#6E473B]">
        {!!pieces.length && <PlacementMap pieces={pieces} onSelectPiece={handleSelectPiece} />}
        <div className="grid min-w-0 grid-cols-1 gap-2">
            <h5 className="text-xs font-bold text-[#A05A2C]">Active decoration controls</h5>
            {groups.map(group => {
                const { asset } = group;
                const expanded = expandedAsset === asset;
                if (!codes[asset]) {
                    return <ScatterCard key={asset} group={group} expanded={expanded} onToggle={() => toggleAsset(asset, asset)} />;
                }
                const groupPieces = pieces.filter(piece => piece.asset === asset);
                if (groupPieces.length === 1) {
                    return <SinglePieceCard key={asset} group={group} piece={groupPieces[0]} expanded={expanded}
                        onToggle={() => toggleAsset(asset, groupPieces[0].id)} />;
                }
                return <MultiPieceCard key={asset} group={group} groupPieces={groupPieces} expanded={expanded}
                    onToggle={() => toggleAsset(asset, group.ids.includes(state.activeDecoration) ? state.activeDecoration : group.ids[0])} />;
            })}
        </div>
    </div>;
}
