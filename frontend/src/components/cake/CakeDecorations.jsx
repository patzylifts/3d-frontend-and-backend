import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { toast } from "react-toastify";
import { DECORATION_OPTIONS, TOPPER_DECORATION_IDS, TOPPING_SIZES, useCustomization } from "../../contexts/Customization";
import { useToppingDragStore } from "../ToppingDragControls";
import { getTransformedToppingBox } from "../../utils/toppingDragPlacement";
import { createDecorationPlacement } from "../../utils/decorationPlacement";
import { getChocolateQuaternion } from "../../utils/chocolateRotation";
import { buildSurfaceScatter } from "../../utils/scatterPlacement";
import { clearCakeAsset, preloadCakeAsset, useCakeAsset } from "./cakeAssets";

const themeAssets = {
    birthday: ["birthday_topper1", "birthday_topper2"],
    wedding: ["wedding_topper", "happy_anniv_topper", "love_topper", "figurine"],
    others: ["congrats_topper"],
};
const secondary = new Set(DECORATION_OPTIONS.map(({ id }) => id));
const metalColors = { gold: "#D4AF37", silver: "#C0C0C0" };

export function useDecorationPlacement(options) {
    const { camera, gl, invalidate } = useThree();
    const store = useToppingDragStore();
    const current = useRef();
    current.current = {
        ...options, camera, gl,
        onNoSpace(id) {
            if (options.readOnlyToppings) return;
            options.customization.removeDecoration(id);
            toast.warning("Move or remove another decoration to make room.", { toastId: "decoration-space" });
        },
    };
    const controller = useMemo(() => createDecorationPlacement(() => current.current, store, invalidate), [store, invalidate]);
    useEffect(() => {
        if (options.readOnlyToppings) return;
        const doc = gl.domElement.ownerDocument;
        doc.addEventListener("pointermove", controller.pointerMove);
        doc.addEventListener("pointerup", controller.pointerUp);
        doc.addEventListener("pointercancel", controller.cancel);
        window.addEventListener("blur", controller.cancel);
        return () => {
            doc.removeEventListener("pointermove", controller.pointerMove);
            doc.removeEventListener("pointerup", controller.pointerUp);
            doc.removeEventListener("pointercancel", controller.cancel);
            window.removeEventListener("blur", controller.cancel);
            controller.cancel();
        };
    }, [gl, controller, options.readOnlyToppings]);
    return controller;
}

function Loading({ id }) {
    const { setLoadingDecorations } = useCustomization();
    useLayoutEffect(() => {
        setLoadingDecorations((prev) => [...prev, id]);
        return () => setLoadingDecorations((prev) => prev.filter((key) => key !== id));
    }, [id, setLoadingDecorations]);
    return null;
}

class DecorationBoundary extends Component {
    state = { failed: false };
    static getDerivedStateFromError() { return { failed: true }; }
    componentDidCatch() {
        clearCakeAsset(this.props.asset);
        this.props.onError();
    }
    render() { return this.state.failed ? null : this.props.children; }
}

// Compose number candles using the actual widths and bottoms of the digits.
function numberCandle(nodes, value) {
    const group = new THREE.Group();
    let edge = 0;
    for (const digit of String(value)) {
        const mesh = nodes[`candle_${digit}`].clone();
        mesh.position.set(0, 0, 0);
        const bounds = getTransformedToppingBox(mesh, null);
        mesh.position.set(edge - bounds.min.x, -bounds.min.y, -(bounds.min.z + bounds.max.z) / 2);
        edge += bounds.max.x - bounds.min.x + 0.015;
        group.add(mesh);
    }
    return group;
}

function buildModel(asset, gltf, width, size, number, rotation, heartTopper) {
    const object = asset === "candle_number" ? numberCandle(gltf.nodes, number) : gltf.scene.clone(true);
    const node = object.children[0];
    if (asset === "chocolate") node.quaternion.copy(getChocolateQuaternion(rotation, [2.87, -0.55, -2.38]));
    if (asset === "cherry") node.scale.setScalar(0.00606);
    const bounds = getTransformedToppingBox(object, null);
    const extent = bounds.getSize(new THREE.Vector3());
    const footprint = Math.hypot(extent.x, extent.z);
    // Preserve authored proportions while fitting narrow upper tiers and scatter groups.
    // Leave room for the heart's notch throughout a full turn.
    const maxSpan = heartTopper ? 0.5 : asset === "sprinkles" ? 0.48 : asset === "nuts" ? 0.44 : 0.72;
    const scale = Math.min(TOPPING_SIZES[size] || 1, width * maxSpan / footprint);
    const pivot = bounds.getCenter(new THREE.Vector3()).setY(bounds.min.y);
    object.position.copy(pivot).multiplyScalar(-scale);
    object.scale.setScalar(scale);
    bounds.translate(pivot.negate());
    bounds.min.multiplyScalar(scale);
    bounds.max.multiplyScalar(scale);
    object.traverse((mesh) => {
        if (!mesh.isMesh) return;
        mesh.castShadow = mesh.receiveShadow = true;
    });
    return { object, bounds };
}

