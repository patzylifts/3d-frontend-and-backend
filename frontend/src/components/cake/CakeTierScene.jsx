import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import * as THREE from "three";
import { DEFAULT_FLAVOR, FLAVOR_VISUALS, useCustomization } from "../../contexts/Customization";
import CakeInscription from "../CakeInscription";
import { useToppingDragPlacement } from "../ToppingDragControls";
import { CAKE_GROUP_POSITION } from "./tierConfig";
import { useCakeAsset } from "./cakeAssets";
import { CakeDecorations, useDecorationPlacement } from "./CakeDecorations";

const TEXTURE_URLS = {
    choco: {
        map: "https://cdn.jsdelivr.net/gh/patzylifts/cake-assets@main/textures/choco_chiffon/Abstract_Organic_007_basecolor.jpg",
        normalMap: "https://cdn.jsdelivr.net/gh/patzylifts/cake-assets@main/textures/choco_chiffon/Abstract_Organic_006_normal.jpg",
        roughnessMap: "https://cdn.jsdelivr.net/gh/patzylifts/cake-assets@main/textures/choco_chiffon/Abstract_Organic_006_roughness.jpg",
        aoMap: "https://cdn.jsdelivr.net/gh/patzylifts/cake-assets@main/textures/choco_chiffon/Abstract_Organic_006_ambientOcclusion.jpg",
    },
    vanilla: {
        map: "https://cdn.jsdelivr.net/gh/patzylifts/cake-assets@main/vanilla/vanilla_chiffon_diffuseOriginal.jpg",
        normalMap: "https://cdn.jsdelivr.net/gh/patzylifts/cake-assets@main/vanilla/vanilla_chiffon_normal.jpg",
        roughnessMap: "https://cdn.jsdelivr.net/gh/patzylifts/cake-assets@main/vanilla/vanilla_chiffon_roughness.jpg",
        aoMap: "https://cdn.jsdelivr.net/gh/patzylifts/cake-assets@main/vanilla/vanilla_chiffon_ao.jpg",
    },
    ube: {
        map: "https://cdn.jsdelivr.net/gh/patzylifts/cake-assets@main/ube/ube_chiffon_diffuseOriginal.jpg",
        normalMap: "https://cdn.jsdelivr.net/gh/patzylifts/cake-assets@main/ube/ube_chiffon_normal.jpg",
        roughnessMap: "https://cdn.jsdelivr.net/gh/patzylifts/cake-assets@main/ube/ube_chiffon_roughness.jpg",
        aoMap: "https://cdn.jsdelivr.net/gh/patzylifts/cake-assets@main/ube/ube_chiffon_ao.jpg",
    },
};

// Optional flavor maps must never suspend the cake or its pointer handlers.
function useFlavorMaps(keys) {
    const [maps, setMaps] = useState({});
    useEffect(() => {
        if (!keys) return;
        let active = true;
        const loader = new THREE.TextureLoader();
        const textures = [];
        for (const key of keys.split("|")) {
            for (const [property, url] of Object.entries(TEXTURE_URLS[key])) {
                textures.push(loader.load(url, (texture) => {
                    if (active) setMaps((prev) => ({
                        ...prev, [key]: { ...prev[key], [property]: texture },
                    }));
                }, undefined, () => { /* The material keeps its flavor tint. */ }));
            }
        }
        return () => {
            active = false;
            textures.forEach((texture) => texture.dispose());
        };
    }, [keys]);
    return maps;
}

const frosting = { roughness: 0.8, metalness: 0, envMapIntensity: 0.35 };

const getFlavorMaterialProps = (flavorName, textureByFlavor, fallbackColor) => {
    // Choco's original material tint is darker than its UI flavor swatch.
    const flavorColor = flavorName === DEFAULT_FLAVOR ? "#683434" : FLAVOR_VISUALS[flavorName]?.color;
    return {
        color: fallbackColor || flavorColor,
        ...frosting,
        ...(textureByFlavor[flavorName] || {})
    };
};

const isHeartCakeBase = (name) => {
    const lname = (name || "").toLowerCase();
    return lname === "heart" || lname === "cake_heart";
};

const getCakeShape = (name) => {
    const lname = (name || "").toLowerCase();
    if (isHeartCakeBase(lname)) return "heart";
    if (lname.includes("rectangle") || lname.includes("rect") || lname.includes("cube")) return "rectangle";
    if (lname.includes("round") || lname === "cake" || /^cake([._]\d+)?$/.test(lname)) return "round";
    return null;
};

