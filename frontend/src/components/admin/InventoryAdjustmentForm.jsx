import { useState } from "react";
import { formatInventoryQuantity } from "../../utils/inventoryFormatting";

export default function InventoryAdjustmentForm({ item, saving, onAdjust, onCancel }) {
    const [direction, setDirection] = useState("add");
    const [quantity, setQuantity] = useState("");
    const [reason, setReason] = useState("");

    const submit = (event) => {
        event.preventDefault();
        onAdjust({ direction, quantity, reason: reason.trim() }, () => {
            setQuantity("");
            setReason("");
        });
    };

    return (
        <form onSubmit={submit} className="space-y-3 rounded-2xl border border-[#E6CCA2] bg-white p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3">
                <div>
                    <h2 className="text-lg font-black">Adjust {item.name}</h2>
                    <p className="text-sm text-[#8C6D58]">Current: {formatInventoryQuantity(item.quantity)} {item.unit}</p>
                </div>
                <button type="button" onClick={onCancel} className="text-sm font-bold text-[#8C6D58]">Close</button>
            </div>
            <label className="block text-sm font-bold">Adjustment
                <select value={direction} onChange={(event) => setDirection(event.target.value)} className="mt-1 w-full rounded-lg border border-[#E6CCA2] bg-white p-2.5 font-normal">
                    <option value="add">Increase stock</option>
                    <option value="deduct">Decrease stock</option>
                </select>
            </label>
            <label className="block text-sm font-bold">Quantity ({item.unit})
                <input type="number" min="0.01" step="0.01" required value={quantity} onChange={(event) => setQuantity(event.target.value)} onWheel={(event) => event.currentTarget.blur()} className="mt-1 w-full rounded-lg border border-[#E6CCA2] p-2.5 font-normal" />
            </label>
            <label className="block text-sm font-bold">Reason
                <textarea required maxLength={500} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} className="mt-1 w-full rounded-lg border border-[#E6CCA2] p-2.5 font-normal" />
            </label>
            <div className="flex justify-end gap-2">
                <button type="button" onClick={onCancel} className="rounded-lg border border-[#E6CCA2] px-4 py-2 text-sm font-bold">Cancel</button>
                <button disabled={saving} className="rounded-lg bg-[#6E473B] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? "Saving..." : "Record adjustment"}</button>
            </div>
        </form>
    );
}
