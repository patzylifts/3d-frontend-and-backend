import { useEffect, useState } from "react";
import { getInventoryItems } from "../../services/inventoryApi";

export default function RecipeRequirementsEditor({ baseUrl, requirements, onChange }) {
    const [inventoryItems, setInventoryItems] = useState([]);
    const [loadError, setLoadError] = useState("");

    useEffect(() => {
        let current = true;
        getInventoryItems(baseUrl)
            .then((items) => current && setInventoryItems(items))
            .catch((error) => current && setLoadError(error.message));
        return () => { current = false; };
    }, [baseUrl]);

    const addRequirement = () => onChange([
        ...requirements,
        { inventory_item: "", required_quantity: "", inventory_item_name: "", category: "", unit: "" },
    ]);

    const updateRequirement = (index, field, value) => {
        const next = [...requirements];
        if (field === "inventory_item") {
            const item = inventoryItems.find((candidate) => String(candidate.id) === String(value));
            next[index] = {
                ...next[index],
                inventory_item: value,
                inventory_item_name: item?.name || "",
                category: item?.category || "",
                unit: item?.unit || "",
            };
        } else {
            next[index] = { ...next[index], [field]: value };
        }
        onChange(next);
    };

    return (
        <section className="rounded-xl border border-[#E6CCA2] bg-[#FFFCF6] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h3 className="font-black text-[#6E473B]">Ingredients and materials</h3>
                    <p className="text-xs text-[#8C6D58]">Quantities are for one complete sellable product unit.</p>
                </div>
                <button type="button" onClick={addRequirement} className="rounded-lg bg-[#6E473B] px-3 py-2 text-xs font-bold text-white">
                    Add requirement
                </button>
            </div>
            {loadError && <p role="alert" className="mb-3 text-sm text-red-700">{loadError}</p>}
            {requirements.length === 0 ? (
                <p className="rounded-lg bg-amber-50 p-3 text-sm font-semibold text-amber-800">No recipe requirements assigned. Orders for this product will not have inventory recipe snapshots.</p>
            ) : (
                <div className="space-y-3">
                    {requirements.map((row, index) => (
                        <div key={`${index}-${row.inventory_item}`} className="grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(120px,0.7fr)_auto]">
                            <div>
                                <label className="mb-1 block text-xs font-bold text-[#6E473B]">Inventory item</label>
                                <select required value={row.inventory_item} onChange={(event) => updateRequirement(index, "inventory_item", event.target.value)} className="w-full rounded-lg border border-[#E6CCA2] bg-white p-2.5 text-sm">
                                    <option value="">Select item</option>
                                    {inventoryItems.map((item) => (
                                        <option key={item.id} value={item.id}>{item.name} · {item.category === "ingredient" ? "Ingredient" : "Material"}{item.is_active ? "" : " · Inactive"}</option>
                                    ))}
                                </select>
                                {row.inventory_item && <p className="mt-1 text-xs text-[#8C6D58]">{row.category === "ingredient" ? "Ingredient" : "Material and packaging"}</p>}
                            </div>
                            <div>
                                <label className="mb-1 block text-xs font-bold text-[#6E473B]">Required quantity</label>
                                <div className="flex">
                                    <input required min="0.001" step="0.001" type="number" value={row.required_quantity} onChange={(event) => updateRequirement(index, "required_quantity", event.target.value)} onWheel={(event) => event.currentTarget.blur()} className="min-w-0 flex-1 rounded-l-lg border border-r-0 border-[#E6CCA2] bg-white p-2.5 text-sm" />
                                    <span className="flex min-w-14 items-center justify-center rounded-r-lg border border-[#E6CCA2] bg-[#F5EEDD] px-2 text-xs font-bold text-[#6E473B]">{row.unit || "unit"}</span>
                                </div>
                            </div>
                            <div className="flex items-end">
                                <button type="button" onClick={() => onChange(requirements.filter((_, rowIndex) => rowIndex !== index))} className="w-full rounded-lg border border-red-200 px-3 py-2.5 text-xs font-bold text-red-700">Remove</button>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </section>
    );
}
