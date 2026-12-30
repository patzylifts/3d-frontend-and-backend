import { useEffect, useState } from "react";
import { useCustomerDialog } from "../../context/CustomerDialogContext";
import { getCustomCakeRecipePresets, getInventoryItems, saveCustomCakeRecipePreset } from "../../services/inventoryApi";
import { getCustomOrderInventoryRequirements, saveCustomOrderInventoryRequirements } from "../../services/customOrderInventoryApi";

const BASEURL = import.meta.env.VITE_DJANGO_BASE_URL;

export default function AdminCustomOrderInventoryPanel({ orderId, items }) {
    const { showAlert } = useCustomerDialog();
    const customItems = items.filter((item) => !item.product && item.customization);
    const [inventory, setInventory] = useState([]);
    const [presets, setPresets] = useState([]);
    const [selectedPreset, setSelectedPreset] = useState("");
    const [presetName, setPresetName] = useState("");
    const [rows, setRows] = useState({});
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let live = true;
        Promise.all([getInventoryItems(BASEURL), getCustomCakeRecipePresets(BASEURL), ...customItems.map((item) => getCustomOrderInventoryRequirements(BASEURL, orderId, item.id))]).then(([inventoryItems, recipePresets, ...requirements]) => {
            if (!live) return;
            setInventory(inventoryItems);
            setPresets(recipePresets);
            setRows(Object.fromEntries(customItems.map((item, index) => [item.id, {
                ...requirements[index],
                requirements: requirements[index].requirements.map((row) => ({
                    inventory_item: String(row.inventory_item), quantity_per_product_unit: row.quantity_per_product_unit,
                })),
                finalize: requirements[index].state === "finalized",
                no_consumption: requirements[index].state === "no_consumption",
            }])));
        }).catch((error) => showAlert(error.message, { title: "Unable to load cake inventory requirements", tone: "error" }));
        return () => { live = false; };
    }, [orderId, items]);

    const change = (itemId, update) => setRows((current) => ({ ...current, [itemId]: { ...current[itemId], ...update } }));
    const applyPreset = (itemId) => {
        const preset = presets.find((row) => String(row.id) === String(selectedPreset));
        if (!preset) return;
        change(itemId, {
            requirements: preset.requirements.map((row) => ({
                inventory_item: String(row.inventory_item), quantity_per_product_unit: row.required_quantity,
            })),
            no_consumption: false,
            finalize: false,
        });
    };
    const savePreset = async (itemId) => {
        const value = rows[itemId];
        if (!value?.requirements?.length) return showAlert("Add at least one inventory requirement before saving a reusable recipe.", { title: "Recipe is empty", tone: "error" });
        const existing = presets.find((preset) => String(preset.id) === String(selectedPreset));
        const name = existing?.name || presetName.trim();
        if (!name) return showAlert("Enter a name for this reusable recipe.", { title: "Recipe name needed", tone: "error" });
        setBusy(true);
        try {
            const payload = {
                name,
                requirements: value.requirements.map((row) => ({ inventory_item: row.inventory_item, required_quantity: row.quantity_per_product_unit })),
            };
            const saved = await saveCustomCakeRecipePreset(BASEURL, payload, existing?.id);
            setPresets((current) => [...current.filter((preset) => preset.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
            setSelectedPreset(String(saved.id));
            setPresetName("");
            await showAlert(`“${saved.name}” is available for future custom cake orders.`, { title: "Reusable recipe saved", tone: "success" });
        } catch (error) {
            await showAlert(error.message, { title: "Unable to save reusable recipe", tone: "error" });
        } finally { setBusy(false); }
    };
    const save = async (item) => {
        const value = rows[item.id];
        if (!value) return;
        setBusy(true);
        try {
            const saved = await saveCustomOrderInventoryRequirements(BASEURL, orderId, item.id, {
                requirements: value.no_consumption ? [] : value.requirements,
                finalize: value.finalize,
                no_consumption: value.no_consumption,
                admin_note: value.admin_note || "",
            });
            change(item.id, { ...saved, finalize: saved.state === "finalized", no_consumption: saved.state === "no_consumption" });
            await showAlert("Custom cake inventory requirements saved.", { tone: "success", title: "Requirements saved" });
        } catch (error) {
            await showAlert(error.message, { tone: "error", title: "Unable to save requirements" });
        } finally { setBusy(false); }
    };

    if (!customItems.length) return null;
    return <section className="w-full min-w-0 space-y-3 rounded-2xl border border-[#E6CCA2] bg-white p-5">
        <div><h3 className="font-black text-[#6E473B]">Custom cake inventory review</h3><p className="mt-1 text-xs text-[#8C6D58]">Custom 3D and uploaded cakes require an explicit finalized recipe or explicit no-consumption decision before processing.</p></div>
        {customItems.map((item) => {
            const value = rows[item.id];
            if (!value) return <p key={item.id} className="text-sm">Loading item #{item.id}...</p>;
            return <article key={item.id} className="space-y-3 rounded-xl border border-[#EFE4D1] p-4">
                <div className="flex flex-wrap justify-between gap-2"><strong>{item.product_name || `Custom cake #${item.id}`} · Qty {item.quantity}</strong><span className="text-xs font-bold uppercase text-[#8C6D58]">{value.state?.replaceAll("_", " ")}</span></div>
                {value.missing_presets?.length > 0 && <ul className="list-disc pl-5 text-xs text-amber-800">{value.missing_presets.map((message) => <li key={message}>{message}</li>)}</ul>}
                <div className="grid gap-2 rounded-lg bg-[#FFFCF6] p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <div><label className="mb-1 block text-xs font-bold">Start with a saved internal recipe</label><select value={selectedPreset} onChange={(event) => setSelectedPreset(event.target.value)} className="w-full rounded-lg border border-[#E6CCA2] bg-white px-3 py-2 text-sm" disabled={busy}><option value="">Choose a reusable cake recipe</option>{presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}</select></div>
                    <button type="button" onClick={() => applyPreset(item.id)} disabled={busy || !selectedPreset} className="self-end rounded-lg border border-[#E6CCA2] px-3 py-2 text-xs font-bold disabled:opacity-50">Use recipe</button>
                    {!presets.some((preset) => String(preset.id) === String(selectedPreset)) && <input value={presetName} onChange={(event) => setPresetName(event.target.value)} maxLength={180} placeholder="Name this reusable recipe" aria-label="Name this reusable recipe" className="min-w-0 rounded-lg border border-[#E6CCA2] bg-white px-3 py-2 text-sm" disabled={busy} />}
                    <button type="button" onClick={() => savePreset(item.id)} disabled={busy || value.no_consumption || !value.requirements.length} className="rounded-lg border border-[#E6CCA2] px-3 py-2 text-xs font-bold disabled:opacity-50">{selectedPreset ? "Update saved recipe" : "Save as reusable recipe"}</button>
                </div>
                {!value.no_consumption && <div className="space-y-2">{value.requirements.map((row, index) => {
                    const itemInfo = inventory.find((candidate) => String(candidate.id) === String(row.inventory_item));
                    return <div key={`${item.id}-${index}`} className="flex min-w-0 flex-col gap-2 sm:flex-row">
                        <select value={row.inventory_item} onChange={(event) => change(item.id, { requirements: value.requirements.map((r, i) => i === index ? { ...r, inventory_item: event.target.value } : r) })} className="w-full min-w-0 truncate sm:flex-1 rounded-lg border border-[#E6CCA2] px-3 py-2" disabled={busy}><option value="">Choose item</option>{inventory.filter((candidate) => candidate.is_active || String(candidate.id) === String(row.inventory_item)).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name} · {candidate.unit}</option>)}</select>
                        <input type="number" min="0.001" step="0.001" value={row.quantity_per_product_unit} onChange={(event) => change(item.id, { requirements: value.requirements.map((r, i) => i === index ? { ...r, quantity_per_product_unit: event.target.value } : r) })} onWheel={(event) => event.currentTarget.blur()} className="w-full min-w-0 sm:w-32 rounded-lg border border-[#E6CCA2] px-3 py-2" aria-label={`Quantity per cake in ${itemInfo?.unit || "unit"}`} disabled={busy}/>
                        <button type="button" onClick={() => change(item.id, { requirements: value.requirements.filter((_, i) => i !== index) })} className="shrink-0 rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-700" disabled={busy}>Remove</button>
                    </div>;
                })}</div>}
                {!value.no_consumption && <button type="button" onClick={() => change(item.id, { requirements: [...value.requirements, { inventory_item: "", quantity_per_product_unit: "" }] })} className="rounded-lg border border-[#E6CCA2] px-3 py-2 text-xs font-bold" disabled={busy}>Add requirement</button>}
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.no_consumption} onChange={(event) => change(item.id, { no_consumption: event.target.checked, finalize: false })} disabled={busy}/> Confirm this custom cake consumes no inventory</label>
                {!value.no_consumption && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.finalize} onChange={(event) => change(item.id, { finalize: event.target.checked })} disabled={busy}/> Finalize these requirements</label>}
                <textarea value={value.admin_note || ""} onChange={(event) => change(item.id, { admin_note: event.target.value })} placeholder="Admin note (optional)" className="w-full min-w-0 resize-y rounded-lg border border-[#E6CCA2] p-3 text-sm" disabled={busy}/>
                <div className="text-xs text-[#8C6D58]">Total per inventory item is calculated from the per-cake amount × {item.quantity} cakes when saved.</div>
                <button type="button" onClick={() => save(item)} className="max-w-full rounded-lg bg-[#6E473B] px-4 py-2 text-sm font-bold text-white disabled:opacity-50" disabled={busy}>{busy ? "Saving..." : "Save inventory review"}</button>
            </article>;
        })}
    </section>;
}
