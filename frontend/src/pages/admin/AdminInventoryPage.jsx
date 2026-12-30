import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useCustomerDialog } from "../../context/CustomerDialogContext";
import InventoryAdjustmentForm from "../../components/admin/InventoryAdjustmentForm";
import InventoryItemForm from "../../components/admin/InventoryItemForm";
import InventoryTransactionHistory from "../../components/admin/InventoryTransactionHistory";
import AdminBuilderRecipes from "../../components/admin/AdminBuilderRecipes";
import {
    adjustInventoryItem,
    createInventoryItem,
    deleteInventoryItem,
    getInventoryItems,
    getInventoryTransactions,
    updateInventoryItem,
} from "../../services/inventoryApi";
import { formatInventoryQuantity } from "../../utils/inventoryFormatting";

const CATEGORY_TABS = [
    { value: "ingredient", label: "Ingredients" },
    { value: "material", label: "Materials" },
];

function protectedDeleteReason(item) {
    if (item.deletion_block_reason) return item.deletion_block_reason;
    const reasons = [];
    if (item.transaction_count) reasons.push(`${item.transaction_count} transaction(s)`);
    if (item.recipe_reference_count) reasons.push(`${item.recipe_reference_count} recipe reference(s)`);
    if (item.order_snapshot_count) reasons.push(`${item.order_snapshot_count} historical order snapshot(s)`);
    return `This item has ${reasons.join(", ")}. Inventory history and references are preserved, so it cannot be deleted. Deactivate it instead.`;
}

