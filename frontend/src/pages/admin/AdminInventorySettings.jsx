import { useCallback, useEffect, useState } from "react";
import { authFetch } from "../../utils/auth";
import { formatInventoryQuantity } from "../../utils/inventoryFormatting";

export default function AdminInventorySettings() {
    const baseUrl = import.meta.env.VITE_DJANGO_BASE_URL;
    const [phone, setPhone] = useState("");
    const [alerts, setAlerts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [refreshingAlerts, setRefreshingAlerts] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");

    const loadSettings = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const [settingsResponse, alertsResponse] = await Promise.all([
                authFetch(`${baseUrl}/api/inventory/low-stock/settings/`),
                authFetch(`${baseUrl}/api/inventory/low-stock/alerts/`),
            ]);
            if (!settingsResponse.ok || !alertsResponse.ok) throw new Error("Unable to load inventory notification settings.");
            const [settings, alertRows] = await Promise.all([settingsResponse.json(), alertsResponse.json()]);
            setPhone(settings.recipient_phone || "");
            setAlerts(alertRows);
        } catch (loadError) {
            setError(loadError.message || "Unable to load inventory notification settings.");
        } finally {
            setLoading(false);
        }
    }, [baseUrl]);

    useEffect(() => { loadSettings(); }, [loadSettings]);

    const refreshAlerts = async () => {
        setRefreshingAlerts(true);
        setError("");
        try {
            const response = await authFetch(`${baseUrl}/api/inventory/low-stock/alerts/`);
            const payload = await response.json().catch(() => []);
            if (!response.ok) throw new Error(payload.detail || "Unable to refresh notification attempts.");
            setAlerts(payload);
        } catch (refreshError) {
            setError(refreshError.message || "Unable to refresh notification attempts.");
        } finally {
            setRefreshingAlerts(false);
        }
    };

    const savePhone = async (event) => {
        event.preventDefault();
        setSaving(true);
        setError("");
        setMessage("");
        try {
            const response = await authFetch(`${baseUrl}/api/inventory/low-stock/settings/`, {
                method: "PATCH",
                body: JSON.stringify({ recipient_phone: phone }),
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(payload.recipient_phone?.[0] || payload.detail || "Unable to save the notification number.");
            setPhone(payload.recipient_phone);
            setMessage("Low-stock SMS number saved.");
        } catch (saveError) {
            setError(saveError.message || "Unable to save the notification number.");
        } finally {
            setSaving(false);
        }
    };

    const retryAlert = async (alertId) => {
        setError("");
        try {
            const response = await authFetch(`${baseUrl}/api/inventory/low-stock/alerts/${alertId}/retry/`, { method: "POST" });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(payload.detail || "Unable to retry this SMS.");
            setAlerts((rows) => rows.map((row) => row.id === alertId ? payload : row));
        } catch (retryError) {
            setError(retryError.message || "Unable to retry this SMS.");
        }
    };

    return (
        <main className="min-h-screen bg-[#FCF8EE] px-4 py-8 text-[#3D251E]">
            <div className="mx-auto max-w-5xl space-y-6">
                <header>
                    <h1 className="text-3xl font-black">Inventory Notifications</h1>
                    <p className="mt-1 text-sm text-[#8C6D58]">Configure the admin number for low-stock and restock recovery alerts.</p>
                </header>

                {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p>}
                {message && <p role="status" className="rounded-xl border border-green-200 bg-green-50 p-3 text-sm font-semibold text-green-800">{message}</p>}

                <section className="rounded-2xl border border-[#E6CCA2] bg-white p-6 shadow-sm">
                    <h2 className="text-lg font-black">Admin mobile number</h2>
                    {loading ? <p className="mt-3 text-sm">Loading settings…</p> : (
                        <form onSubmit={savePhone} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
                            <label className="flex-1 text-sm font-bold">
                                Mobile number
                                <input
                                    type="tel"
                                    inputMode="numeric"
                                    pattern="09[0-9]{9}"
                                    minLength={11}
                                    maxLength={11}
                                    required
                                    value={phone}
                                    onChange={(event) => setPhone(event.target.value)}
                                    className="mt-1 block w-full rounded-lg border border-[#E6CCA2] bg-[#FFFCF6] p-3"
                                />
                                <span className="mt-1 block text-xs font-normal text-[#8C6D58]">Use 11 digits starting with 09.</span>
                            </label>
                            <button disabled={saving} className="rounded-lg bg-[#6E473B] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">
                                {saving ? "Saving…" : "Save number"}
                            </button>
                        </form>
                    )}
                </section>

                <section className="overflow-hidden rounded-2xl border border-[#E6CCA2] bg-white shadow-sm">
                    <div className="flex flex-col justify-between gap-3 border-b border-[#E6CCA2] p-6 sm:flex-row sm:items-center">
                        <div>
                            <h2 className="text-lg font-black">Recent inventory SMS activity</h2>
                            <p className="mt-1 text-sm text-[#8C6D58]">Low-stock and recovery messages appear here. Failed attempts can be retried using the currently saved number.</p>
                        </div>
                        <button type="button" onClick={refreshAlerts} disabled={refreshingAlerts} className="rounded-lg border border-[#E6CCA2] px-3 py-2 text-xs font-bold disabled:opacity-50">{refreshingAlerts ? "Refreshing..." : "Refresh attempts"}</button>
                    </div>
                    {alerts.length === 0 ? <p className="p-6 text-sm text-[#8C6D58]">No low-stock alerts recorded.</p> : (
                        <div className="divide-y divide-[#EFE4D1]">
                            {alerts.map((alert) => (
                                <div key={alert.id} className="flex flex-col justify-between gap-3 p-5 sm:flex-row sm:items-center">
                                    <div>
                                        <p className="font-bold">{alert.alert_type === "recovery" ? "Stock recovered" : "Low stock"}: {alert.item_name}</p>
                                        <p className="text-sm">{formatInventoryQuantity(alert.remaining_quantity)} {alert.unit} on hand</p>
                                        <p className="text-sm text-[#6E473B]">{alert.message}</p>
                                        <p className="text-sm text-[#8C6D58]">Minimum {formatInventoryQuantity(alert.minimum_stock_level)} {alert.unit} · {alert.is_stale ? "stale send attempt" : alert.status} · {alert.attempts} attempt(s)</p>
                                        {alert.last_error && <p role="alert" className="mt-1 text-sm text-red-700">{alert.last_error}</p>}
                                        {alert.recovery_note && <p className="mt-1 whitespace-pre-line text-sm text-amber-800">{alert.recovery_note}</p>}
                                        {alert.is_stale && <p className="mt-1 text-xs text-amber-800">Delivery result is unknown; retrying may send a duplicate SMS.</p>}
                                    </div>
                                    {alert.status !== "sent" && alert.status !== "sending" && (
                                        <button type="button" onClick={() => retryAlert(alert.id)} className="rounded-lg border border-[#AD4313] px-4 py-2 text-sm font-bold text-[#AD4313]">Retry SMS</button>
                                    )}
                                    {alert.is_stale && (
                                        <button type="button" onClick={() => retryAlert(alert.id)} className="rounded-lg border border-amber-600 px-4 py-2 text-sm font-bold text-amber-800">Recover &amp; retry</button>
                                    )}
                                    {alert.status === "sending" && !alert.is_stale && <span className="text-xs font-semibold text-[#8C6D58]">Send in progress</span>}
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            </div>
        </main>
    );
}
