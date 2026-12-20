import { useEffect, useMemo, useState } from "react";
import { authFetch } from "../../utils/auth";
import { useCustomerDialog } from "../../context/CustomerDialogContext";

const BASEURL = import.meta.env.VITE_DJANGO_BASE_URL;
const blankLine = () => ({ description: "", reason: "", quantity: "1", unit_price: "" });
const money = (value) => `₱${Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function AdminQuotationPanel({ orderId, status, quotations = [], onQuotationSent }) {
    const { showAlert, showConfirm } = useCustomerDialog();
    const [lines, setLines] = useState([blankLine()]);
    const [draftId, setDraftId] = useState(null);
    const [submitting, setSubmitting] = useState(false);
    const canEdit = ["pending_review", "awaiting_customer_response"].includes(status);
    const draft = quotations.find((quotation) => quotation.status === "draft");
    const published = [...quotations].reverse().find((quotation) => quotation.status !== "draft");
    const total = useMemo(() => lines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unit_price) || 0), 0), [lines]);

    useEffect(() => {
        if (draft) {
            setDraftId(draft.id);
            setLines(draft.lines?.length ? draft.lines.map(({ description, reason, quantity, unit_price }) => ({ description, reason, quantity: String(quantity), unit_price: String(unit_price) })) : [blankLine()]);
        } else {
            setDraftId(null);
            setLines([blankLine()]);
        }
    }, [draft?.id]);

    const updateLine = (index, field, value) => setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, [field]: value } : line));
    const submit = async (action) => {
        const cleanLines = lines.filter((line) => line.description.trim() && line.unit_price !== "");
        if (action === "publish" && (!cleanLines.length || cleanLines.some((line) => Number(line.unit_price) < 0 || Number(line.quantity) <= 0) || total <= 0)) {
            await showAlert("Add a description and valid quantity and price to at least one line. The published total must be greater than zero.", { title: "Check quotation details", tone: "error" });
            return;
        }
        if (action === "publish" && !(await showConfirm(`Publish this itemized quotation for ${money(total)}? The customer will see its lines on the order page.`, { title: "Publish quotation?", tone: "success", confirmLabel: "Publish quotation" }))) return;
        setSubmitting(true);
        try {
            const response = await authFetch(`${BASEURL}/api/orders/admin/orders/${orderId}/quotation/`, {
                method: "POST", body: JSON.stringify({ action, quotation_id: draftId || undefined, lines: cleanLines.map((line) => ({ ...line, quantity: line.quantity || "1" })) }),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || data.detail || "Unable to save quotation.");
            setDraftId(data.quotation.status === "draft" ? data.quotation.id : null);
            await onQuotationSent?.(data.order);
            await showAlert(action === "publish" ? "The itemized quotation is now visible to the customer." : "Quotation draft saved. The customer cannot see drafts.", { title: action === "publish" ? "Quotation published" : "Draft saved", tone: "success" });
        } catch (error) {
            await showAlert(error.message, { title: "Unable to save quotation", tone: "error" });
        } finally { setSubmitting(false); }
    };

    return <section className="space-y-4 rounded-2xl border border-[#E6CCA2] bg-[#FCF8EE] p-4">
        <header><h3 className="text-xs font-black uppercase tracking-wider text-[#C05A11]">Cake quotation</h3><p className="mt-1 text-xs text-[#A07060]">Prepare an itemized cost breakdown. Drafts stay private; publishing makes the quote available on the customer's order page.</p></header>
        {quotations.filter((quotation) => quotation.status !== "draft").map((quotation) => <article key={quotation.id} className="rounded-xl border border-[#E6CCA2] bg-white p-3">
            <div className="flex justify-between gap-3"><strong>Revision {quotation.revision_number} · {money(quotation.amount)}</strong><span className="text-xs font-bold uppercase">{quotation.status}</span></div>
            <div className="mt-2 divide-y divide-stone-100">{(quotation.lines || []).map((line) => <div key={line.id} className="py-2 text-sm"><div className="flex justify-between gap-3"><span>{line.description} × {line.quantity}</span><strong>{money(line.line_total)}</strong></div>{line.reason && <p className="text-xs text-stone-500">{line.reason}</p>}</div>)}</div>
        </article>)}
        {canEdit && <div className="space-y-3">
            {lines.map((line, index) => <div key={index} className="space-y-2 rounded-xl border border-[#E6CCA2] bg-white p-3">
                <div className="grid gap-2 sm:grid-cols-2"><input value={line.description} onChange={(event) => updateLine(index, "description", event.target.value)} placeholder="Item / charge description" maxLength={200} className="rounded-lg border border-[#E6CCA2] px-3 py-2" disabled={submitting}/><input value={line.reason} onChange={(event) => updateLine(index, "reason", event.target.value)} placeholder="Reason / explanation for customer" className="rounded-lg border border-[#E6CCA2] px-3 py-2" disabled={submitting}/></div>
                <div className="grid grid-cols-[1fr_1fr_auto] gap-2"><label className="text-xs font-bold">Quantity<input type="number" min="0.001" step="0.001" value={line.quantity} onChange={(event) => updateLine(index, "quantity", event.target.value)} className="mt-1 w-full rounded-lg border border-[#E6CCA2] px-3 py-2 text-sm" disabled={submitting}/></label><label className="text-xs font-bold">Unit price<input type="number" min="0" step="0.01" value={line.unit_price} onChange={(event) => updateLine(index, "unit_price", event.target.value)} placeholder="0.00" className="mt-1 w-full rounded-lg border border-[#E6CCA2] px-3 py-2 text-sm" disabled={submitting}/></label><button type="button" onClick={() => setLines((current) => current.filter((_, i) => i !== index))} className="self-end rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-700" disabled={submitting || lines.length === 1}>Remove</button></div>
            </div>)}
            <div className="flex flex-wrap items-center justify-between gap-3"><button type="button" onClick={() => setLines((current) => [...current, blankLine()])} className="rounded-lg border border-[#E6CCA2] bg-white px-3 py-2 text-xs font-bold" disabled={submitting}>Add quotation line</button><strong className="text-lg text-[#6E473B]">Total: {money(total)}</strong></div>
            <div className="flex flex-wrap gap-2"><button type="button" onClick={() => submit("save_draft")} disabled={submitting} className="rounded-lg border border-[#6E473B] px-4 py-2 text-sm font-bold text-[#6E473B]">{submitting ? "Saving..." : "Save draft"}</button><button type="button" onClick={() => submit("publish")} disabled={submitting} className="rounded-lg bg-[#6E473B] px-4 py-2 text-sm font-bold text-white">Publish quotation</button></div>
        </div>}
    </section>;
}
