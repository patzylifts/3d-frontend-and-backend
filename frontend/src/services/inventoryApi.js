import { authFetch } from "../utils/auth";

async function requestInventoryApi(baseUrl, path, options) {
    const response = await authFetch(`${baseUrl}/api/inventory/${path}`, options);
    if (response.status === 204) return null;

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
        const detail = payload.error || payload.detail || Object.values(payload)
            .flatMap((value) => Array.isArray(value) ? value : [value])
            .find((value) => typeof value === "string");
        throw new Error(detail || "Inventory request failed. Please try again.");
    }
    return payload;
}

export function getInventoryItems(baseUrl) {
    return requestInventoryApi(baseUrl, "items/");
}

export function createInventoryItem(baseUrl, values) {
    return requestInventoryApi(baseUrl, "items/", {
        method: "POST",
        body: JSON.stringify(values),
    });
}

export function updateInventoryItem(baseUrl, itemId, values) {
    return requestInventoryApi(baseUrl, `items/${itemId}/`, {
        method: "PATCH",
        body: JSON.stringify(values),
    });
}

export function deleteInventoryItem(baseUrl, itemId) {
    return requestInventoryApi(baseUrl, `items/${itemId}/`, { method: "DELETE" });
}

export function adjustInventoryItem(baseUrl, itemId, values) {
    return requestInventoryApi(baseUrl, `items/${itemId}/adjust/`, {
        method: "POST",
        body: JSON.stringify(values),
    });
}

export function getInventoryTransactions(baseUrl, itemId) {
    const query = itemId ? `?inventory_item=${encodeURIComponent(itemId)}` : "";
    return requestInventoryApi(baseUrl, `transactions/${query}`);
}

export function getBuilderRecipePresets(baseUrl) {
    return requestInventoryApi(baseUrl, "builder-presets/");
}

export function updateBuilderRecipePreset(baseUrl, presetId, values) {
    return requestInventoryApi(baseUrl, `builder-presets/${presetId}/`, {
        method: "PATCH",
        body: JSON.stringify(values),
    });
}

export function getCustomCakeRecipePresets(baseUrl) {
    return requestInventoryApi(baseUrl, "custom-cake-recipes/");
}

export function saveCustomCakeRecipePreset(baseUrl, values, presetId) {
    return requestInventoryApi(baseUrl, presetId ? `custom-cake-recipes/${presetId}/` : "custom-cake-recipes/", {
        method: presetId ? "PATCH" : "POST",
        body: JSON.stringify(values),
    });
}
