import { useEffect, useState } from "react";
import { useCustomerDialog } from "../../context/CustomerDialogContext";
import { createInventoryItem, getBuilderRecipePresets, getInventoryItems, updateBuilderRecipePreset } from "../../services/inventoryApi";

const BASEURL = import.meta.env.VITE_DJANGO_BASE_URL;
const GROUPS = ["size", "flavor", "design", "decoration"];
const groupLabel = { size: "Cake sizes", flavor: "Flavors", design: "Design styles", decoration: "Decorations" };
const SUGGESTED_SUPPLIES = [
    ["All-purpose flour", "ingredient", "g"], ["Granulated sugar", "ingredient", "g"],
    ["Butter", "ingredient", "g"], ["Milk", "ingredient", "mL"],
    ["Vanilla extract", "ingredient", "mL"], ["Cake boards", "material", "pcs"],
    ["Cake boxes", "material", "pcs"], ["Candles", "material", "pcs"],
];

export default function AdminBuilderRecipes() {
    const { showAlert } = useCustomerDialog();
    const [presets, setPresets] = useState([]);
    const [items, setItems] = useState([]);
    const [working, setWorking] = useState(true);
    const [busy, setBusy] = useState(false);

    const load = async () => {
        setWorking(true);
        try {
            const [recipeRows, itemRows] = await Promise.all([
                getBuilderRecipePresets(BASEURL), getInventoryItems(BASEURL),
            ]);
            setPresets(recipeRows);
            setItems(itemRows);
        } catch (error) {
            await showAlert(error.message, { title: "Unable to load builder recipes", tone: "error" });
        } finally { setWorking(false); }
    };
    useEffect(() => { load(); }, []);

    const updateRow = (id, index, field, value) => setPresets((current) => current.map((preset) => preset.id !== id ? preset : {
        ...preset,
        requirements: preset.requirements.map((row, rowIndex) => rowIndex !== index ? row : { ...row, [field]: value }),
    }));
    const addRequirement = (preset) => setPresets((current) => current.map((row) => row.id !== preset.id ? row : {
        ...row, requirements: [...row.requirements, { inventory_item: "", required_quantity: "", inventory_item_name: "", unit: "", category: "" }],
    }));
    const removeRequirement = (preset, index) => setPresets((current) => current.map((row) => row.id !== preset.id ? row : {
        ...row, requirements: row.requirements.filter((_, rowIndex) => rowIndex !== index),
    }));

    const save = async (preset) => {
        setBusy(true);
        try {
            if (preset.setup_status !== "no_consumption" && preset.requirements.some((row) => !row.inventory_item || !row.required_quantity || Number(row.required_quantity) <= 0)) {
                await showAlert("Choose an inventory item and enter a quantity greater than zero for every recipe row, or remove the unfinished row.", { title: "Complete recipe rows", tone: "error" });
                return;
            }
            const rows = preset.requirements.filter((row) => row.inventory_item && row.required_quantity).map((row) => ({
                inventory_item: Number(row.inventory_item), required_quantity: row.required_quantity,
            }));
            const setupStatus = preset.setup_status === "no_consumption"
                ? "no_consumption"
                : rows.length ? "configured" : "needs_setup";
            const saved = await updateBuilderRecipePreset(BASEURL, preset.id, {
                setup_status: setupStatus,
                requirements: setupStatus === "no_consumption" ? [] : rows,
            });
            setPresets((current) => current.map((row) => row.id === saved.id ? saved : row));
            await showAlert(`${saved.label} recipe saved.`, { title: "Recipe saved", tone: "success" });
        } catch (error) {
            await showAlert(error.message, { title: "Unable to save recipe", tone: "error" });
        } finally { setBusy(false); }
    };

    const addSuggestion = async ([name, category, unit]) => {
        setBusy(true);
        try {
            await createInventoryItem(BASEURL, { name, category, unit, minimum_stock_level: "0.000", initial_quantity: "0.000", initial_stock_reason: "Created from suggested builder supplies" });
            await load();
            await showAlert(`${name} was added with zero opening stock. Add actual quantity through a stock adjustment.`, { title: "Inventory item created", tone: "success" });
        } catch (error) {
            await showAlert(error.message, { title: "Unable to add suggested supply", tone: "error" });
        } finally { setBusy(false); }
    };

    return <section className="space-y-5">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            Configure actual inventory quantities for each builder option. Options remain marked “needs setup” until saved with at least one inventory requirement. Do not enter guessed quantities.
        </div>
        <div className="rounded-xl border border-[#E6CCA2] bg-white p-4">
            <h3 className="font-black">Common supply suggestions</h3>
            <p className="mt-1 text-xs text-[#8C6D58]">Suggestions create inventory records with zero stock only. Confirm these are used by your bakery before adding them.</p>
            <div className="mt-3 flex flex-wrap gap-2">{SUGGESTED_SUPPLIES.filter(([name]) => !items.some((item) => item.name.toLowerCase() === name.toLowerCase())).map((suggestion) => <button key={suggestion[0]} type="button" disabled={busy || working} onClick={() => addSuggestion(suggestion)} className="rounded-lg border border-[#E6CCA2] px-3 py-2 text-xs font-bold disabled:opacity-50">+ {suggestion[0]} ({suggestion[2]})</button>)}</div>
        </div>
        {working ? <p className="p-4">Loading builder options...</p> : GROUPS.map((group) => <section key={group} className="overflow-hidden rounded-2xl border border-[#E6CCA2] bg-white">
            <h3 className="border-b border-[#E6CCA2] bg-[#FFFCF6] p-4 font-black">{groupLabel[group]}</h3>
            <div className="divide-y divide-[#EFE4D1]">
                {presets.filter((preset) => preset.group === group).map((preset) => <article key={preset.id} className="space-y-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                        <div><h4 className="font-bold">{preset.label}</h4>{preset.asset_description && <p className="mt-1 max-w-3xl text-xs text-[#8C6D58]">{preset.asset_description}</p>}
                            <p className={`mt-1 text-xs font-bold ${preset.setup_status === "configured" || preset.setup_status === "no_consumption" ? "text-green-700" : "text-amber-700"}`}>{preset.setup_status.replaceAll("_", " ")}</p>
                        </div>
                            <label className="text-xs font-bold">Recipe status
                                <select value={preset.setup_status} onChange={(event) => setPresets((current) => current.map((row) => row.id === preset.id ? { ...row, setup_status: event.target.value } : row))} className="ml-2 rounded-lg border border-[#E6CCA2] px-2 py-1" disabled={busy}>
                                    <option value="needs_setup">Needs setup</option><option value="no_consumption">No additional consumption</option>
                                    {preset.requirements.length > 0 && <option value="configured">Configured</option>}
                                </select>
                            </label>
                    </div>
                    {preset.setup_status === "no_consumption" ? <button type="button" onClick={() => save(preset)} disabled={busy} className="rounded-lg bg-[#6E473B] px-4 py-2 text-xs font-bold text-white">{busy ? "Saving..." : "Save no-consumption decision"}</button> : <>
                        <div className="space-y-2">
                            {preset.requirements.map((row, index) => {
                                const selected = items.find((item) => String(item.id) === String(row.inventory_item));
                                return <div key={`${preset.id}-${index}`} className="grid gap-2 sm:grid-cols-[1fr_140px_auto]">
                                    <label className="sr-only" htmlFor={`builder-item-${preset.id}-${index}`}>Inventory item</label>
                                    <select id={`builder-item-${preset.id}-${index}`} value={row.inventory_item} onChange={(event) => {
                                        const item = items.find((candidate) => String(candidate.id) === event.target.value);
                                        updateRow(preset.id, index, "inventory_item", event.target.value);
                                        updateRow(preset.id, index, "unit", item?.unit || "");
                                    }} className="rounded-lg border border-[#E6CCA2] px-3 py-2" disabled={busy}>
                                        <option value="">Select ingredient or material</option>
                                        {items.filter((item) => item.is_active || String(item.id) === String(row.inventory_item)).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.category}{item.is_active ? "" : " (inactive existing requirement)"}</option>)}
                                    </select>
                                    <div className="flex"><input type="number" min="0.001" step="0.001" value={row.required_quantity} onChange={(event) => updateRow(preset.id, index, "required_quantity", event.target.value)} onWheel={(event) => event.currentTarget.blur()} placeholder="Quantity" className="min-w-0 flex-1 rounded-l-lg border border-r-0 border-[#E6CCA2] px-3 py-2" disabled={busy}/><span className="flex items-center rounded-r-lg border border-[#E6CCA2] bg-[#FFFCF6] px-3 text-sm">{selected?.unit || row.unit || "unit"}</span></div>
                                    <button type="button" onClick={() => removeRequirement(preset, index)} className="rounded-lg border border-red-200 px-3 py-2 text-sm font-bold text-red-700" disabled={busy}>Remove</button>
                                </div>;
                            })}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <button type="button" onClick={() => addRequirement(preset)} disabled={busy} className="rounded-lg border border-[#E6CCA2] px-3 py-2 text-xs font-bold">Add ingredient / material</button>
                            <button type="button" onClick={() => save(preset)} disabled={busy} className="rounded-lg bg-[#6E473B] px-4 py-2 text-xs font-bold text-white">{busy ? "Saving..." : "Save recipe"}</button>
                        </div>
                    </>}
                </article>)}
            </div>
        </section>)}
    </section>;
}
