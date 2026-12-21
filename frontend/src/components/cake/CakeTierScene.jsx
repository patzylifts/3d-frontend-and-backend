import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { createCakeMaterials, loadCakeTexture, prepareCakeUVs } from "./cakeTextures";
import { createDripGeometry } from "./dripGeometry";
import { createCreamSurface } from "./strawberryCream";
import WaferPaper from "./WaferPaper";
import { useCustomization } from "../../contexts/Customization";
import CakeInscription from "../CakeInscription";
import { useToppingDragPlacement } from "../ToppingDragControls";
import { CAKE_GROUP_POSITION } from "./tierConfig";
import { cakeBaseId, useCakeAsset } from "./cakeAssets";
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

function applyMaterialsToScene(scene, { form, designStyle, heartIcingMaterial }) {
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
            child.visible = false;
            return;
        }
        child.userData.cakeBaseShape = shape;
    });
    setHeartIcingObjects(scene, form === 3 && designStyle === "coquette", heartIcingMaterial);
}

// A small, repeatable grain catches the light without another texture download.
function icingGrain() {
    let seed = 37;
    const pixels = Uint8Array.from({ length: 128 * 128 }, () => {
        seed = seed * 16807 % 2147483647;
        return seed % 256;
    });
    const map = new THREE.DataTexture(pixels, 128, 128, THREE.RedFormat);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.setScalar(3);
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return map;
}

