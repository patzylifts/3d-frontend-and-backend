import { formatInventoryQuantity } from "../../utils/inventoryFormatting";

export default function InventoryTransactionHistory({ item, transactions, loading }) {
    return (
        <section className="overflow-hidden rounded-2xl border border-[#E6CCA2] bg-white shadow-sm">
            <div className="border-b border-[#E6CCA2] p-5">
                <h2 className="text-lg font-black">Transaction history{item ? `: ${item.name}` : ""}</h2>
                <p className="text-sm text-[#8C6D58]">Records are read-only and preserve the inventory audit trail.</p>
            </div>
            {loading ? <p className="p-5 text-sm">Loading history...</p> : transactions.length === 0 ? (
                <p className="p-5 text-sm text-[#8C6D58]">No transactions recorded for this item.</p>
            ) : (
                <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] text-left text-sm">
                        <thead className="bg-[#FFFCF6] text-xs uppercase text-[#8C6D58]">
                            <tr><th className="p-3">Date</th><th className="p-3">Type</th><th className="p-3">Change</th><th className="p-3">Reason</th><th className="p-3">Recorded by</th></tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFE4D1]">
                            {transactions.map((row) => (
                                <tr key={row.id}>
                                    <td className="whitespace-nowrap p-3">{new Date(row.created_at).toLocaleString()}</td>
                                    <td className="p-3">{row.inventory_item_name && !item ? <span className="font-semibold">{row.inventory_item_name} · </span> : null}{row.transaction_type.replaceAll("_", " ")}</td>
                                    <td className={`whitespace-nowrap p-3 font-bold ${String(row.quantity_change).startsWith("-") ? "text-red-700" : "text-green-700"}`}>{formatInventoryQuantity(row.quantity_change)} {row.unit || item?.unit || ""}</td>
                                    <td className="max-w-sm p-3">{row.reason}</td>
                                    <td className="p-3">{row.actor_name || "System"}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
}
