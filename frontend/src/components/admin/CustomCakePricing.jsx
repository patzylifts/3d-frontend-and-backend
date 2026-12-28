import { useEffect, useState } from "react";
import { Cake, ChevronDown, ChevronLeft, ChevronRight, Layers, Paintbrush, RotateCcw, Save, Search, SlidersHorizontal, Sparkles, Wheat } from "lucide-react";
import { toast } from "../../utils/toast";

const url = `${import.meta.env.VITE_DJANGO_BASE_URL}/api/admin/custom-pricing/`;
const tabs = [
    ["Shape & Sizes", Cake, "Shape", "Set the base charge and the price of each tier stack."],
    ["Styles", Paintbrush, "Style", "Style prices apply once per cake."],
    ["Textures", Layers, "Texture", "Texture prices apply once per cake."],
    ["Flavors", Wheat, "Flavors", "Flavor prices apply to each selected tier, from bottom to top."],
    ["Decorations", Sparkles, "Decorations", "Set the price per piece or topping."],
];
const shapes = ["Round", "Rectangle", "Heart"];
const categories = ["Celebration Toppers", "Flowers & Nature", "Chocolate Decorations", "Ribbons and Bows", "Other Decorations"];
const sortOptions = ["Name A to Z", "Name Z to A", "Lowest price", "Highest price"];
const control = "min-h-10 w-full min-w-0 rounded-lg border border-[#D9C4AE] bg-white px-2.5 text-xs text-[#492A1D] focus:outline-2 focus:outline-[#A84E0E]";
const keyOf = row => row.kind + row.id;
const valid = price => /^\d{1,8}(\.\d{1,2})?$/.test(price);

function category(row) {
    if (row.group === categories[0] || row.group === categories[1]) return row.group;
    if (/chocolate|oreo/i.test(row.label)) return "Chocolate Decorations";
    if (/ribbon|bow/i.test(row.label)) return "Ribbons and Bows";
    return "Other Decorations";
}

function filling(label) {
    return label.match(/custard|mousse|strawberry/i)?.[0] || "Other";
}

function filterRows(rows, section, filters) {
    const { search, status, shape, tier, group, size, flavor, min, max, sort } = filters;
    const matches = rows.filter(row => {
        const stack = row.kind === "stack";
        if (row.section !== section && !(section === "Shape" && stack)) return false;
        if (search && !row.label.toLowerCase().includes(search.toLowerCase().trim())) return false;
        if (status && row.active !== (status === "Active")) return false;
        if (shape && section === "Shape" && (stack ? row.group.split(" · ")[0] : row.label) !== shape) return false;
        if (tier && (!stack || row.group.split(" · ")[1]?.replace(/ Cake$/, "") !== tier)) return false;
        // The builder offers all decorations on all shapes unless a compatibility list is provided.
        if (shape && section === "Decorations" && row.shapes && !row.shapes.some(s => s.toLowerCase() === shape.toLowerCase())) return false;
        if (group && category(row) !== group) return false;
        if (size && row.size !== size.toLowerCase()) return false;
        if (flavor && filling(row.label) !== flavor) return false;
        if (min && Number(row.price) < Number(min)) return false;
        if (max && Number(row.price) > Number(max)) return false;
        return true;
    });
    if (sort) matches.sort((a, b) => {
        const byName = a.label.localeCompare(b.label, "en", { numeric: true });
        if (sort === "Lowest price") return a.price - b.price || byName;
        if (sort === "Highest price") return b.price - a.price || byName;
        return sort === "Name Z to A" ? -byName : byName;
    });
    return matches;
}

