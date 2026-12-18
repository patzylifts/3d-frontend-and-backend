import { useRef, useSyncExternalStore } from "react";
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, useDraggable, useSensor, useSensors } from "@dnd-kit/core";
import { Check, ChevronDown, Minus, Plus } from "lucide-react";
import { BALL_IDS, BUTTERFLY_COLORS, GIFT_BOX_COLORS, giftBoxColor, isRose, isShapeTopper, ROSE_COLORS,
    roseColor, TOPPER_DECORATION_IDS, TOPPING_OPTIONS, TOPPING_SIZES, useCustomization } from "../../contexts/Customization";
import { normalizeChocolateRotation } from "../../utils/chocolateRotation";
import { useToppingDragMarker, useToppingDragStore } from "../ToppingDragControls";

const codes = {
    birthday_topper1: "BT1", birthday_topper2: "BT2", wedding_topper: "WT", happy_anniv_topper: "AT",
    love_topper: "LT", congrats_topper: "CT", figurine: "F", ginko_leaf: "GL", cute_flower: "WF",
    heart_topper: "HT", star_topper: "ST",
    giftbox: "G", mini_liquor: "L", hershey_kisses: "K", ribbon: "BR", oreo: "O", flower1: "R1-",
    flower2: "R2-", butterfly: "BF", ball1: "GB", chocolate: "C", cherry: "CH", balls: "B", candle: "CA",
};
const typeColors = {
    ginko_leaf: "#D4AF37", cute_flower: "#FFFFFF", mini_liquor: "#946239", hershey_kisses: "#693724",
    ribbon: "#DC1924", oreo: "#301F1B", ball1: "#D4AF37",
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
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: piece.id });
    return <button ref={setNodeRef} type="button" {...attributes} {...listeners}
        aria-label={`Move ${piece.label}, ${piece.code}`} aria-pressed={active}
        onClick={() => select(piece.id)}
        className={`absolute flex min-h-7 -translate-x-1/2 -translate-y-1/2 touch-none items-center rounded-full focus-visible:z-20 ${focus}
            ${isDragging ? "cursor-grabbing" : "cursor-grab"} ${active ? "z-10 ring-2 ring-[#A84E0E]" : "hover:z-10"}`}
        style={{ left: x + "%", top: y + "%" }}>
        <Badge piece={piece} />
    </button>;
}

function PlacementMap({ pieces }) {
    const { form, activeDecoration, setActiveDecoration } = useCustomization();
    const store = useToppingDragStore();
    const board = useRef(null);
    const start = useRef(null);
    const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 100, tolerance: 8 } }), useSensor(KeyboardSensor));
    const positions = useSyncExternalStore(store.subscribe, store.getPositions, store.getPositions);
    const labels = mapLabels(pieces, positions);
    const rings = labels[0]?.point.rings || [];
    function move({ active, delta }) {
        if (!start.current || !board.current) return;
        store.controller?.moveMarker(active.id, start.current.x + 100 * delta.x / board.current.clientWidth,
            start.current.y + 100 * delta.y / board.current.clientHeight);
    }
    return <div className="rounded-xl border border-[#ECD9B4] bg-[#FFFDF9] p-3">
        <h5 className="font-bold">Placement map</h5>
        <p className="mt-1 font-normal leading-relaxed">Drag a marker to move its piece. Toppers and candles stay on top. For a wall placement, drag the rose in 3D.</p>
        <DndContext sensors={sensors}
            onDragStart={({ active }) => {
                start.current = store.get(active.id);
                setActiveDecoration(active.id);
            }}
            onDragMove={move}
            onDragEnd={event => { move(event); store.controller?.end(); start.current = null; }}
            onDragCancel={() => { store.controller?.cancel(); start.current = null; }}>
            <div className="mx-5 my-5">
                <div ref={board} className="relative mx-auto aspect-square max-w-56">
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
                            active={activeDecoration === piece.id} select={setActiveDecoration} />)}
                    </div>
                </div>
            </div>
        </DndContext>
        <h6 className="font-bold">Legend</h6>
        <ul className="my-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
            {rings.map((_, i) => <li key={i} className="flex items-center gap-1">
                <span className={`size-3 border-2 ${form === 1 ? "rounded-full" : "rounded-sm"}`} style={{ borderColor: rimColors[i] }} />
                {tierLabel(i, rings.length)}
            </li>)}
        </ul>
        <div className="flex flex-wrap gap-x-2 gap-y-1">
            {pieces.map(piece => <button key={piece.id} type="button" aria-pressed={activeDecoration === piece.id}
                onClick={() => setActiveDecoration(piece.id)}
                className={`flex min-h-8 items-center gap-1 rounded-md px-1 text-left text-[11px] hover:bg-[#FDF6E2] aria-pressed:bg-[#FAE4CA] ${focus}`}>
                <Badge piece={piece} />{piece.label}
            </button>)}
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

