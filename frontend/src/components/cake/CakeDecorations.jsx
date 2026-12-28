import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import DecorationTransform from "./DecorationTransform";
import * as THREE from "three";
import { toast } from "../../utils/toast";
import { BUTTERFLY_COLORS, DECORATION_OPTIONS, giftBoxColor, roseColor, TOPPER_DECORATION_IDS, TOPPING_SIZES, useCustomization } from "../../contexts/Customization";
import { useToppingDragStore } from "../ToppingDragControls";
import { getTransformedToppingBox } from "../../utils/toppingDragPlacement";
import { createDecorationPlacement } from "../../utils/decorationPlacement";
import { getChocolateQuaternion } from "../../utils/chocolateRotation";
import { buildSurfaceScatter } from "../../utils/scatterPlacement";
import { buildStrawberryFruit, createCreamSurface } from "./strawberryCream";
import { buildFloral } from "./floral";
import { clearCakeAsset, useCakeAsset } from "./cakeAssets";

const themeAssets = {
    birthday: ["birthday_topper1", "birthday_topper2"],
    wedding: ["wedding_topper", "happy_anniv_topper", "love_topper", "figurine"],
    others: ["congrats_topper"],
};
const secondary = new Set(DECORATION_OPTIONS.map(({ id }) => id));
const metalColors = { gold: "#E3A12B", silver: "#C0C0C0" };
const noSpace = () => toast.warning("No space available for this topper", { toastId: "no-space-topper" });
const staysOnTop = id => TOPPER_DECORATION_IDS.has(id) || id === "candle" || id.startsWith("chocolate-");

