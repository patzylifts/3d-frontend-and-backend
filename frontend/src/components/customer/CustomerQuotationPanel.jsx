import { useState } from "react";
import { authFetch } from "../../utils/auth";
import { useCustomerDialog } from "../../context/CustomerDialogContext";

const BASEURL = import.meta.env.VITE_DJANGO_BASE_URL;
const money = (amount) => `₱${Number(amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const quantity = (amount) => Number(amount || 0).toLocaleString(undefined, { maximumFractionDigits: 3 });

const STATUS_LABELS = {
    pending: "Awaiting your approval",
    accepted: "Accepted",
    rejected: "Declined — back with the bakery for review",
    replaced: "Replaced by a newer revision",
};

function QuotationLines({ quotation }) {
    return <div className="divide-y divide-[#EFE4D1] rounded-xl border border-[#E6CCA2] bg-white">
        {(quotation.lines || []).map((line) => <div key={line.id} className="p-3 sm:p-4">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                <div className="min-w-0 flex-1"><p className="font-bold">{line.description}</p>{line.reason && <p className="mt-1 text-sm text-[#8C6D58]">{line.reason}</p>}</div>
                <p className="shrink-0 text-right text-sm tabular-nums">{quantity(line.quantity)} × {money(line.unit_price)}<br/><strong className="text-base text-[#542E19]">{money(line.line_total)}</strong></p>
            </div>
        </div>)}
        <div className="flex items-center justify-between gap-3 bg-[#FFFCF6] p-4"><span className="font-black">Quotation total</span><strong className="text-xl tabular-nums text-[#844414]">{money(quotation.amount)}</strong></div>
    </div>;
}

export default function CustomerQuotationPanel({ order, onUpdated }) {
    const { showAlert, showConfirm } = useCustomerDialog();
    const [busy, setBusy] = useState(false);
    const revisions = [...(order.quotations || [])].sort((a, b) => Number(a.revision_number) - Number(b.revision_number));
    const latest = revisions.at(-1);
    if (!latest) return null;
    const canRespond = latest.status === "pending" && order.status === "awaiting_customer_response";

    const respond = async (action) => {
        const accepting = action === "accept";
        const confirmed = await showConfirm(
            accepting
                ? `Accept quotation revision ${latest.revision_number} for ${money(latest.amount)}? This will move your order to the downpayment step.`
                : `Decline quotation revision ${latest.revision_number}? The bakery will review your order and may publish another revision.`,
            { title: accepting ? "Accept quotation?" : "Decline quotation?", confirmLabel: accepting ? "Accept quotation" : "Decline quotation", tone: accepting ? "success" : "danger" },
        );
        if (!confirmed || busy) return;
        setBusy(true);
        try {
            const response = await authFetch(`${BASEURL}/api/orders/${order.id}/${accepting ? "accept" : "reject"}-quotation/`, {
                method: "POST",
                ...(accepting ? {} : { body: JSON.stringify({ quotation_id: latest.id }) }),
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || `Unable to ${accepting ? "accept" : "decline"} this quotation.`);
            await onUpdated?.();
            await showAlert(
                accepting ? "Quotation accepted. Your order is ready for the downpayment step." : "Quotation declined. The bakery has been notified and will review your order.",
                { title: accepting ? "Quotation accepted" : "Quotation declined", tone: "success" },
            );
        } catch (error) {
            await showAlert(error.message, { title: "Quotation response not saved", tone: "error" });
        } finally { setBusy(false); }
    };

    return <section id="quotation" className="scroll-mt-24 space-y-4 rounded-2xl border border-[#E6CCA2] bg-[#FFF9ED] p-4 shadow-sm sm:p-6">
        <header className="flex flex-wrap items-start justify-between gap-3">
            <div><p className="text-xs font-black uppercase tracking-wider text-[#A25A25]">Bakery quotation</p><h2 className="mt-1 text-xl font-black">Revision {latest.revision_number}</h2></div>
            <span className={`rounded-full px-3 py-1.5 text-xs font-black ${latest.status === "pending" ? "bg-amber-100 text-amber-900" : latest.status === "accepted" ? "bg-green-100 text-green-800" : latest.status === "rejected" ? "bg-rose-100 text-rose-800" : "bg-stone-100 text-stone-700"}`} role="status">{STATUS_LABELS[latest.status] || latest.status}</span>
        </header>
        <QuotationLines quotation={latest} />
        {canRespond && <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" disabled={busy} onClick={() => respond("reject")} className="min-h-11 rounded-xl border border-rose-300 bg-white px-5 py-2.5 text-sm font-bold text-rose-800 hover:bg-rose-50 disabled:opacity-50">{busy ? "Saving..." : "Decline quotation"}</button>
            <button type="button" disabled={busy} onClick={() => respond("accept")} className="min-h-11 rounded-xl bg-[#AD4313] px-5 py-2.5 text-sm font-black text-white hover:bg-[#913B0D] disabled:opacity-50">{busy ? "Saving..." : "Accept quotation"}</button>
        </div>}
        {revisions.length > 1 && <details className="border-t border-[#E6CCA2] pt-3">
            <summary className="cursor-pointer text-sm font-bold text-[#6E473B]">Previous quotation revisions ({revisions.length - 1})</summary>
            <div className="mt-3 space-y-3">{revisions.slice(0, -1).reverse().map((revision) => <article key={revision.id} className="space-y-2 rounded-xl border border-[#E6CCA2] bg-white p-3">
                <div className="flex flex-wrap justify-between gap-2 text-sm"><strong>Revision {revision.revision_number} · {STATUS_LABELS[revision.status] || revision.status}</strong><strong>{money(revision.amount)}</strong></div>
                <QuotationLines quotation={revision} />
            </article>)}</div>
        </details>}
    </section>;
}