function CandleControls() {
    const { candleMode, setCandleMode, candleNumber, setCandleNumber } = useCustomization();
    return <>
        <span>Candle style</span>
        <Choices label="Candle style" options={["single", "number"]} selected={candleMode === "number" ? "number" : "single"}
            change={value => setCandleMode(value === "single" ? "gold" : value)} />
        {candleMode === "number" && <>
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
        </>}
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
        : ["candle", "chocolate", "balls"].includes(asset) ? Object.keys(TOPPING_SIZES) : null;
    const size = sizes?.length === 2 ? transform?.size ?? (rose || shapeTopper ? "small" : "medium") : sizes && layout?.size;
    const palette = rose ? ROSE_COLORS : giftPalette ? GIFT_BOX_COLORS
        : asset === "butterfly" ? BUTTERFLY_COLORS : null;
    const metal = asset === "candle" ? state.candleMetal
        : TOPPER_DECORATION_IDS.has(asset) ? state.decorationMetals[asset] || "gold" : null;
    const color = rose ? roseColor(asset, transform?.color)
        : giftPalette ? giftBoxColor(transform?.color)
        : asset === "butterfly" ? BUTTERFLY_COLORS[state.butterflyColors[id] || "red"]
        : metals[metal] || typeColors[asset] || group.color;
    const colorName = palette ? Object.keys(palette).find(name => palette[name] === color) : metal;
    const summary = [size, colorName, asset === "candle" && (state.candleMode === "number" ? "#" + state.candleNumber : "Single")]
        .filter(Boolean).join(" · ") || "Fixed size";
    return { id, asset, index, sizes, size, palette, color, metal, summary, layout,
        code: codes[asset] + (max ? String(index + 1) : ""),
        label: rose || shapeTopper ? `${label} · Piece ${index + 1}` : max ? `${label} ${index + 1}` : label };
}

