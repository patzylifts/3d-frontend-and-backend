import { candleSummary } from "../utils/cakeCustomization";

export default function CandleCharges({ items }) {
    const charges = items.flatMap(item => {
        const design = item.customization_detail || item.customization;
        const quantity = item.quantity || 1;
        return candleSummary(design).map(({ key, label }) => {
            const price = design.candle_prices?.[key];
            if (price == null) return null;
            return (
                <div key={`${item.id}-${key}`} className="flex justify-between gap-2 text-sm text-stone-600">
                    <span>{label}{quantity > 1 && ` × ${quantity}`}</span>
                    <span className="tabular-nums">₱{(Number(price) * quantity).toFixed(2)}</span>
                </div>
            );
        });
    }).filter(Boolean);
    return charges.length > 0 && <div className="space-y-1">
        <p className="text-xs font-semibold text-stone-600">Included in cake prices</p>
        {charges}
    </div>;
}