export function useDecorationPlacement(options) {
    const { camera, gl, invalidate } = useThree();
    const store = useToppingDragStore();
    const current = useRef();
    current.current = {
        ...options, camera, gl,
        onResizeBlocked() {
            toast.warning("Move another decoration to make room for this size.", { toastId: "decoration-size" });
        },
        onNoSpace() {
            if (options.readOnlyToppings) return;
            noSpace();
        },
    };
    const controller = useMemo(() => createDecorationPlacement(() => current.current, store, invalidate), [store, invalidate]);
    useFrame((_, delta) => controller.updateSizes(delta));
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

function buildModel(asset, gltf, width, size, number, rotation, heartTopper, candleTiers) {
    const object = asset === "candle_number" ? numberCandle(gltf.nodes, number) : gltf.scene.clone(true);
    const node = object.children[0];
    if (asset === "oreo") node.rotation.set(0, 0, 0);
    if (asset === "chocolate") {
        // The bar node contains two complete bars. Measure only the lower one on this clone.
        if (node.children.length === 2) node.remove(node.children[1]);
        node.quaternion.copy(getChocolateQuaternion(rotation, [2.87, -0.55, -2.38]));
    }
    let contacts = [];
    const bounds = getTransformedToppingBox(object, null, contacts);
    const extent = bounds.getSize(new THREE.Vector3());
    const footprint = Math.hypot(extent.x, extent.z);
    // Fit five copies of each rose and butterfly while keeping each model intact.
    const rose = asset === "flower1" || asset === "flower2";
    const shapeTopper = asset === "heart_topper" || asset === "star_topper";
    const maxSpan = heartTopper ? 0.5 : asset === "butterfly" ? 0.21 : 0.72;
    let scale = shapeTopper ? width * 0.16 / footprint
        : rose ? width * 0.34 / footprint
        : Math.min(asset === "butterfly" ? 0.32 : TOPPING_SIZES[size] || 1, width * maxSpan / footprint);
    // Fit the outside corners of a tangential row of digits on the narrowest
    // round ledge. All sizes keep the same proportions on every tier.
    if (candleTiers) {
        let largest = TOPPING_SIZES.large;
        for (const tier of candleTiers.slice(1)) {
            const inner = (tier.upperWall.maxZ - tier.upperWall.minZ) / 2 + 0.006;
            const outer = (tier.maxZ - tier.minZ) / 2 - 0.006;
            const fits = s => Math.hypot(extent.x * s / 2, inner + extent.z * s) <= outer;
            if (fits(largest)) continue;
            let low = 0, high = largest;
            for (let i = 0; i < 10; i++) {
                const mid = (low + high) / 2;
                if (fits(mid)) low = mid;
                else high = mid;
            }
            if (low > 0) largest = low;
        }
        scale = Math.min(scale, largest * TOPPING_SIZES[size] / TOPPING_SIZES.large);
    }
    const pivot = bounds.getCenter(new THREE.Vector3()).setY(bounds.min.y);
    // Only the bottom of the stick touches the cake, even when the head overhangs a ledge.
    if (shapeTopper) contacts = contacts.filter(point => point.y === bounds.min.y);
    for (const contact of contacts) contact.sub(pivot).multiplyScalar(scale);
    object.position.copy(pivot).multiplyScalar(-scale);
    object.scale.setScalar(scale);
    bounds.translate(pivot.negate());
    bounds.min.multiplyScalar(scale);
    bounds.max.multiplyScalar(scale);
    const materials = [];
    object.traverse((mesh) => {
        if (!mesh.isMesh) return;
        mesh.castShadow = mesh.receiveShadow = true;
        if (shapeTopper) {
            // The heart GLB reverses the node names. Both sticks use the same oak material.
            const wood = mesh.material.name.includes("WoodVeneerOak");
            mesh.material = new THREE.MeshStandardMaterial(wood
                ? { name: "stick", color: "#C19A6B", roughness: 0.85, metalness: 0 }
                : { name: "shape", roughness: 0.45, metalness: 0.1, envMapIntensity: 0.45 });
            materials.push(mesh.material);
        } else if (asset === "ball1") {
            mesh.material = new THREE.MeshStandardMaterial({
                color: "#D4AF37", metalness: 0.9, roughness: 0.25, envMapIntensity: 0.65,
            });
            materials.push(mesh.material);
        } else if (asset === "giftbox" && mesh.material.name.startsWith("giftbox.")) {
            // The ribbon uses giftbox_tape and retains its original finish.
            mesh.material = mesh.material.clone();
            mesh.material.roughness = 0.43;
            mesh.material.metalness = 0;
            materials.push(mesh.material);
        } else if (asset === "butterfly") {
            mesh.material = new THREE.MeshStandardMaterial({
                color: "#111111", roughness: 0.55, side: THREE.DoubleSide,
            });
            materials.push(mesh.material);
        } else if (rose && /^(rose|Pink_rose_retopo)\./i.test(mesh.material.name)) {
            // Keep the relief of both blooms without baking the source pink tint into other colors.
            const { normalMap, normalScale, aoMap } = mesh.material;
            mesh.material = new THREE.MeshStandardMaterial({
                normalMap, normalScale, aoMap, side: THREE.DoubleSide,
                roughness: 0.72, metalness: 0, envMapIntensity: 0.35,
            });
            materials.push(mesh.material);
        }
    });
    if (asset === "oreo") {
        // Cache both bottom-centered poses once, before the user starts dragging.
        const holder = new THREE.Group();
        holder.add(object);
        holder.rotation.x = Math.PI / 2;
        const edgeContacts = [];
        const edge = getTransformedToppingBox(holder, null, edgeContacts);
        const offset = edge.getCenter(new THREE.Vector3()).setY(edge.min.y).negate();
        edge.translate(offset);
        edgeContacts.forEach(contact => contact.add(offset));
        holder.rotation.x = 0;
        return { object: holder, bounds, materials, contacts,
            upright: { holder, offset, bounds: edge, contacts: edgeContacts } };
    }
    return { object, bounds, materials, contacts, shapeTopper };
}

function Decoration({ id, asset, surface, placement, layout, quantity, number, metal, selected, readOnly }) {
    const gltf = useCakeAsset(asset);
    const { setActiveDecoration, butterflyColors, decorationTransforms } = useCustomization();
    const rose = asset === "flower1" || asset === "flower2";
    const studio = useThree(state => state.scene);
    const butterflyColor = butterflyColors?.[id];
    const root = useRef();
    const width = Math.min(surface.maxX - surface.minX, surface.maxZ - surface.minZ);
    const topOnly = staysOnTop(id);
    const heartTopper = topOnly && asset !== "chocolate" && surface.meshes.some((mesh) => mesh.userData.cakeBaseShape === "heart");
    const candleTiers = asset === "candle_number" && surface.round && surface.ledges?.tiers;
    const model = useMemo(() => buildModel(asset, gltf, width, layout?.size, number, layout?.rotation, heartTopper, candleTiers),
        [asset, gltf, width, layout?.size, number, layout?.rotation, heartTopper, candleTiers]);
    const color = rose ? roseColor(asset, decorationTransforms[id]?.color)
        : (asset === "giftbox" || model.shapeTopper) && giftBoxColor(decorationTransforms[id]?.color);
    useLayoutEffect(() => () => model.materials.forEach(material => material.dispose()), [model]);
    useLayoutEffect(() => {
        if (asset === "ball1") model.materials.forEach(material => { material.envMap = studio.environment; });
        if (color) model.materials.forEach(material => {
            if (model.shapeTopper && material.name !== "shape") return;
            material.color.set(color);
            if (rose || model.shapeTopper) material.envMap = studio.environment;
        });
    }, [asset, model, color, rose, studio]);
    useLayoutEffect(() => {
        if (asset !== "butterfly") return;
        const wings = model.object.getObjectByName("butterfly_color");
        wings.material.color.set(BUTTERFLY_COLORS[butterflyColor] || BUTTERFLY_COLORS.red);
    }, [asset, model, butterflyColor]);
    const metallic = asset !== "figurine" && asset !== "chocolate" && (topOnly || asset === "candle_number");
    const material = useMemo(() => metallic ? new THREE.MeshStandardMaterial({
        metalness: 0.9, roughness: 0.3, envMapIntensity: 0.65,
    }) : null, [metallic]);
    useLayoutEffect(() => { material?.color.set(metalColors[metal] || metalColors.gold); }, [material, metal]);
    useLayoutEffect(() => {
        if (!material) return;
        material.envMap = studio.environment;
        model.object.traverse((child) => { if (child.isMesh) child.material = material; });
        return () => material.dispose();
    }, [material, model, studio]);

    // Removing one cherry or chocolate shifts the saved positions of later copies.
    useLayoutEffect(() => placement.register(id, root.current, model.bounds, topOnly, layout, model.contacts, model.upright),
        [placement, id, model, surface, topOnly, quantity]);
    return <>
        <group ref={root} name={id} dispose={null}
            onPointerDown={readOnly ? undefined : (event) => {
                if (event.isPrimary === false || (event.button !== 0 && event.pointerType !== "touch")) return;
                event.stopPropagation();
                if (placement.isDragging?.current) return;
                placement.pointerDown?.(id, event);
                setActiveDecoration(id, { source: "3d" });
            }}>
            <primitive object={model.object} />
        </group>
        {selected && !readOnly && <DecorationTransform id={id} root={root} placement={placement} />}
    </>;
}

function StrawberryFruit({ surface, onSelect }) {
    const scene = useThree(state => state.scene);
    const fruit = useMemo(() => surface.cream && buildStrawberryFruit(scene, surface), [scene, surface]);
    useLayoutEffect(() => () => fruit?.dispose(), [fruit]);
    return fruit ? <primitive name="strawberry_cream" object={fruit} dispose={null} onClick={onSelect} /> : null;
}

function SurfaceScatter({ id, surface, onSelect }) {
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
    return <group ref={root} name={id} dispose={null} onClick={onSelect} />;
}

function Floral({ arrangement, side, placement }) {
    useLayoutEffect(() => {
        placement.setFloral(arrangement.boxes, side);
        return () => placement.setFloral([], null);
    }, [arrangement, side, placement]);
    return <primitive object={arrangement.group} dispose={null} />;
}

// Suspense loads the same cached GLB as Decoration, without adding a visible piece.
function PlacementCheck({ surface, placement, asset, arrangement, gltf }) {
    const { pendingPlacement, finishPlacement, candleNumber } = useCustomization();
    const checked = useRef(null);
    useLayoutEffect(() => {
        if (checked.current === pendingPlacement) return;
        checked.current = pendingPlacement;
        let fits;
        if (asset === "floral") {
            fits = placement.canPlaceFloral(arrangement.boxes);
        } else if (asset === "strawberry_cream") {
            const top = createCreamSurface(surface);
            fits = placement.canPlaceFruit(top.fruit);
            top.cream.geometry.dispose();
            top.cream.material.dispose();
        } else {
            const width = Math.min(surface.maxX - surface.minX, surface.maxZ - surface.minZ);
            const heart = surface.meshes.some(m => m.userData.cakeBaseShape === "heart");
            const candleTiers = asset === "candle_number" && surface.round && surface.ledges?.tiers;
            const candidates = pendingPlacement.pieces.map(({ id, layout }) => {
                const topOnly = staysOnTop(id);
                const model = buildModel(asset, gltf, width, layout?.size, candleNumber, layout?.rotation,
                    topOnly && asset !== "chocolate" && heart, candleTiers);
                return { ...model, id, layout, topOnly, root: new THREE.Group().add(model.object) };
            });
            fits = placement.findAvailablePlacement(candidates);
            candidates.forEach(model => model.materials.forEach(material => material.dispose()));
        }
        if (!fits) noSpace();
        finishPlacement(fits);
    }, [pendingPlacement, finishPlacement, surface, placement, arrangement, asset, candleNumber, gltf]);
    return null;
}

function ModelCheck(props) {
    const gltf = useCakeAsset(props.asset);
    return <PlacementCheck {...props} gltf={gltf} />;
}

export function CakeDecorations({ placement, surface, readOnly, cakeGroupRef }) {
    const state = useCustomization();
    const { selectedDecorations, activeDecoration, cakeTheme, toppingLayout } = state;
    const pending = !readOnly && state.pendingPlacement;
    const asset = pending?.asset === "candle" ? "candle_single" : pending?.asset === "numberCandle" ? "candle_number" : pending?.asset;
    const side = selectedDecorations.includes("floral") ? state.floralSide : null;
    const previewSide = asset === "floral" ? pending.side : null;
    const arrangement = useMemo(() => side && buildFloral(surface, cakeGroupRef.current, side, state.designStyle),
        [surface, cakeGroupRef, side, state.designStyle]);
    const preview = useMemo(() => previewSide && buildFloral(surface, cakeGroupRef.current, previewSide, state.designStyle),
        [surface, cakeGroupRef, previewSide, state.designStyle]);
    useEffect(() => () => arrangement?.group.dispose(), [arrangement]);
    useEffect(() => () => preview?.group.dispose(), [preview]);
    const theme = themeAssets[cakeTheme] || themeAssets.birthday;
    const selectFixed = readOnly ? undefined : (event) => {
        if (event.delta > 4 || event.button !== 0) return;
        event.stopPropagation();
        state.setActiveDecoration(event.eventObject.name, { source: "3d" });
    };

    const copies = new Map();
    const items = selectedDecorations.filter((id) => id !== "floral" && (secondary.has(id) || theme.includes(id)))
        .map((asset) => {
            const index = copies.get(asset) || 0;
            copies.set(asset, index + 1);
            return { id: index ? `${asset}-${index}` : asset, asset, metal: state.decorationMetals[asset] };
        });
    if (state.singleCandle) items.push({
        id: "candle", asset: "candle_single", layout: toppingLayout.candle, metal: state.candleMetal,
    });
    if (state.numberCandle) items.push({
        id: "numberCandle", asset: "candle_number", number: state.candleNumber,
        layout: toppingLayout.numberCandle, metal: toppingLayout.numberCandle.color === "white" ? "silver" : toppingLayout.numberCandle.color,
    });
    for (const id of ["chocolate", "cherry"]) {
        if (state[id]) state[`${id}Layouts`].forEach((layout, i, layouts) =>
            items.push({ id: `${id}-${i}`, asset: id, layout, quantity: layouts.length }));
    }
    if (state.balls) {
        for (const id of state.ballIds) items.push({ id, asset: "balls", layout: toppingLayout[id] });
    }
    for (const id of ["nuts", "sprinkles"]) {
        if (state[id]) items.push({ id, asset: id, layout: toppingLayout[id] });
    }
    return <>
        {arrangement && <Floral placement={placement} arrangement={arrangement} side={side} />}
        {items.map((item) => (
            <DecorationBoundary key={item.id + item.asset} asset={item.asset} onError={() => {
                if (readOnly) return;
                state.removeDecoration(item.id);
                toast.error("Couldn’t load the decoration. Select it again to retry.");
            }}>
                <Suspense fallback={<Loading id={item.id} />}>
                    {item.id === "strawberry_cream" ? <StrawberryFruit surface={surface} onSelect={selectFixed} />
                        : item.id === "nuts" || item.id === "sprinkles"
                        ? <SurfaceScatter id={item.id} surface={surface} onSelect={selectFixed} />
                        : <Decoration {...item} selected={activeDecoration === item.id}
                            surface={surface} placement={placement} readOnly={readOnly} />}
                </Suspense>
            </DecorationBoundary>
        ))}
        {pending && <DecorationBoundary asset={asset} onError={() => {
            state.finishPlacement(false, true);
            toast.error("Couldn’t load the decoration. Select it again to retry.");
        }}>
            <Suspense fallback={null}>
                {asset === "floral" || asset === "strawberry_cream"
                    ? <PlacementCheck surface={surface} placement={placement} asset={asset} arrangement={preview} />
                    : <ModelCheck surface={surface} placement={placement} asset={asset} />}
            </Suspense>
        </DecorationBoundary>}
    </>;
}