function PieceRow({ piece }) {
    const { id, asset, index, label, sizes, size, palette, color, metal, layout } = piece;
    const { activeDecoration, setActiveDecoration, setDecorationTransform, setButterflyColor,
        setCandleColor, setDecorationMetal, setToppingSize, setChocolateRotation } = useCustomization();
    const marker = useToppingDragMarker(id);
    const selected = activeDecoration === id;
    const adjustable = !!(sizes || palette || metal);
    const location = marker ? tierLabel(marker.tier, marker.rings.length) + (marker.wall ? " wall" : "") : "Loading";
    return <div className={`min-w-0 rounded-lg border ${selected ? "border-[#C05A11] bg-[#FFF8EE]" : "border-[#ECD9B4] bg-white"}`}>
        <button type="button" aria-pressed={selected} aria-expanded={adjustable ? selected : undefined}
            onClick={() => setActiveDecoration(selected ? null : id)}
            className={`block w-full rounded-lg p-2 text-left ${focus}`}>
            <span className="flex items-center gap-1.5">
                <Badge piece={piece} />
                <span className="min-w-0 flex-1 font-bold">{label}</span>
                {adjustable && <ChevronDown aria-hidden="true" size={15} className={selected ? "rotate-180" : ""} />}
            </span>
            <span className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px]">
                <span className="rounded-full bg-[#F8EBD8] px-2 py-0.5">{location}</span>
                {piece.summary && <span className="rounded-full bg-[#F5EFE8] px-2 py-0.5 capitalize">{piece.summary}</span>}
                {selected && <span className="rounded-full bg-[#A84E0E] px-2 py-0.5 text-white">Selected</span>}
            </span>
        </button>
        {selected && adjustable && <div className="grid min-w-0 grid-cols-1 gap-2 px-2 pb-3">
            {asset === "candle" && <CandleControls />}
            {metal && <>
                <span>{asset === "candle" ? "Candle" : "Topper"} color</span>
                <Choices label={label + " color"} options={["gold", "silver"]} selected={metal}
                    change={value => asset === "candle" ? setCandleColor(value) : setDecorationMetal(id, value)} />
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
                        <span className="flex justify-between">{axis.toUpperCase()} axis <output>{degrees}°</output></span>
                        <input type="range" aria-label={label + " " + axis.toUpperCase() + " rotation"} min="0" max="360" step="5"
                            value={degrees} onChange={event => setChocolateRotation(index, axis, event.target.value)}
                            className="w-full min-w-0 cursor-pointer accent-[#A84E0E]" />
                    </label>;
                })}
            </fieldset>}
        </div>}
    </div>;
}

export default function CustomizedDecorations({ options }) {
    const state = useCustomization();
    const groups = [];
    for (const { id: asset, label, max } of options) {
        const ids = state.selectedDecorations.filter(id => id === asset).map((id, i) => i ? id + "-" + i : id);
        if (ids.length) groups.push({ asset, label, ids, max, change: value => state.setDecorationCount(asset, value) });
    }
    for (const { key: asset, label, color } of TOPPING_OPTIONS) {
        if (!state[asset]) continue;
        const group = { asset, label, color, ids: [asset] };
        if (asset === "balls") {
            group.ids = state.ballIds;
            group.max = BALL_IDS.length;
            group.change = state.setBallCount;
        } else if (asset === "chocolate" || asset === "cherry") {
            group.ids = state[asset + "Layouts"].map((_, i) => asset + "-" + i);
            group.max = asset === "chocolate" ? 3 : 12;
            group.change = asset === "chocolate" ? state.setChocolateCount : state.setCherryCount;
        }
        groups.push(group);
    }
    if (!groups.length) return null;
    const pieces = groups.flatMap(group => codes[group.asset]
        ? group.ids.map((id, i) => pieceInfo(state, group, id, i)) : []);
    return <div className="mt-5 grid min-w-0 grid-cols-1 gap-3 text-xs font-semibold text-[#6E473B]">
        <h4 className="text-sm font-bold">Customized Decorations</h4>
        {!!pieces.length && <PlacementMap pieces={pieces} />}
        {groups.map(({ asset, label, ids, max, change }) => (
            <section key={asset} aria-label={label} className="grid min-w-0 grid-cols-1 gap-2 rounded-xl border border-[#E6CCA2] bg-white p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <h5 className="text-sm font-bold">{label}</h5>
                    {max && <label className="flex items-center gap-2">
                        Quantity
                        <input type="number" aria-label={asset === "chocolate" ? "Number of chocolates" : asset === "cherry" ? "Number of cherries" : label + " quantity"}
                            min="1" max={max} step="1" value={ids.length} className={inputStyle}
                            onChange={event => change(event.target.value)} />
                    </label>}
                </div>
                {codes[asset] ? pieces.filter(piece => piece.asset === asset).map(piece => <PieceRow key={piece.id} piece={piece} />)
                    : <p className="font-normal">{asset === "strawberry_cream"
                        ? "Covers the top tier. Includes pistachios."
                        : "Scattered across the exposed tiers."}</p>}
            </section>
        ))}
    </div>;
}
