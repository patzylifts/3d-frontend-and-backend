import { useEffect, useMemo, useState } from "react";
import { ChevronDown, History, Plus, ReceiptText } from "lucide-react";
import { authFetch } from "../../utils/auth";
import { useCustomerDialog } from "../../context/CustomerDialogContext";

const BASEURL = import.meta.env.VITE_DJANGO_BASE_URL;
const blankLine = () => ({ description: "", reason: "", quantity: "1", unit_price: "" });
const money = (value) => `₱${Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function QuotationRevision({ quotation, expanded = false }) {
    return <details open={expanded} className="group/revision text-sm">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-3 hover:bg-[#FCF8EE]">
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 py-2">
                <strong>Revision {quotation.revision_number}</strong>
                <span className="text-xs font-bold uppercase text-stone-600">{quotation.status}</span>
            </span>
            <strong className="tabular-nums">{money(quotation.amount)}</strong>
            <ChevronDown size={16} className="shrink-0 text-[#92430F] group-open/revision:rotate-180" aria-hidden />
        </summary>
        <div className="mx-3 divide-y divide-stone-100 border-t border-[#EEE6DA]">
            {(quotation.lines || []).map((line) => <div key={line.id} className="py-2">
                <div className="flex justify-between gap-3">
                    <span>{line.description} × {line.quantity}</span>
                    <strong className="tabular-nums">{money(line.line_total)}</strong>
                </div>
                {line.reason && <p className="text-xs text-stone-600">{line.reason}</p>}
            </div>)}
        </div>
    </details>;
}

export default function AdminQuotationPanel({ orderId, status, quotations = [], onQuotationSent, children }) {
    const { showAlert, showConfirm } = useCustomerDialog();
    const [lines, setLines] = useState([blankLine()]);
    const [draftId, setDraftId] = useState(null);
    const [submitting, setSubmitting] = useState(false);
    const canEdit = ["pending_review", "awaiting_customer_response"].includes(status);
    const draft = quotations.find((quotation) => quotation.status === "draft");
    const [latest, ...previous] = quotations.filter((quotation) => quotation.status !== "draft").reverse();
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

    return <section className="w-full min-w-0 space-y-3 rounded-2xl border border-[#E6CCA2] bg-[#FFF9ED] p-4 sm:p-6">
        <header>
            <h2 className="flex items-center gap-2 font-black uppercase">
                <ReceiptText size={21} className="shrink-0 text-[#A25A25]" aria-hidden />
                Cake quotation
            </h2>
            {canEdit && !latest && <p className="mt-1 text-xs text-stone-600">Prepare an itemized cost breakdown for the customer.</p>}
        </header>
        {latest && <div className="rounded-lg border border-[#E6CCA2] bg-white">
            <QuotationRevision key={latest.id} quotation={latest} expanded={!canEdit} />
        </div>}
        {canEdit && <div className="min-w-0 space-y-3">
            {latest && <h3 className="text-sm font-bold">{draft ? "Saved draft" : "New revision"}</h3>}
            {lines.map((line, index) => <div key={index} className="min-w-0 space-y-2 border-t border-[#E6CCA2] pt-3 first:border-0 first:pt-0">
                <input value={line.description} onChange={(event) => updateLine(index, "description", event.target.value)}
                    placeholder="Item / charge description" aria-label="Item / charge description" maxLength={200}
                    className="block w-full min-w-0 rounded-lg border border-[#E6CCA2] bg-white px-3 py-2 text-sm placeholder:text-stone-500" disabled={submitting} />
                <input value={line.reason} onChange={(event) => updateLine(index, "reason", event.target.value)}
                    placeholder="Reason / explanation for customer" aria-label="Reason / explanation for customer"
                    className="block w-full min-w-0 rounded-lg border border-[#E6CCA2] bg-white px-3 py-2 text-sm placeholder:text-stone-500" disabled={submitting} />
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                    <label className="flex min-w-0 flex-1 flex-col gap-1 whitespace-nowrap text-xs font-bold sm:flex-row sm:items-center sm:gap-2">
                        Quantity
                        <input type="number" min="0.001" step="0.001" value={line.quantity} onChange={(event) => updateLine(index, "quantity", event.target.value)} onWheel={(event) => event.currentTarget.blur()}
                            className="w-full min-w-0 rounded-lg border border-[#E6CCA2] bg-white px-2 py-2 text-sm sm:max-w-20" disabled={submitting} />
                    </label>
                    <label className="flex min-w-0 flex-1 flex-col gap-1 whitespace-nowrap text-xs font-bold sm:flex-row sm:items-center sm:gap-2">
                        Unit price
                        <input type="number" min="0" step="0.01" value={line.unit_price} onChange={(event) => updateLine(index, "unit_price", event.target.value)} onWheel={(event) => event.currentTarget.blur()}
                            placeholder="0.00" className="w-full min-w-0 rounded-lg border border-[#E6CCA2] bg-white px-2 py-2 text-sm placeholder:text-stone-500" disabled={submitting} />
                    </label>
                    <button type="button" onClick={() => setLines((current) => current.filter((_, i) => i !== index))}
                        className="self-end rounded-lg border border-red-200 bg-red-50 px-2 py-2 text-xs font-bold text-red-700 hover:bg-red-100 disabled:opacity-60 sm:self-center"
                        disabled={submitting || lines.length === 1}>Remove</button>
                </div>
            </div>)}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" onClick={() => setLines((current) => [...current, blankLine()])}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E6CCA2] px-2 py-1.5 text-xs font-bold hover:bg-white" disabled={submitting}>
                    <Plus size={14} aria-hidden /> Add quotation line
                </button>
                <strong className="ml-auto text-sm tabular-nums">Total: {money(total)}</strong>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => submit("save_draft")} disabled={submitting}
                    className="rounded-lg border border-[#6E473B] px-2 py-2 text-xs font-bold text-[#6E473B] hover:bg-white sm:px-3">
                    {submitting ? "Saving..." : "Save draft"}
                </button>
                <button type="button" onClick={() => submit("publish")} disabled={submitting}
                    className="rounded-lg border border-transparent bg-[#542E19] px-2 py-2 text-xs font-bold text-white hover:bg-[#6E473B] sm:px-3">Publish quotation</button>
                {!latest && children}
            </div>
        </div>}
        {previous.length > 0 && <details key={latest.id} className="group/history border-t border-[#E6CCA2]">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-xs font-bold text-[#92430F] hover:underline">
                <History size={16} aria-hidden />
                Previous revisions ({previous.length})
                <ChevronDown size={16} className="ml-auto group-open/history:rotate-180" aria-hidden />
            </summary>
            <div className="max-h-64 divide-y divide-[#EEE6DA] overflow-y-auto rounded-lg border border-[#E6CCA2] bg-white">
                {previous.map((quotation) => <QuotationRevision key={quotation.id} quotation={quotation} />)}
            </div>
        </details>}
    </section>;
}