export default function AdminInventoryPage() {
    const baseUrl = import.meta.env.VITE_DJANGO_BASE_URL;
    const { showAlert, showConfirm } = useCustomerDialog();
    const [items, setItems] = useState([]);
    const [activeCategory, setActiveCategory] = useState("ingredient");
    const [selectedIds, setSelectedIds] = useState([]);
    const [selectedItemId, setSelectedItemId] = useState("");
    const [transactions, setTransactions] = useState([]);
    const [showItemForm, setShowItemForm] = useState(false);
    const [editingItem, setEditingItem] = useState(null);
    const [adjustingItem, setAdjustingItem] = useState(null);
    const [loadingItems, setLoadingItems] = useState(true);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [saving, setSaving] = useState(false);
    const [bulkWorking, setBulkWorking] = useState(false);
    const [busyItemId, setBusyItemId] = useState(null);
    const [refreshHistory, setRefreshHistory] = useState(0);
    const [error, setError] = useState("");
    const [activeSection, setActiveSection] = useState("items");

    const visibleItems = useMemo(
        () => items.filter((item) => item.category === activeCategory),
        [items, activeCategory],
    );
    const selectedItem = items.find((item) => String(item.id) === String(selectedItemId)) || null;
    const selectedItems = visibleItems.filter((item) => selectedIds.includes(item.id));
    const lowStockCount = items.filter((item) => Number(item.quantity) <= Number(item.minimum_stock_level)).length;
    const allVisibleSelected = visibleItems.length > 0 && visibleItems.every((item) => selectedIds.includes(item.id));

    const loadItems = useCallback(async () => {
        setLoadingItems(true);
        try {
            setItems(await getInventoryItems(baseUrl));
        } catch (loadError) {
            setError(loadError.message || "Unable to load inventory items.");
        } finally {
            setLoadingItems(false);
        }
    }, [baseUrl]);

    useEffect(() => { loadItems(); }, [loadItems]);

    useEffect(() => {
        if (!error) return;
        const message = error;
        setError("");
        showAlert(message, { title: "Inventory request failed", tone: "error" });
    }, [error, showAlert]);

    useEffect(() => {
        if (activeSection === "transactions" || activeSection === "overview") {
            let current = true;
            setLoadingHistory(true);
            getInventoryTransactions(baseUrl)
                .then((rows) => current && setTransactions(rows))
                .catch((loadError) => current && setError(loadError.message || "Unable to load transaction history."))
                .finally(() => current && setLoadingHistory(false));
            return () => { current = false; };
        }
        if (activeSection !== "items" || !selectedItemId) {
            setTransactions([]);
            return;
        }
        let current = true;
        setLoadingHistory(true);
        getInventoryTransactions(baseUrl, selectedItemId)
            .then((rows) => current && setTransactions(rows))
            .catch((loadError) => current && setError(loadError.message || "Unable to load transaction history."))
            .finally(() => current && setLoadingHistory(false));
        return () => { current = false; };
    }, [activeSection, baseUrl, selectedItemId, refreshHistory]);

    const saveItem = async (values) => {
        if (saving) return;
        setSaving(true);
        try {
            const wasEditing = Boolean(editingItem);
            const saved = wasEditing
                ? await updateInventoryItem(baseUrl, editingItem.id, values)
                : await createInventoryItem(baseUrl, values);
            await loadItems();
            setSelectedItemId(String(saved.id));
            setShowItemForm(false);
            setEditingItem(null);
            await showAlert(wasEditing ? "Inventory item updated." : "Inventory item created.", {
                title: "Inventory saved",
                tone: "success",
            });
        } catch (saveError) {
            await showAlert(saveError.message || "Unable to save this inventory item.", {
                title: "Unable to save inventory",
                tone: "error",
            });
        } finally {
            setSaving(false);
        }
    };

    const adjustItem = async (values, resetForm) => {
        if (saving || !adjustingItem) return;
        setSaving(true);
        try {
            await adjustInventoryItem(baseUrl, adjustingItem.id, values);
            await loadItems();
            setRefreshHistory((value) => value + 1);
            setAdjustingItem(null);
            resetForm();
            await showAlert("Stock adjustment recorded in transaction history.", {
                title: "Stock updated",
                tone: "success",
            });
        } catch (adjustError) {
            await showAlert(adjustError.message || "Unable to record this adjustment.", {
                title: "Stock adjustment failed",
                tone: "error",
            });
        } finally {
            setSaving(false);
        }
    };

    const toggleActive = async (item) => {
        if (busyItemId !== null || bulkWorking) return;
        const nextActive = !item.is_active;
        const confirmed = await showConfirm(
            `${nextActive ? "Activate" : "Deactivate"} ${item.name}? ${nextActive ? "It will be available for new product recipes." : "Existing recipes and order snapshots will remain preserved."}`,
            {
                title: `${nextActive ? "Activate" : "Deactivate"} inventory item?`,
                tone: nextActive ? "info" : "danger",
                confirmLabel: nextActive ? "Activate" : "Deactivate",
            },
        );
        if (!confirmed) return;

        setBusyItemId(item.id);
        try {
            await updateInventoryItem(baseUrl, item.id, { is_active: nextActive });
            await loadItems();
            await showAlert(`${item.name} ${nextActive ? "activated" : "deactivated"}.`, {
                title: "Inventory updated",
                tone: "success",
            });
        } catch (updateError) {
            await showAlert(updateError.message || "Unable to update this item.", {
                title: "Inventory update failed",
                tone: "error",
            });
        } finally {
            setBusyItemId(null);
        }
    };

    const deleteOne = async (item) => {
        if (!item.can_delete) {
            await showAlert(protectedDeleteReason(item), {
                title: "Deletion unavailable",
                tone: "error",
            });
            return;
        }
        if (busyItemId !== null || bulkWorking) return;
        const confirmed = await showConfirm(
            `Permanently delete ${item.name}? A lone verified opening-stock transaction will be removed with the item. Manual adjustments, stock usage, recipe references, and order snapshots are preserved and block deletion.`,
            { title: "Delete unused inventory item?", tone: "danger", confirmLabel: "Delete item" },
        );
        if (!confirmed) return;

        setBusyItemId(item.id);
        try {
            await deleteInventoryItem(baseUrl, item.id);
            setSelectedIds((current) => current.filter((id) => id !== item.id));
            if (String(item.id) === String(selectedItemId)) setSelectedItemId("");
            await loadItems();
            const message = item.transaction_count === 1
                ? `${item.name} was deleted. Its unused opening-stock transaction was removed with it.`
                : `${item.name} was deleted. It had no transaction history or recipe/order references.`;
            await showAlert(message, { title: "Item deleted", tone: "success" });
        } catch (deleteError) {
            await showAlert(deleteError.message || "The item could not be deleted.", {
                title: "Unable to delete inventory item",
                tone: "error",
            });
        } finally {
            setBusyItemId(null);
        }
    };

    const bulkDeactivate = async () => {
        if (!selectedItems.length || bulkWorking) return;
        const confirmed = await showConfirm(
            `Deactivate ${selectedItems.length} selected item(s)? Their transaction history, recipes, and order snapshots will remain preserved.`,
            { title: "Deactivate selected items?", tone: "danger", confirmLabel: "Deactivate selected" },
        );
        if (!confirmed) return;

        setBulkWorking(true);
        const succeeded = [];
        const alreadyInactive = [];
        const failed = [];
        try {
            for (const item of selectedItems) {
                if (!item.is_active) {
                    alreadyInactive.push(item.name);
                    continue;
                }
                try {
                    await updateInventoryItem(baseUrl, item.id, { is_active: false });
                    succeeded.push(item.name);
                } catch (requestError) {
                    failed.push(`${item.name}: ${requestError.message}`);
                }
            }
            setSelectedIds([]);
            await loadItems();
            const summary = [
                succeeded.length ? `Deactivated: ${succeeded.join(", ")}` : "No items were deactivated.",
                ...(alreadyInactive.length ? [`Already inactive: ${alreadyInactive.join(", ")}`] : []),
                ...failed.map((message) => `Failed: ${message}`),
            ].join("\n");
            await showAlert(summary, {
                title: failed.length ? "Bulk deactivation completed with errors" : "Items deactivated",
                tone: failed.length ? "error" : "success",
            });
        } finally {
            setBulkWorking(false);
        }
    };

    const bulkDelete = async () => {
        if (!selectedItems.length || bulkWorking) return;
        const deletableCount = selectedItems.filter((item) => item.can_delete).length;
        const blockedCount = selectedItems.length - deletableCount;
        const confirmed = await showConfirm(
            `Delete eligible items among the ${selectedItems.length} selected? ${blockedCount} item(s) with non-opening or used transaction history, recipe references, or order snapshots will be skipped and reported.`,
            { title: "Delete selected inventory items?", tone: "danger", confirmLabel: "Delete eligible items" },
        );
        if (!confirmed) return;

        setBulkWorking(true);
        const deleted = [];
        const failures = [];
        try {
            for (const item of selectedItems) {
                if (!item.can_delete) {
                    failures.push(`${item.name}: ${protectedDeleteReason(item)}`);
                    continue;
                }
                try {
                    await deleteInventoryItem(baseUrl, item.id);
                    deleted.push(item.transaction_count === 1
                        ? `${item.name} (unused opening-stock transaction removed)`
                        : `${item.name} (no history or references)`);
                } catch (requestError) {
                    failures.push(`${item.name}: ${requestError.message}`);
                }
            }
            setSelectedIds([]);
            if (selectedItems.some((item) => String(item.id) === String(selectedItemId))) setSelectedItemId("");
            await loadItems();
            const summary = [
                deleted.length ? `Deleted safely: ${deleted.join(", ")}` : "No items were deleted.",
                ...failures.map((message) => `Not deleted: ${message}`),
            ].join("\n");
            await showAlert(summary, {
                title: failures.length ? "Bulk deletion completed with skipped items" : "Items deleted",
                tone: failures.length ? "error" : "success",
            });
        } finally {
            setBulkWorking(false);
        }
    };

    const beginEdit = (item) => {
        setEditingItem(item);
        setShowItemForm(true);
        setAdjustingItem(null);
    };

    const beginCreate = () => {
        setEditingItem(null);
        setShowItemForm(true);
        setAdjustingItem(null);
    };

    const chooseCategory = (category) => {
        setActiveCategory(category);
        setSelectedIds([]);
        const first = items.find((item) => item.category === category);
        setSelectedItemId(first ? String(first.id) : "");
    };

    const toggleSelected = (itemId) => {
        setSelectedIds((current) => current.includes(itemId)
            ? current.filter((id) => id !== itemId)
            : [...current, itemId]);
    };

    return (
        <main className="min-h-screen bg-[#FCF8EE] px-4 py-8 text-[#3D251E]">
            <div className="mx-auto max-w-7xl space-y-6">
                <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                    <div>
                        <h1 className="text-3xl font-black">Inventory Management</h1>
                        <p className="mt-1 text-sm text-[#8C6D58]">Track ingredients and materials. Record every quantity change with a reason.</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={beginCreate} className="rounded-xl bg-[#AD4313] px-4 py-2.5 text-sm font-bold text-white">Add inventory item</button>
                        <Link to="/admin/inventory-settings" className="rounded-xl border border-[#E6CCA2] bg-white px-4 py-2.5 text-sm font-bold text-[#6E473B]">SMS settings</Link>
                    </div>
                </header>

                <div className="grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-[#E6CCA2] bg-white p-4"><p className="text-xs font-bold uppercase text-[#8C6D58]">Total items</p><p className="mt-1 text-2xl font-black">{items.length}</p></div>
                    <div className="rounded-xl border border-[#E6CCA2] bg-white p-4"><p className="text-xs font-bold uppercase text-[#8C6D58]">At or below minimum</p><p className="mt-1 text-2xl font-black text-amber-700">{lowStockCount}</p></div>
                    <div className="rounded-xl border border-[#E6CCA2] bg-white p-4"><p className="text-xs font-bold uppercase text-[#8C6D58]">Inactive</p><p className="mt-1 text-2xl font-black">{items.filter((item) => !item.is_active).length}</p></div>
                </div>

                <nav aria-label="Inventory sections" className="flex flex-wrap gap-2 rounded-2xl border border-[#E6CCA2] bg-white p-2">
                    {[["overview", "Overview"], ["items", "Inventory items"], ["products", "Product recipes"], ["builder", "3D builder recipes"], ["transactions", "Stock activity"]].map(([key, label]) => <button key={key} type="button" onClick={() => setActiveSection(key)} className={`rounded-xl px-4 py-2 text-sm font-bold ${activeSection === key ? "bg-[#6E473B] text-white" : "text-[#6E473B] hover:bg-[#FFFCF6]"}`}>{label}</button>)}
                </nav>

                {activeSection === "overview" && <section className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
                    <div className="space-y-4">
                        <div className="grid gap-3 sm:grid-cols-2">
                            <div className="rounded-xl border border-[#E6CCA2] bg-white p-4"><p className="text-xs font-bold uppercase text-[#8C6D58]">Active inventory items</p><p className="mt-1 text-2xl font-black">{items.filter((item) => item.is_active).length}</p></div>
                            <div className="rounded-xl border border-[#E6CCA2] bg-white p-4"><p className="text-xs font-bold uppercase text-[#8C6D58]">Low stock</p><p className="mt-1 text-2xl font-black text-amber-700">{items.filter((item) => item.is_active && Number(item.quantity) > 0 && Number(item.quantity) <= Number(item.minimum_stock_level)).length}</p></div>
                            <div className="rounded-xl border border-[#E6CCA2] bg-white p-4"><p className="text-xs font-bold uppercase text-[#8C6D58]">Out of stock</p><p className="mt-1 text-2xl font-black text-red-700">{items.filter((item) => item.is_active && Number(item.quantity) <= 0).length}</p></div>
                            <div className="rounded-xl border border-[#E6CCA2] bg-white p-4"><p className="text-xs font-bold uppercase text-[#8C6D58]">Need replenishment</p><p className="mt-1 text-2xl font-black">{items.filter((item) => item.is_active && Number(item.quantity) <= Number(item.minimum_stock_level)).length}</p></div>
                        </div>
                        <div className="rounded-xl border border-[#E6CCA2] bg-white p-4">
                            <h2 className="font-black">Items to replenish</h2>
                            <div className="mt-3 space-y-2">{items.filter((item) => item.is_active && Number(item.quantity) <= Number(item.minimum_stock_level)).length ? items.filter((item) => item.is_active && Number(item.quantity) <= Number(item.minimum_stock_level)).slice(0, 8).map((item) => <div key={item.id} className="flex flex-wrap justify-between gap-2 border-t border-[#EFE4D1] pt-2 text-sm"><span className="font-semibold">{item.name}</span><span className="text-amber-800">{formatInventoryQuantity(item.quantity)} {item.unit} left · minimum {formatInventoryQuantity(item.minimum_stock_level)}</span></div>) : <p className="text-sm text-[#8C6D58]">Everything is above its minimum stock level.</p>}</div>
                        </div>
                    </div>
                    <div className="rounded-xl border border-[#E6CCA2] bg-white p-4"><h2 className="font-black">Recent stock activity</h2>{loadingHistory ? <p className="mt-3 text-sm">Loading activity...</p> : transactions.length ? <div className="mt-3 divide-y divide-[#EFE4D1]">{transactions.slice(0, 8).map((row) => <div key={row.id} className="py-2 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{row.inventory_item_name}</strong><span className={Number(row.quantity_change) < 0 ? "font-bold text-red-700" : "font-bold text-green-700"}>{Number(row.quantity_change) > 0 ? "+" : ""}{formatInventoryQuantity(row.quantity_change)} {row.unit}</span></div><p className="text-xs text-[#8C6D58]">{row.transaction_type_display || row.transaction_type} · {row.reason}</p></div>)}</div> : <p className="mt-3 text-sm text-[#8C6D58]">No stock activity has been recorded yet.</p>}<button type="button" onClick={() => setActiveSection("transactions")} className="mt-3 text-sm font-bold text-[#6E473B] underline">View all stock activity</button></div>
                </section>}
                {activeSection === "products" && <section className="rounded-2xl border border-[#E6CCA2] bg-white p-5"><h2 className="font-black">Standard product recipes</h2><p className="mt-1 text-sm text-[#8C6D58]">Set ingredients and amounts per cake in the product editor. Saved order snapshots are used for stock deduction.</p><Link to="/admin/products" className="mt-4 inline-flex rounded-lg bg-[#6E473B] px-4 py-2 text-sm font-bold text-white">Open product management</Link></section>}
                {activeSection === "builder" && <AdminBuilderRecipes />}
                {activeSection === "items" && showItemForm && <InventoryItemForm item={editingItem} items={items} defaultCategory={activeCategory} saving={saving} onSave={saveItem} onCancel={() => { setShowItemForm(false); setEditingItem(null); }} />}
                {activeSection === "items" && adjustingItem && <InventoryAdjustmentForm item={adjustingItem} saving={saving} onAdjust={adjustItem} onCancel={() => setAdjustingItem(null)} />}

                {activeSection === "items" && <section className="overflow-hidden rounded-2xl border border-[#E6CCA2] bg-white shadow-sm">
                    <div className="border-b border-[#E6CCA2] p-5">
                        <h2 className="text-lg font-black">Inventory items</h2>
                        <p className="text-sm text-[#8C6D58]">Current quantity is read-only here; use a recorded adjustment to change stock.</p>
                    </div>
                    <div role="tablist" aria-label="Inventory categories" className="flex border-b border-[#E6CCA2] bg-[#FFFCF6] px-4">
                        {CATEGORY_TABS.map((tab) => {
                            const active = activeCategory === tab.value;
                            const count = items.filter((item) => item.category === tab.value).length;
                            return <button key={tab.value} type="button" role="tab" aria-selected={active} onClick={() => chooseCategory(tab.value)} className={`border-b-2 px-4 py-3 text-sm font-bold ${active ? "border-[#AD4313] text-[#6E473B]" : "border-transparent text-[#8C6D58] hover:text-[#6E473B]"}`}>
                                {tab.label} <span className="ml-1 text-xs">({count})</span>
                            </button>;
                        })}
                    </div>
                    {selectedItems.length > 0 && <div className="flex flex-col justify-between gap-3 border-b border-[#E6CCA2] bg-white p-4 sm:flex-row sm:items-center">
                        <p className="text-sm font-semibold">{selectedItems.length} selected</p>
                        <div className="flex flex-wrap gap-2">
                            <button type="button" disabled={bulkWorking || busyItemId !== null} onClick={bulkDeactivate} className="rounded-lg border border-[#E6CCA2] px-3 py-2 text-xs font-bold disabled:opacity-50">Deactivate selected</button>
                            <button type="button" disabled={bulkWorking || busyItemId !== null} onClick={bulkDelete} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-50">Delete eligible selected</button>
                            <button type="button" onClick={() => setSelectedIds([])} className="px-3 py-2 text-xs font-bold text-[#8C6D58]">Clear selection</button>
                        </div>
                    </div>}
                    {loadingItems ? <p className="p-5 text-sm">Loading inventory...</p> : visibleItems.length === 0 ? (
                        <p className="p-5 text-sm text-[#8C6D58]">No {activeCategory === "ingredient" ? "ingredients" : "materials"} yet. Add an item to begin.</p>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[980px] text-left text-sm">
                                <thead className="bg-[#FFFCF6] text-xs uppercase text-[#8C6D58]">
                                    <tr>
                                        <th className="p-3"><input type="checkbox" aria-label="Select all visible items" checked={allVisibleSelected} onChange={(event) => setSelectedIds(event.target.checked ? visibleItems.map((item) => item.id) : [])} /></th>
                                        <th className="p-3">Item</th><th className="p-3">Quantity</th><th className="p-3">Minimum</th><th className="p-3">Status</th><th className="p-3">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[#EFE4D1]">
                                    {visibleItems.map((item) => {
                                        const low = Number(item.quantity) <= Number(item.minimum_stock_level);
                                        const busy = busyItemId === item.id || bulkWorking;
                                        return <tr key={item.id} className={String(item.id) === String(selectedItemId) ? "bg-[#FFFCF6]" : ""}>
                                            <td className="p-3"><input type="checkbox" aria-label={`Select ${item.name}`} checked={selectedIds.includes(item.id)} onChange={() => toggleSelected(item.id)} /></td>
                                                <td className="p-3"><div className="flex items-center gap-2"><button type="button" onClick={() => setSelectedItemId(String(item.id))} className="text-left font-bold text-[#6E473B] underline-offset-2 hover:underline">{item.name}</button>{!item.can_delete && <button type="button" onClick={() => showAlert(protectedDeleteReason(item), { title: "Deletion unavailable", tone: "info" })} className="rounded-full bg-stone-100 px-2 py-1 text-[10px] font-bold text-stone-600">Protected history · why?</button>}</div></td>
                                            <td className={`p-3 font-bold ${low ? "text-amber-800" : ""}`}>{formatInventoryQuantity(item.quantity)} {item.unit}{low && <span className="ml-2 rounded-full bg-amber-100 px-2 py-1 text-[10px] uppercase">Low stock</span>}</td>
                                            <td className="p-3">{formatInventoryQuantity(item.minimum_stock_level)} {item.unit}</td>
                                            <td className="p-3"><span className={`rounded-full px-2 py-1 text-xs font-bold ${item.is_active ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-600"}`}>{item.is_active ? "Active" : "Inactive"}</span></td>
                                            <td className="p-3"><div className="flex flex-wrap gap-2">
                                                <button type="button" disabled={busy} onClick={() => { setSelectedItemId(String(item.id)); setAdjustingItem(item); setShowItemForm(false); }} className="rounded-lg border border-[#E6CCA2] px-2.5 py-1.5 text-xs font-bold disabled:opacity-50">Adjust stock</button>
                                                <button type="button" disabled={busy} onClick={() => beginEdit(item)} className="rounded-lg border border-[#E6CCA2] px-2.5 py-1.5 text-xs font-bold disabled:opacity-50">Edit</button>
                                                <button type="button" disabled={busy} onClick={() => toggleActive(item)} className="rounded-lg border border-[#E6CCA2] px-2.5 py-1.5 text-xs font-bold disabled:opacity-50">{item.is_active ? "Deactivate" : "Activate"}</button>
                                                {item.can_delete
                                                    ? <button type="button" disabled={busy} onClick={() => deleteOne(item)} className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-bold text-red-700 disabled:opacity-50">Delete item</button>
                                                    : <span className="self-center text-xs text-[#8C6D58]">Delete unavailable; deactivate instead</span>}
                                            </div></td>
                                        </tr>;
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>}

                {(activeSection === "items" || activeSection === "transactions") && <InventoryTransactionHistory item={activeSection === "items" ? selectedItem : null} transactions={transactions} loading={loadingHistory} />}
            </div>
        </main>
    );
}