const forEachMaterial = (materialValue, callback) => {
    if (Array.isArray(materialValue)) materialValue.forEach(callback);
    else if (materialValue) callback(materialValue);
};

const isHeartIcingObject = (object) => {
    const name = (object?.name || "").toLowerCase().replace(/[^a-z]/g, "");
    return name.includes("icingheart") || name.includes("hearticing");
};

const isInsideHeartIcing = (object) => {
    let current = object;
    while (current) {
        if (isHeartIcingObject(current)) return true;
        current = current.parent;
    }
    return false;
};

const setHeartIcingObjects = (scene, visible, material = null) => {
    if (!scene) return;
    const roots = [];
    scene.traverse((object) => {
        if (isHeartIcingObject(object)) roots.push(object);
    });
    roots.forEach((root) => root.traverse((object) => {
        object.visible = visible;
        if (material && object.isMesh) object.material = material;
    }));
};

const cloneHeartBaseMaterial = (mesh) => {
    if (mesh.userData.cakeBaseShape !== "heart" || !mesh.material?.clone || Array.isArray(mesh.material)) return;
    const previousMaterial = mesh.material;
    mesh.material = mesh.material.clone();
    if (previousMaterial !== mesh.userData.originalModelMaterials) previousMaterial.dispose();
};

const sceneMaterialStates = new WeakMap();

function applyMaterialsToScene(scene, {
    defaultCakeColor, tierColors, form, selectedLayerFlavors, textureByFlavor,
    tierIndex, designStyle, icingMaterial, heartIcingMaterial, envMap,
}) {
    const previous = sceneMaterialStates.get(scene);
    const updateScene = !previous || previous.form !== form || previous.designStyle !== designStyle ||
        previous.icingMaterial !== icingMaterial;
    const cakeMeshes = [];

    if (updateScene) scene.traverse((child) => {
        if (!child.isMesh) return;
        child.castShadow = child.receiveShadow = true;
        if (isInsideHeartIcing(child)) return;
        // Multi-primitive GLB nodes keep the shape name on their parent.
        const node = child.parent === scene ? child : child.parent;
        const name = node.name.toLowerCase();
        const shape = getCakeShape(name);
        if (!shape) return;
        child.visible = shape === (form === 1 ? "round" : form === 3 ? "heart" : "rectangle");
        if (name.includes("icing")) {
            child.visible = child.visible && designStyle === "drip";
            child.userData.cakeDrip = true;
            child.material = icingMaterial;
            return;
        }
        child.userData.cakeBaseShape = shape;
        cakeMeshes.push(child);
    });

    let sortedCakeMeshes = previous?.cakeMeshes || [];
    if (updateScene) {
        scene.updateWorldMatrix(true, true);
        sortedCakeMeshes = cakeMeshes
            .filter((mesh) => mesh.visible)
            .map((mesh) => {
                const box = new THREE.Box3().setFromObject(mesh);
                return { mesh, y: box.getCenter(new THREE.Vector3()).y };
            })
            .sort((a, b) => a.y - b.y)
            .map(({ mesh }) => mesh);
    }

    const cakeLayers = new Map(previous?.cakeLayers);
    sortedCakeMeshes.forEach((mesh, idx) => {
        const flavorName = selectedLayerFlavors[idx] ?? DEFAULT_FLAVOR;
        const flavorDefaultColor = defaultCakeColor?.[flavorName] || getFlavorMaterialProps(flavorName, textureByFlavor).color;
        const effectiveCakeColor = flavorName === "Ube Chiffon" ? flavorDefaultColor
            : tierColors[idx]?.cakeColorOverride ?? flavorDefaultColor;
        const hasDefaultModelAppearance = flavorName === DEFAULT_FLAVOR &&
            tierColors[idx]?.cakeColorOverride == null;
        if (hasDefaultModelAppearance) {
            const originalMaterials = mesh.userData.originalModelMaterials;
            if (originalMaterials) {
                const previousLayer = cakeLayers.get(mesh);
                if (previousLayer?.material && previousLayer.material !== originalMaterials) {
                    forEachMaterial(previousLayer.material, (material) => material.dispose());
                }
                mesh.material = originalMaterials;
                forEachMaterial(mesh.material, material => material.setValues({ ...frosting, envMap }));
            }
            cakeLayers.set(mesh, { material: mesh.material, flavorName, cakeColor: effectiveCakeColor });
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            return;
        }
        const materialProps = getFlavorMaterialProps(flavorName, textureByFlavor, effectiveCakeColor);
        materialProps.envMap = envMap;
        const previousLayer = cakeLayers.get(mesh);
        if (!previousLayer || previousLayer.material !== mesh.material || mesh.material === mesh.userData.originalModelMaterials) {
            if (previousLayer?.material && previousLayer.material !== mesh.userData.originalModelMaterials) {
                forEachMaterial(previousLayer.material, (material) => material.dispose());
            }
            mesh.material = new THREE.MeshStandardMaterial(materialProps);
        } else if (previousLayer.flavorName !== flavorName ||
            ["map", "normalMap", "roughnessMap", "aoMap"].some((key) => mesh.material[key] !== (materialProps[key] ?? null))) {
            cloneHeartBaseMaterial(mesh);
            mesh.material.setValues({
                ...materialProps,
                ...Object.fromEntries(["map", "normalMap", "roughnessMap", "aoMap"].map((key) => [key, materialProps[key] ?? null])),
            });
            mesh.material.needsUpdate = true;
        } else if (previousLayer.cakeColor !== effectiveCakeColor) {
            cloneHeartBaseMaterial(mesh);
            mesh.material.color.set(effectiveCakeColor);
        }
        cakeLayers.set(mesh, { material: mesh.material, flavorName, cakeColor: effectiveCakeColor });
        mesh.castShadow = true;
        mesh.receiveShadow = true;
    });

    setHeartIcingObjects(scene, form === 3 && designStyle === "coquette", heartIcingMaterial);

    sceneMaterialStates.set(scene, { form, tierIndex, designStyle, icingMaterial, cakeMeshes: sortedCakeMeshes, cakeLayers });
}