export function CakeTierScene({ selectedTierIndex: requestedTierIndex, autoSpin, cakeGroupRef, controlsRef, onReady, readOnlyToppings = false }) {
    const customization = useCustomization();
    const {
        form, tierColors, cakeColor, cakeTexture, icingColor,
        inscriptionText, textFont, inscriptionColor, inscriptionLayout, setInscriptionLayout,
        textSize, selectedSize, designStyle,
    } = customization;
    const selectedTierIndex = form === 3 ? 0 : requestedTierIndex;
    const loadedTier = useCakeAsset(cakeBaseId(form, selectedTierIndex, designStyle));
    const stand = useCakeAsset("stand");
    const studio = useThree(state => state.scene);
    const pointerRaycaster = useThree(state => state.raycaster);
    useExteriorTexture(customization);
    const grain = useMemo(() => designStyle === "drip" ? icingGrain() : null, [designStyle]);
    const icingMaterial = useMemo(() => new THREE.MeshPhysicalMaterial({
        metalness: 0,
        side: THREE.DoubleSide,
        ...(grain ? {
            bumpMap: grain, bumpScale: 0.075, envMapIntensity: 0.45,
            roughness: 0.28, clearcoat: 0.24, clearcoatRoughness: 0.27,
        } : {
            roughness: 0.5, clearcoat: 0.12, clearcoatRoughness: 0.45,
        }),
    }), [grain]);
    useEffect(() => () => {
        grain?.dispose();
        icingMaterial.dispose();
    }, [grain, icingMaterial]);
    // Color changes must keep the same mesh that placement raycasts use.
    useLayoutEffect(() => {
        const chocolate = !icingColor || icingColor.name === "chocolate";
        icingMaterial.color.set(grain && chocolate ? "#23120B" : icingColor?.color || "#3B1F18");
        if (grain) icingMaterial.envMap = studio.environment;
    }, [icingColor, icingMaterial, grain, studio]);

    const { scene, dripGeometry } = useMemo(() => {
        const copy = loadedTier.scene.clone(true);
        // Base-2 retains the original transform, which differs on heart cakes.
        copy.getObjectByName("Base-2").add(stand.scene.clone(true));
        copy.traverse((mesh) => {
            if (!mesh.isMesh) return;
            // The GLTF cache owns both originals, including their baked UVs.
            mesh.userData.originalModelMaterials = mesh.material;
            mesh.userData.originalGeometry = mesh.geometry;
        });
        applyMaterialsToScene(copy, { form, designStyle, heartIcingMaterial: icingMaterial });
        if (designStyle !== "drip" || form === 3) return { scene: copy };
        const geometry = createDripGeometry(copy, form === 1, selectedTierIndex + 1);
        const drip = new THREE.Mesh(geometry, icingMaterial);
        // Skip canvas pointer events, but keep the chocolate cap for placement probes.
        drip.raycast = (raycaster, hits) => raycaster === pointerRaycaster
            ? null : THREE.Mesh.prototype.raycast.call(drip, raycaster, hits);
        drip.userData.cakeDrip = true;
        drip.castShadow = drip.receiveShadow = true;
        copy.add(drip);
        return { scene: copy, dripGeometry: geometry };
    }, [loadedTier, stand, form, designStyle, selectedTierIndex, icingMaterial, pointerRaycaster]);
    useEffect(() => () => dripGeometry?.dispose(), [dripGeometry]);

    useLayoutEffect(() => {
        const stand = [];
        scene.traverseVisible(mesh => {
            if (!mesh.isMesh || !mesh.material.name.startsWith("Poliigon_MetalGoldPaint")) return;
            const material = mesh.material.clone();
            material.setValues({
                metalness: 0.9, roughness: 0.3, metalnessMap: null, roughnessMap: null,
                envMap: studio.environment, envMapIntensity: 0.65,
            });
            mesh.material = material;
            stand.push(mesh);
        });
        return () => stand.forEach(mesh => {
            mesh.material.dispose();
            mesh.material = mesh.userData.originalModelMaterials;
        });
    }, [scene, studio]);

    const [surface, setSurface] = useState(null);
    const [toppingSurface, setToppingSurface] = useState(null);
    const placement = useDecorationPlacement({ cakeGroupRef, controlsRef, customization, readOnlyToppings });
    const toppingDrag = useToppingDragPlacement({
        scene, cakeGroupRef, controlsRef, state: customization, readOnly: readOnlyToppings, placement,
    });
    useLayoutEffect(() => {
        toppingDrag.reconcile(true);
        const next = toppingDrag.surface;
        if (!Number.isFinite(next?.topY)) throw new Error("Missing cake surface");
        const top = customization.strawberryCream ? createCreamSurface(next) : next;
        if (top.cream) cakeGroupRef.current.add(top.cream);
        placement.setSurface(top, next);
        setToppingSurface(top);
        setSurface(next);
        onReady?.(true);
        return () => {
            if (!top.cream) return;
            top.cream.removeFromParent();
            top.cream.geometry.dispose();
            top.cream.material.dispose();
        };
    }, [scene, form, selectedTierIndex, selectedSize, designStyle, customization.strawberryCream,
        toppingDrag, placement, onReady, cakeGroupRef]);

    const finish = cakeTexture.applied;
    const tinted = tierColors.some((tier, index) => index <= selectedTierIndex && tier.cakeColorOverride);
    const bodies = useMemo(() => surface?.meshes.filter(mesh => mesh.userData.cakeBaseShape) ?? [], [surface]);
    useLayoutEffect(() => {
        if (surface !== toppingDrag.surface || (!finish && !tinted)) return;
        for (const mesh of bodies) {
            mesh.geometry = prepareCakeUVs(mesh, cakeGroupRef.current, surface, finish);
        }
        return () => {
            for (const mesh of bodies) {
                mesh.geometry.dispose();
                mesh.geometry = mesh.userData.originalGeometry;
            }
        };
    }, [surface, toppingDrag, bodies, cakeGroupRef, finish, tinted]);

    // Only the untouched default needs the glare correction. Custom finishes own their roughness maps.
    const matte = form !== 3 && !cakeTexture.maps && !tinted;
    useLayoutEffect(() => {
        if (surface !== toppingDrag.surface || (!cakeTexture.maps && !tinted && !matte)) return;
        const colors = tierColors.slice(0, selectedTierIndex + 1).map(tier => tier.cakeColorOverride ?? cakeColor.color);
        const generated = [];
        for (const mesh of bodies) {
            const underIcing = mesh.userData.cakeBaseShape === "rectangle" && designStyle === "drip";
            const materials = cakeTexture.maps
                ? createCakeMaterials(cakeTexture, colors, studio.environment, underIcing)
                : (tinted ? colors : [null]).map(color => {
                    const copy = mesh.userData.originalModelMaterials.clone();
                    if (color) copy.color.set(color);
                    return copy;
                });
            if (matte) for (const material of materials) {
                material.setValues({
                    roughness: 0.84, metalness: 0, emissiveIntensity: 0,
                    envMap: studio.environment, envMapIntensity: 0.28,
                });
                // Keep variations in the roughness map within the matte frosting range.
                if (material.roughnessMap) {
                    const prepare = material.onBeforeCompile;
                    const key = material.customProgramCacheKey();
                    material.customProgramCacheKey = () => key + "-matte";
                    material.onBeforeCompile = (shader, renderer) => {
                        prepare.call(material, shader, renderer);
                        shader.fragmentShader = shader.fragmentShader.replace("#include <roughnessmap_fragment>",
                            "#include <roughnessmap_fragment>\n roughnessFactor = mix(0.78, 0.88, roughnessFactor);");
                    };
                }
            }
            generated.push(...materials);
            mesh.material = materials.length === 1 ? materials[0] : materials;
        }
        return () => {
            for (const mesh of bodies) mesh.material = mesh.userData.originalModelMaterials;
            generated.forEach(material => material.dispose());
        };
    }, [surface, toppingDrag, bodies, cakeTexture.maps, tinted, tierColors, cakeColor, selectedTierIndex, designStyle, studio, matte]);

    const activeTierBounds = useMemo(() => toppingSurface && new THREE.Box3(
        new THREE.Vector3(toppingSurface.minX, toppingSurface.topY, toppingSurface.minZ),
        new THREE.Vector3(toppingSurface.maxX, toppingSurface.topY, toppingSurface.maxZ)
    ), [toppingSurface]);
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
            {surface && cakeGroupRef.current && designStyle === "wafer_paper" && form !== 3 &&
                <WaferPaper surface={surface} cakeGroupRef={cakeGroupRef} />}
            {toppingSurface && cakeGroupRef.current && <CakeDecorations placement={placement} surface={toppingSurface} readOnly={readOnlyToppings} cakeGroupRef={cakeGroupRef} />}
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
                toppingDrag={placement}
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
