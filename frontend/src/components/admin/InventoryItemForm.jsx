import { useEffect, useState } from "react";
import { formatInventoryInput } from "../../utils/inventoryFormatting";
import { INVENTORY_CATALOG } from "../../utils/inventoryCatalog";

const UNIT_OPTIONS = {
    ingredient: ["g", "kg", "mL", "L", "pcs"],
    material: ["pcs", "pack", "box", "roll", "meter"],
};

function emptyItem(category) {
    return {
        name: "",
        category,
        unit: "",
        minimum_stock_level: "",
        is_active: true,
        initial_quantity: "",
        initial_stock_reason: "Opening stock",
    };
}

export default function InventoryItemForm({ item, defaultCategory, items = [], saving, onSave, onCancel }) {
    const [values, setValues] = useState(() => emptyItem(defaultCategory));
    const [minimumDirty, setMinimumDirty] = useState(false);
    const [catalogChoice, setCatalogChoice] = useState("");

    useEffect(() => {
        setValues(item ? {
            name: item.name,
            category: item.category,
            unit: item.unit,
            minimum_stock_level: formatInventoryInput(item.minimum_stock_level),
            is_active: item.is_active,
        } : emptyItem(defaultCategory));
        setMinimumDirty(false);
        setCatalogChoice("");
    }, [item, defaultCategory]);

    const update = (event) => {
        const { name, value, type, checked } = event.target;
        if (name === "minimum_stock_level") setMinimumDirty(true);
        setValues((current) => {
            if (name === "category") {
                const nextUnit = UNIT_OPTIONS[value].includes(current.unit) ? current.unit : "";
                return { ...current, category: value, unit: nextUnit };
            }
            return { ...current, [name]: type === "checkbox" ? checked : value };
        });
    };

    const submit = (event) => {
        event.preventDefault();
        const payload = {
            name: values.name.trim(),
            category: values.category,
            unit: values.unit.trim(),
        };
        if (!item || minimumDirty) payload.minimum_stock_level = values.minimum_stock_level;
        if (item) {
            payload.is_active = values.is_active;
        } else {
            payload.initial_quantity = values.initial_quantity || "0.000";
            payload.initial_stock_reason = values.initial_stock_reason.trim();
        }
        onSave(payload);
    };

    const availableUnits = [...UNIT_OPTIONS[values.category]];
    if (item && item.category === values.category && item.unit && !availableUnits.includes(item.unit)) {
        availableUnits.push(item.unit);
    }
    const availableCatalog = INVENTORY_CATALOG.filter((entry) =>
        entry.category === values.category && !items.some((existing) => existing.name.trim().toLowerCase() === entry.name.toLowerCase()),
    );
    const selectCatalogItem = (event) => {
        const name = event.target.value;
        setCatalogChoice(name);
        if (!name) return;
        const entry = INVENTORY_CATALOG.find((candidate) => candidate.name === name);
        const units = entry?.units || [];
        setValues((current) => ({ ...current, name, unit: units.includes(current.unit) ? current.unit : (units[0] || "") }));
    };

    return (
        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-[#E6CCA2] bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-black">{item ? "Edit inventory item" : "Add ingredient or material"}</h2>
                <button type="button" onClick={onCancel} className="text-sm font-bold text-[#8C6D58]">Close</button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
                {!item && <label className="text-sm font-bold sm:col-span-2">Start from a common supply (optional)
                    <select value={catalogChoice} onChange={selectCatalogItem} className="mt-1 w-full rounded-lg border border-[#E6CCA2] bg-white p-2.5 font-normal">
                        <option value="">Choose a suggested item or create a custom one</option>
                        {availableCatalog.map((entry) => <option key={entry.name} value={entry.name}>{entry.name}</option>)}
                    </select>
                    <span className="mt-1 block text-xs font-normal text-[#8C6D58]">Suggestions do not create inventory until you save. Existing inventory items are hidden to prevent duplicates.</span>
                </label>}
                <label className="text-sm font-bold">Name
                    <input name="name" value={values.name} onChange={update} required maxLength={150} className="mt-1 w-full rounded-lg border border-[#E6CCA2] p-2.5 font-normal" />
                </label>
                <label className="text-sm font-bold">Category
                    <select name="category" value={values.category} onChange={update} className="mt-1 w-full rounded-lg border border-[#E6CCA2] bg-white p-2.5 font-normal">
                        <option value="ingredient">Ingredient</option>
                        <option value="material">Material and packaging</option>
                    </select>
                </label>
                <label className="text-sm font-bold">Measurement unit
                    <select name="unit" value={values.unit} onChange={update} required className="mt-1 w-full rounded-lg border border-[#E6CCA2] bg-white p-2.5 font-normal">
                        <option value="">Select a unit</option>
                        {availableUnits.map((unit) => <option key={unit} value={unit}>{unit}{item?.unit === unit && !UNIT_OPTIONS[values.category].includes(unit) ? " (existing unit)" : ""}</option>)}
                    </select>
                </label>
                <label className="text-sm font-bold">Minimum stock level ({values.unit || "unit"})
                    <input name="minimum_stock_level" type="number" min="0" step="0.01" value={values.minimum_stock_level} onChange={update} onWheel={(event) => event.currentTarget.blur()} placeholder="e.g. 0.5" required className="mt-1 w-full rounded-lg border border-[#E6CCA2] p-2.5 font-normal" />
                </label>
                {!item && <>
                    <label className="text-sm font-bold">Opening quantity ({values.unit || "unit"})
                        <input name="initial_quantity" type="number" min="0" step="0.01" value={values.initial_quantity} onChange={update} onWheel={(event) => event.currentTarget.blur()} placeholder="e.g. 10" className="mt-1 w-full rounded-lg border border-[#E6CCA2] p-2.5 font-normal" />
                    </label>
                    <label className="text-sm font-bold">Opening stock reason
                        <input name="initial_stock_reason" value={values.initial_stock_reason} onChange={update} maxLength={500} className="mt-1 w-full rounded-lg border border-[#E6CCA2] p-2.5 font-normal" />
                    </label>
                </>}
                {item && <label className="flex items-center gap-2 self-end pb-2 text-sm font-bold">
                    <input name="is_active" type="checkbox" checked={values.is_active} onChange={update} /> Active for recipes
                </label>}
            </div>
            {item && values.unit !== item.unit && <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Changing the unit does not convert current stock, recipe quantities, transaction amounts, or saved order snapshots. The backend blocks unit changes once history or recipe/order references exist.</p>}
            <p className="text-xs text-[#8C6D58]">Current quantity is changed only through a recorded stock adjustment.</p>
            <div className="flex justify-end gap-2">
                <button type="button" onClick={onCancel} className="rounded-lg border border-[#E6CCA2] px-4 py-2 text-sm font-bold">Cancel</button>
                <button disabled={saving} className="rounded-lg bg-[#6E473B] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? "Saving..." : "Save item"}</button>
            </div>
        </form>
    );
}