function useCakeEnvironment() {
    const { scene: studio, gl } = useThree();
    useLayoutEffect(() => {
        if (studio.environment) return;
        const room = new RoomEnvironment();
        const generator = new THREE.PMREMGenerator(gl);
        const environment = generator.fromScene(room, 0.08, 0.1, 100, { size: 64 });
        room.dispose();
        generator.dispose();
        const intensity = studio.environmentIntensity;
        studio.environment = environment.texture;
        studio.environmentIntensity = 0.48;
        return () => {
            studio.environment = null;
            studio.environmentIntensity = intensity;
            environment.dispose();
        };
    }, [gl, studio]);
    return studio;
}

export function CakeTierScene({ selectedTierIndex: requestedTierIndex, autoSpin, cakeGroupRef, controlsRef, onReady, readOnlyToppings = false }) {
    const customization = useCustomization();
    const {
        form, tierColors, defaultCakeColor, icingColor, flavors, flavorTextureMap, tierFlavors,
        inscriptionText, textFont, inscriptionColor, inscriptionLayout, setInscriptionLayout,
        textSize, selectedSize, designStyle,
    } = customization;
    const selectedTierIndex = form === 3 ? 0 : requestedTierIndex;
    const tierKey = `tier${selectedTierIndex + 1}`;
    const loadedTier = useCakeAsset(form === 3 ? "heart" : tierKey);
    const studio = useCakeEnvironment();
    const scene = useMemo(() => {
        const copy = loadedTier.scene.clone(true);
        copy.traverse((mesh) => {
            if (!mesh.isMesh) return;
            mesh.material = Array.isArray(mesh.material)
                ? mesh.material.map((material) => material.clone()) : mesh.material.clone();
            mesh.userData.originalModelMaterials = mesh.material;
        });
        setHeartIcingObjects(copy, false);
        return copy;
    }, [loadedTier]);

    useEffect(() => () => {
        const materials = new Set();
        scene.traverse((mesh) => {
            if (!mesh.isMesh) return;
            forEachMaterial(mesh.material, (material) => materials.add(material));
            forEachMaterial(mesh.userData.originalModelMaterials, (material) => materials.add(material));
        });
        materials.forEach((material) => material.dispose());
    }, [scene]);

    const selectedLayerFlavors = tierFlavors[tierKey];
    const keys = [...new Set(selectedLayerFlavors
        .filter((flavor, i) => flavor !== DEFAULT_FLAVOR || tierColors[i]?.cakeColorOverride != null)
        .map((flavor) => flavorTextureMap[flavor] || "choco"))].join("|");
    const textureSetsByKey = useFlavorMaps(keys);
    const textureByFlavor = useMemo(() => Object.fromEntries(
        flavors.map((name) => [name, textureSetsByKey[flavorTextureMap[name] || "choco"]])
    ), [flavors, flavorTextureMap, textureSetsByKey]);
    const icingMaterial = useMemo(() => new THREE.MeshPhysicalMaterial({
        color: icingColor?.color || "#3B1F18",
        roughness: 0.5,
        metalness: 0,
        clearcoat: 0.12,
        clearcoatRoughness: 0.45,
        side: THREE.DoubleSide,
    }), [icingColor?.color]);
    const heartIcingMaterial = useMemo(() => {
        const material = icingMaterial.clone();
        material.color.set(icingColor?.color || "#3B1F18");
        return material;
    }, [icingMaterial, icingColor?.color]);
    useEffect(() => () => icingMaterial.dispose(), [icingMaterial]);
    useEffect(() => () => heartIcingMaterial.dispose(), [heartIcingMaterial]);

    const [surface, setSurface] = useState(null);
    const placement = useDecorationPlacement({ cakeGroupRef, controlsRef, customization, readOnlyToppings });
    const toppingDrag = useToppingDragPlacement({
        scene, cakeGroupRef, controlsRef, state: customization, readOnly: readOnlyToppings, placement,
    });
    useLayoutEffect(() => {
        applyMaterialsToScene(scene, {
            form, tierIndex: selectedTierIndex, selectedLayerFlavors, tierColors, defaultCakeColor,
            textureByFlavor, designStyle, icingMaterial, heartIcingMaterial, envMap: studio.environment,
        });
        toppingDrag.reconcile(true);
        const next = toppingDrag.surface;
        if (!Number.isFinite(next?.topY)) throw new Error("Missing cake surface");
        placement.setSurface(next);
        setSurface(next);
        onReady?.(true);
    }, [scene, form, selectedTierIndex, selectedSize, selectedLayerFlavors, tierColors, defaultCakeColor,
        textureByFlavor, designStyle, icingMaterial, heartIcingMaterial, toppingDrag, placement, onReady, studio]);

    const activeTierBounds = useMemo(() => surface && new THREE.Box3(
        new THREE.Vector3(surface.minX, surface.topY, surface.minZ),
        new THREE.Vector3(surface.maxX, surface.topY, surface.maxZ)
    ), [surface]);
    const inscriptionDragging = useRef(false);
    useFrame((_, delta) => {
        if (autoSpin && cakeGroupRef.current && !placement.isDragging.current && !inscriptionDragging.current) {
            cakeGroupRef.current.rotation.y -= delta * 0.4;
        }
    });

    return (
        <group ref={cakeGroupRef} dispose={null} position={CAKE_GROUP_POSITION}>
            <primitive
                object={scene}
                position={selectedTierIndex === 0 ? [0, 0, 0] : [0, -0.95, 0]}
                scale={selectedTierIndex === 0 ? 1 : 0.9}
                rotation={selectedTierIndex === 0 ? [0, 0, 0] : [0, Math.PI, 0]}
            />
            {surface && <CakeDecorations placement={placement} surface={surface} readOnly={readOnlyToppings} />}
            {surface && <CakeInscription
                selectedTierIndex={selectedTierIndex}
                text={inscriptionText}
                font={textFont}
                color={inscriptionColor}
                topY={activeTierBounds?.max.y}
                messageLayout={inscriptionLayout}
                textSize={textSize}
                onLayoutChange={setInscriptionLayout}
                surfaceBounds={activeTierBounds}
                surfaceScene={scene}
                controlsRef={controlsRef}
                draggingRef={inscriptionDragging}
                toppingDrag={toppingDrag}
                round={form === 1}
                readOnly={readOnlyToppings}
            />}
        </group>
    );
}



export function Tier1Cake(props) { return <CakeTierScene {...props} selectedTierIndex={0} />; }
export function Tier2Cake(props) { return <CakeTierScene {...props} selectedTierIndex={1} />; }
export function Tier3Cake(props) { return <CakeTierScene {...props} selectedTierIndex={2} />; }
export function Tier4Cake(props) { return <CakeTierScene {...props} selectedTierIndex={3} />; }