function Decoration({ id, asset, surface, placement, layout, quantity, number, metal, selected, readOnly }) {
    const gltf = useCakeAsset(asset);
    const root = useRef();
    const width = Math.min(surface.maxX - surface.minX, surface.maxZ - surface.minZ);
    const topOnly = TOPPER_DECORATION_IDS.has(id) || id === "candle";
    const heartTopper = topOnly && surface.meshes.some((mesh) => mesh.userData.cakeBaseShape === "heart");
    const model = useMemo(() => buildModel(asset, gltf, width, layout?.size, number, layout?.rotation, heartTopper),
        [asset, gltf, width, layout?.size, number, layout?.rotation, heartTopper]);
    const material = useMemo(() => topOnly ? new THREE.MeshStandardMaterial({
        metalness: 1, roughness: 0.25,
    }) : null, [topOnly]);
    useLayoutEffect(() => { material?.color.set(metalColors[metal] || metalColors.gold); }, [material, metal]);
    useLayoutEffect(() => {
        if (!material) return;
        model.object.traverse((child) => { if (child.isMesh) child.material = material; });
        return () => material.dispose();
    }, [material, model]);

    // Removing one cherry or chocolate shifts the saved positions of later copies.
    useLayoutEffect(() => placement.register(id, root.current, model.bounds, topOnly, layout),
        [placement, id, model, surface, topOnly, quantity]);
    useLayoutEffect(() => {
        if (!selected || readOnly) return;
        const parent = root.current;
        const outline = new THREE.Box3Helper(model.bounds, "#C05A11");
        outline.material.depthTest = false;
        outline.material.transparent = true;
        outline.renderOrder = 1000;
        outline.raycast = () => {};
        parent.add(outline);
        return () => {
            parent.remove(outline);
            outline.dispose();
        };
    }, [selected, readOnly, model]);
    return (
        <group ref={root} name={id} dispose={null}
            onPointerDown={readOnly ? undefined : (event) => placement.pointerDown(id, event)}>
            {material && <MetalLighting material={material} />}
            <primitive object={model.object} />
        </group>
    );
}

function SurfaceScatter({ id, surface }) {
    const gltf = useCakeAsset(id);
    const root = useRef();
    const { invalidate } = useThree();
    useLayoutEffect(() => {
        const parent = root.current;
        const model = buildSurfaceScatter(gltf.scene, surface, id, parent.parent);
        parent.add(model);
        invalidate();
        return () => {
            parent.remove(model);
            model.traverse((mesh) => mesh.geometry?.dispose());
        };
    }, [gltf, surface, id, invalidate]);
    return <group ref={root} name={id} dispose={null} />;
}

function MetalLighting({ material }) {
    const { scene, gl } = useThree();
    useLayoutEffect(() => {
        if (scene.environment) return;
        const room = new RoomEnvironment();
        const generator = new THREE.PMREMGenerator(gl);
        const environment = generator.fromScene(room, 0.04, 0.1, 100, { size: 64 });
        material.envMap = environment.texture;
        material.needsUpdate = true;
        room.dispose();
        generator.dispose();
        return () => {
            material.envMap = null;
            environment.dispose();
        };
    }, [gl, scene, material]);
    return null;
}

export function CakeDecorations({ placement, surface, readOnly }) {
    const state = useCustomization();
    const { selectedDecorations, activeDecoration, cakeTheme, toppingLayout } = state;
    const theme = themeAssets[cakeTheme] || themeAssets.birthday;
    useEffect(() => {
        if (readOnly || !window.requestIdleCallback) return;
        const handle = window.requestIdleCallback(() => theme.forEach(preloadCakeAsset));
        return () => window.cancelIdleCallback(handle);
    }, [theme, readOnly]);

    const items = selectedDecorations.filter((id) => secondary.has(id) || theme.includes(id))
        .map((id) => ({ id, asset: id, metal: state.decorationMetals[id] }));
    if (state.candle) items.push({
        id: "candle", asset: state.candleMode === "number" ? "candle_number" : "candle_single",
        number: state.candleNumber, layout: toppingLayout.candle, metal: state.candleMetal,
    });
    for (const id of ["chocolate", "cherry"]) {
        if (state[id]) state[`${id}Layouts`].forEach((layout, i, layouts) =>
            items.push({ id: `${id}-${i}`, asset: id, layout, quantity: layouts.length }));
    }
    for (const id of ["balls", "nuts", "sprinkles"]) {
        if (state[id]) items.push({ id, asset: id, layout: toppingLayout[id] });
    }
    return <>
        {items.map((item) => (
            <DecorationBoundary key={item.id + item.asset} asset={item.asset} onError={() => {
                if (readOnly) return;
                state.removeDecoration(item.id);
                toast.error("Couldn’t load the decoration. Select it again to retry.");
            }}>
                <Suspense fallback={<Loading id={item.id} />}>
                    {item.id === "nuts" || item.id === "sprinkles"
                        ? <SurfaceScatter id={item.id} surface={surface} />
                        : <Decoration {...item} selected={activeDecoration === item.id}
                            surface={surface} placement={placement} readOnly={readOnly} />}
                </Suspense>
            </DecorationBoundary>
        ))}
    </>;
}
