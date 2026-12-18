import { useGLTF } from "@react-three/drei";
import { LoadingManager } from "three";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import wrapper from "three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url";
import wasm from "three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url";
import fallback from "three/examples/jsm/libs/draco/gltf/draco_decoder.js?url";

// Use the decoder shipped with Three. Keep its URL resolver local to Draco.
const files = { "draco_wasm_wrapper.js": wrapper, "draco_decoder.wasm": wasm, "draco_decoder.js": fallback };
const decoder = new DRACOLoader(new LoadingManager().setURLModifier((url) => files[url] || url));
const configure = (loader) => {
    // Start the shared decoder in parallel with the first GLB download.
    decoder.preload();
    loader.setDRACOLoader(decoder);
};
const retries = new Map();
const url = (id) => {
    // Invalidate cached bases that still contain their own stand.
    const version = /^(tier[1-4]|heart)$/.test(id) ? "?v=2" : "";
    return `/models/customizer/${id}.glb${retries.has(id) ? "?retry=" + retries.get(id) : version}`;
};

export function cakeBaseId(form, tierIndex, designStyle) {
    if (form === 3) return designStyle === "coquette" ? "heart-coquette" : "heart";
    return `tier${tierIndex + 1}`;
}

export const useCakeAsset = (id) => useGLTF(url(id), false, false, configure);
export const preloadCakeAsset = (id) => {
    if (id !== "strawberry_cream") return useGLTF.preload(url(id), false, false, configure);
};
export function clearCakeAsset(id) {
    useGLTF.clear(url(id));
    retries.set(id, (retries.get(id) || 0) + 1);
}
