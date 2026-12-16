import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import * as THREE from "three";
import { createCakeMaterials, loadCakeTexture, prepareCakeUVs } from "./cakeTextures";
import { useCustomization } from "../../contexts/Customization";
import CakeInscription from "../CakeInscription";
import { useToppingDragPlacement } from "../ToppingDragControls";
import { CAKE_GROUP_POSITION } from "./tierConfig";
import { useCakeAsset } from "./cakeAssets";
import { CakeDecorations, useDecorationPlacement } from "./CakeDecorations";

function useExteriorTexture({ cakeTexture, setCakeTexture }) {
    const { gl } = useThree();
    const { selectedTexture, loading } = cakeTexture;
    useEffect(() => {
        if (!loading || !selectedTexture) return;
        let active = true;
        loadCakeTexture(selectedTexture, gl).then(maps => {
            if (active) setCakeTexture(previous => previous.selectedTexture !== selectedTexture ? previous : {
                selectedTexture, applied: selectedTexture, maps, loading: false,
            });
        }).catch(error => {
            if (!active) return;
            console.warn("Could not load cake texture", selectedTexture, error);
            setCakeTexture(previous => previous.selectedTexture !== selectedTexture ? previous : {
                ...previous, selectedTexture: previous.applied, loading: false,
            });
        });
        return () => { active = false; };
    }, [selectedTexture, loading, gl, setCakeTexture]);
}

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

function applyMaterialsToScene(scene, { form, designStyle, icingMaterial, heartIcingMaterial }) {
    scene.traverse((child) => {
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
    });
    setHeartIcingObjects(scene, form === 3 && designStyle === "coquette", heartIcingMaterial);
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
        form, tierColors, cakeColor, cakeTexture, icingColor,
        inscriptionText, textFont, inscriptionColor, inscriptionLayout, setInscriptionLayout,
        textSize, selectedSize, designStyle,
    } = customization;
    const selectedTierIndex = form === 3 ? 0 : requestedTierIndex;
    const tierKey = `tier${selectedTierIndex + 1}`;
    const loadedTier = useCakeAsset(form === 3 ? "heart" : tierKey);
    const studio = useCakeEnvironment();
    useExteriorTexture(customization);
    const scene = useMemo(() => {
        const copy = loadedTier.scene.clone(true);
        copy.traverse((mesh) => {
            if (!mesh.isMesh) return;
            // The GLTF cache owns both originals, including their baked UVs.
            mesh.userData.originalModelMaterials = mesh.material;
            mesh.userData.originalGeometry = mesh.geometry;
        });
        setHeartIcingObjects(copy, false);
        return copy;
    }, [loadedTier]);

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
        applyMaterialsToScene(scene, { form, designStyle, icingMaterial, heartIcingMaterial });
        toppingDrag.reconcile(true);
        const next = toppingDrag.surface;
        if (!Number.isFinite(next?.topY)) throw new Error("Missing cake surface");
        placement.setSurface(next);
        setSurface(next);
        onReady?.(true);
    }, [scene, form, selectedTierIndex, selectedSize, designStyle, icingMaterial, heartIcingMaterial,
        toppingDrag, placement, onReady, cakeGroupRef]);

    const textured = !!cakeTexture.maps;
    const tinted = tierColors.some((tier, index) => index <= selectedTierIndex && tier.cakeColorOverride);
    const bodies = useMemo(() => surface?.meshes.filter(mesh => mesh.userData.cakeBaseShape) ?? [], [surface]);
    useLayoutEffect(() => {
        if (surface !== toppingDrag.surface || (!textured && !tinted)) return;
        for (const mesh of bodies) {
            mesh.geometry = prepareCakeUVs(mesh, cakeGroupRef.current, surface, textured);
        }
        return () => {
            for (const mesh of bodies) {
                mesh.geometry.dispose();
                mesh.geometry = mesh.userData.originalGeometry;
            }
        };
    }, [surface, toppingDrag, bodies, cakeGroupRef, textured, tinted]);

    useLayoutEffect(() => {
        if (surface !== toppingDrag.surface || (!cakeTexture.maps && !tinted)) return;
        const colors = tierColors.slice(0, selectedTierIndex + 1).map(tier => tier.cakeColorOverride ?? cakeColor.color);
        const generated = [];
        for (const mesh of bodies) {
            const underIcing = mesh.userData.cakeBaseShape === "rectangle" && designStyle === "drip";
            const materials = cakeTexture.maps
                ? createCakeMaterials(cakeTexture, colors, studio.environment, underIcing)
                : colors.map(color => {
                    const copy = mesh.userData.originalModelMaterials.clone();
                    copy.color.set(color);
                    return copy;
                });
            generated.push(...materials);
            mesh.material = materials.length === 1 ? materials[0] : materials;
        }
        return () => {
            for (const mesh of bodies) mesh.material = mesh.userData.originalModelMaterials;
            generated.forEach(material => material.dispose());
        };
    }, [surface, toppingDrag, bodies, cakeTexture.maps, tinted, tierColors, cakeColor, selectedTierIndex, designStyle, studio]);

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
