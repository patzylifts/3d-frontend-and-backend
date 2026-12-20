import { authFetch } from "../utils/auth";

async function requestCustomInventory(baseUrl, orderId, orderItemId, options) {
    const response = await authFetch(
        `${baseUrl}/api/orders/admin/orders/${orderId}/items/${orderItemId}/inventory-requirements/`,
        options,
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || data.detail || "Unable to update custom cake inventory requirements.");
    return data;
}

export function getCustomOrderInventoryRequirements(baseUrl, orderId, orderItemId) {
    return requestCustomInventory(baseUrl, orderId, orderItemId);
}

export function saveCustomOrderInventoryRequirements(baseUrl, orderId, orderItemId, values) {
    return requestCustomInventory(baseUrl, orderId, orderItemId, {
        method: "PUT",
        body: JSON.stringify(values),
    });
}