function PriceFilters({ section, filters, update }) {
    const [expanded, setExpanded] = useState(false);
    const filterCount = Object.entries(filters).filter(([name, value]) => name !== "search" && value).length;
    const stacks = section === "Shape", decorations = section === "Decorations";
    const field = name => ({ value: filters[name] || "", onChange: e => update({ ...filters, [name]: e.target.value }) });
    const select = (name, label, options, placeholder = "All") =>
        <label className="grid min-w-0 gap-1.5">{label}
            <select className={control + " font-bold"} {...field(name)}>
                <option value="">{placeholder}</option>
                {options.map(option => <option key={option}>{option}</option>)}
            </select>
        </label>;
    const columns = decorations ? "lg:grid-cols-5" : section === "Flavors" ? "lg:grid-cols-7" : "lg:grid-cols-6";
    return <div className={`grid grid-cols-2 gap-3 bg-[#FCF9F3] p-4 text-xs font-semibold text-[#724931] sm:grid-cols-4 ${columns}`}>
        <div className={`col-span-2 flex items-end gap-2 ${decorations ? "lg:col-span-3" : ""}`}>
            <label className="grid min-w-0 flex-1 gap-1.5">
                Search
                <span className="relative">
                    <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-3 text-[#91684C]" />
                    <input type="search" {...field("search")} className={control + " pl-9 font-medium"}
                        placeholder={stacks ? "Shape or size name" : decorations ? "Decoration name" : "Search by name"} />
                </span>
            </label>
            <button type="button" aria-expanded={expanded} aria-controls="price-filters" onClick={() => setExpanded(!expanded)}
                className="flex min-h-10 items-center gap-1 rounded-lg border border-[#D9C4AE] bg-white px-2.5 sm:hidden">
                <SlidersHorizontal size={15} aria-hidden />Filters{filterCount > 0 && ` (${filterCount})`}
            </button>
        </div>
        <div id="price-filters" className={expanded ? "contents" : "hidden sm:contents"}>
            {decorations && select("group", "Category", categories)}
            {(stacks || decorations) && select("shape", stacks ? "Shape" : "Compatible shape", shapes)}
            {stacks && select("tier", "Tier", ["1 Tier", "Mini 2 Tier", "3 Tier", "4 Tier"])}
            {section === "Flavors" && select("flavor", "Filling type", ["Custard", "Mousse", "Strawberry"])}
            {decorations && select("size", "Size", ["Small", "Medium", "Large"])}
            {select("status", "Status", ["Active", "Inactive"])}
            {!stacks && ["min", "max"].map(key => <label key={key} className="grid min-w-0 gap-1.5">
                {key === "min" ? "Min price" : "Max price"}
                <input className={control} type="number" min="0" step="0.01" inputMode="decimal" placeholder="₱ Any" {...field(key)} />
            </label>)}
            {select("sort", "Sort by", sortOptions, "Default order")}
        </div>
    </div>;
}

function PriceRow({ row, value, onChange, saving }) {
    const name = [row.group, row.label, row.size].filter(Boolean).join(" ");
    const thumbnail = row.thumbnail || row.image;
    return <div className="grid min-w-0 scroll-mb-32 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 border-t border-[#F0E4D5] px-4 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_9rem_6rem] sm:gap-x-6 lg:gap-x-3 lg:odd:border-r">
        <div className="col-span-full flex min-w-0 items-center gap-3 sm:col-span-1">
            {thumbnail && <img alt="" src={thumbnail} loading="lazy" className="size-10 shrink-0 rounded-lg object-contain" />}
            <div className="min-w-0 font-bold [overflow-wrap:anywhere]">
                {row.label}
                {row.kind === "stack" && <span className="block text-[11px] font-normal text-[#795239]">{row.group}</span>}
                {row.size && <span className="ml-2 inline-block text-xs font-semibold capitalize text-[#795239]">{row.size}</span>}
            </div>
        </div>
        <label className="flex min-h-10 max-w-40 items-center gap-1 rounded-lg border border-[#D8BFA6] font-black bg-white px-2 focus-within:ring-2 focus-within:ring-[#A84E0E] has-[:invalid]:border-red-700">
            ₱<input aria-label={name + " price"} type="number" inputMode="decimal" min="0" max="99999999.99" step="0.01"
                required disabled={saving} value={value.price} aria-invalid={!valid(value.price)}
                onChange={e => onChange(row, { price: e.target.value })} className="min-w-0 flex-1 py-2 text-right text-xs font-extrabold tabular-nums outline-none" />
        </label>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-[10px] font-bold">
            <input type="checkbox" aria-label={name + " active"} className="size-4 accent-[#A84E0E]" checked={value.active}
                disabled={saving} onChange={e => onChange(row, { active: e.target.checked })} />
            {value.active ? "Active" : "Inactive"}
        </label>
    </div>;
}

export default function CustomCakePricing({ headers }) {
    const [rows, setRows] = useState(null);
    const [draft, setDraft] = useState({});
    const [tab, setTab] = useState(0);
    const [filters, setFilters] = useState({});
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(10);
    const [saving, setSaving] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        fetch(url, { headers: headers(), signal: controller.signal })
            .then(async res => {
                if (!res.ok) throw new Error();
                setRows(await res.json());
            }).catch(() => {
                if (!controller.signal.aborted) {
                    setRows([]);
                    toast.error("Could not load custom cake pricing.");
                }
            });
        return () => controller.abort();
    }, [headers]);

    if (!rows) return <p role="status">Loading custom cake prices…</p>;
    if (!rows.length) return <p role="alert">Prices unavailable. Reopen this tab to retry.</p>;
    const changes = Object.values(draft);
    const invalid = changes.some(row => !valid(row.price));
    function change(row, patch) {
        const key = keyOf(row);
        const next = { ...draft, [key]: { ...row, ...draft[key], ...patch } };
        if (row.active === next[key].active && row.price === next[key].price) delete next[key];
        setDraft(next);
    }
    async function save() {
        setSaving(true);
        try {
            const res = await fetch(url, {
                method: "PATCH", headers: { ...headers(), "Content-Type": "application/json" },
                body: JSON.stringify(changes.map(({ id, kind, price, active }) => ({ id, kind, price, active }))),
            });
            if (!res.ok) throw new Error();
            setRows(await res.json());
            setDraft({});
            toast.success("Custom cake prices saved.");
        } catch {
            toast.error("Could not save prices. Your edits are still here.");
        } finally {
            setSaving(false);
        }
    }

    function filter(next) {
        setFilters(next);
        setPage(1);
    }
    const [, , section, hint] = tabs[tab];
    const decorations = section === "Decorations";
    // Filter saved amounts so typing a partial price cannot move the input away.
    const results = filterRows(rows, section, filters);
    const allShapes = decorations && filters.shape && !rows.some(row => row.section === section && row.shapes);
    const pages = decorations ? Math.ceil(results.length / limit) : 1;
    const current = Math.max(1, Math.min(page, pages));
    const visible = decorations ? results.slice((current - 1) * limit, current * limit) : results;
    const groups = decorations ? categories : section === "Shape" ? ["Base shapes", "Sizes"] : [tabs[tab][0]];

    return <div className={`min-w-0 space-y-3 text-[#492A1D] ${changes.length ? "pb-24" : ""}`}>
        <section className="min-w-0 rounded-2xl border border-[#E6DBCB] bg-white shadow-xs">
            <nav aria-label="Pricing categories" className="flex flex-wrap gap-x-4 rounded-t-2xl border-b border-[#E6DBCB] px-4 sm:gap-x-6">
                {tabs.map(([name, Icon], i) => <button key={name} type="button" aria-pressed={tab === i}
                    onClick={() => { if (tab !== i) { setTab(i); filter({}); } }}
                    className={`flex min-h-12 items-center gap-1.5 border-b-2 text-xs font-extrabold transition-colors hover:text-[#9A400C] ${tab === i
                        ? "border-[#B84D10] text-[#A3440C]" : "border-transparent text-[#74533E]"}`}>
                    <Icon size={16} aria-hidden />{name}
                </button>)}
            </nav>
            <PriceFilters key={section} section={section} filters={filters} update={filter} />
            <div className="flex flex-wrap items-center justify-between gap-x-4 border-y border-[#EADFCF] px-4 py-1.5 text-xs text-[#71503B]">
                <p className="py-1 font-medium">{allShapes ? "All decorations are available for each cake shape." : hint}</p>
                <div className="flex flex-wrap items-center gap-4">
                    <span role="status" className="font-semibold tabular-nums">{results.length} {results.length === 1 ? "result" : "results"}</span>
                    <button type="button" className="inline-flex min-h-9 items-center gap-1.5 font-semibold text-[#96450D] hover:underline" onClick={() => filter({})}>
                        <RotateCcw size={14} aria-hidden />Clear Filters
                    </button>
                </div>
            </div>
            {!results.length && <p className="p-8 text-center text-sm">No prices match these filters. Try a different search or clear the filters.</p>}
            {groups.map(group => {
                const entries = visible.filter(row => decorations ? category(row) === group :
                    section !== "Shape" || (row.kind === "stack") === (group === "Sizes"));
                if (!entries.length) return null;
                const list = <div className="grid lg:grid-cols-2">
                    {entries.map(row => <PriceRow key={keyOf(row)} row={row} value={draft[keyOf(row)] ?? row} onChange={change} saving={saving} />)}
                </div>;
                const heading = <div className="grid grid-cols-1 items-center gap-x-6 text-sm font-bold sm:grid-cols-[minmax(0,1fr)_9rem_6rem] lg:grid-cols-1">
                    <span className="flex items-center gap-2">
                        {decorations && <ChevronDown size={16} aria-hidden className="-rotate-90 group-open:rotate-0" />}
                        {group}
                    </span>
                    <span className="hidden text-[11px] font-bold uppercase tracking-wider sm:block lg:hidden">Price</span>
                    <span className="hidden text-[11px] font-bold uppercase tracking-wider sm:block lg:hidden">Status</span>
                </div>;
                return decorations ? <details open key={group + current + JSON.stringify(filters)} className="group">
                    <summary className="cursor-pointer list-none bg-[#FBF5EA] px-4 py-3 text-[#804011] hover:bg-[#F8EBD8]">{heading}</summary>
                    {list}
                </details> : <section key={group}>
                    <div className="bg-[#FBF5EA] px-4 py-3 text-[#804011]">{heading}</div>
                    {list}
                </section>;
            })}
            {decorations && results.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EADFCF] px-4 py-3 text-xs font-medium">
                <label className="flex items-center gap-2 whitespace-nowrap">Per page
                    <select value={limit} onChange={e => { setLimit(Number(e.target.value)); setPage(1); }} className={control + " font-bold"}>
                        <option>10</option><option>20</option>
                    </select>
                </label>
                <div className="flex items-center gap-2 tabular-nums">
                    <button type="button" aria-label="Previous page" disabled={current === 1} onClick={() => setPage(current - 1)}
                        className="rounded-lg border border-[#D8BFA6] p-2.5 disabled:opacity-40"><ChevronLeft size={17} /></button>
                    Page {current} of {pages}
                    <button type="button" aria-label="Next page" disabled={current === pages} onClick={() => setPage(current + 1)}
                        className="rounded-lg border border-[#D8BFA6] p-2.5 disabled:opacity-40"><ChevronRight size={17} /></button>
                </div>
            </div>}
        </section>
        <div className={`flex flex-wrap items-center justify-end gap-3 rounded-xl border border-[#E6DBCB] bg-[#FFF9EF] p-3 text-sm shadow-sm ${changes.length
            ? "fixed inset-x-3 bottom-3 z-30 mx-auto max-w-3xl shadow-lg" : ""}`}>
            <span role="status" className="mr-auto">{invalid ? "Enter non-negative prices with up to two decimal places." :
                changes.length ? `${changes.length} unsaved` : "No unsaved changes"}</span>
            <button type="button" disabled={saving || !changes.length} onClick={() => setDraft({})} className="px-2 py-3 font-semibold disabled:opacity-50">Reset</button>
            <button type="button" disabled={saving || !changes.length || invalid} onClick={save}
                className="flex items-center gap-2 rounded-lg bg-[#A84E0E] px-4 py-3 font-bold text-white disabled:opacity-50">
                <Save size={16} />{saving ? "Saving…" : "Save Changes"}
            </button>
        </div>
    </div>;
}
