import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { TransformControls, useGLTF, useTexture } from "@react-three/drei";
import * as THREE from "three";
import { DEFAULT_FLAVOR, FLAVOR_VISUALS, TOPPING_SIZES, useCustomization } from "../../contexts/Customization";
import CakeInscription from "../CakeInscription";
import { DraggableCakeTopping, useToppingDragPlacement } from "../ToppingDragControls";
import { CAKE_GROUP_POSITION, TIER_TOP_Y, TIER_TOP_RADIUS } from "./tierConfig";
import { getGroundedNutY } from "../../utils/nutPlacement";
import { getChocolateQuaternion } from "../../utils/chocolateRotation";
import { findToppingPosition, TOPPING_PLACEMENT_GAP, TOPPING_SURFACE_OFFSET } from "../../utils/toppingDragPlacement.js";

const TIER_MODEL_URLS = {
    tier1: "https://pub-7d83e18859aa44c6be1fd8a7abf00b71.r2.dev/tiers/tier1/tier1.gltf",
    tier2: "https://pub-7d83e18859aa44c6be1fd8a7abf00b71.r2.dev/tiers/tier2/tier2.gltf",
    tier3: "https://pub-7d83e18859aa44c6be1fd8a7abf00b71.r2.dev/tiers/tier3/tier3.gltf",
    tier4: "https://pub-7d83e18859aa44c6be1fd8a7abf00b71.r2.dev/tiers/tier4/tier4.gltf",
    heart: "https://pub-7d83e18859aa44c6be1fd8a7abf00b71.r2.dev/tiers/heart/heart.gltf",
};
const DRACO_DECODER_PATH = "https://www.gstatic.com/draco/versioned/decoders/1.5.7/";

const DECORATION_BASES = [
    "birthday_topper1", "birthday_topper2", "happy_anniv_topper", "wedding_topper",
    "congrats_topper", "love_topper", "figurine", "ginko_leaf", "cute_flower",
    "giftbox", "mini_liquor", "hershey_kisses", "ribbon", "oreo", "flower1", "flower2",
];
const THEMED_DECORATIONS = new Set([
    "birthday_topper1", "birthday_topper2", "happy_anniv_topper", "wedding_topper",
    "congrats_topper", "love_topper", "figurine",
]);
const TIER1_DRIP_Y_OFFSET = 0.05;
const TOPPER_EMBED_DEPTH = 0.003;

const TIER1_CHERRY_TEXTURE = "https://cake-assets-decc.patrickticoy78.workers.dev/tier1/Cherry.jpg";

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

const TOPPING_3D_CONFIG = {
    candle: {
        yOffset: -0.010,
        rotation: [-Math.PI / 2, 0, 0],
        scale: -0.03,
        radius: 0.95,
    },
    chocolate: {
        yOffset: 0.085,
        rotation: [2.87, -0.55, -2.38],
        scale: 0.1,
        radius: 0.9,
    },
    balls: {
        yOffset: 0.02,
        rotation: [-2.24, 0.35, -0.42],
        scale: -0.06,
        radius: 0.95,
    },
    nuts: {
        yOffset: 0.02,
        rotation: [Math.PI / 2, 0, -2.81],
        scale: 0.18,
        radius: 0.92,
    },
    cherry: {
        yOffset: -0.12,
        rotation: [0, 0, 0],
        // Narrowest ledge: (0.03531237 - 2 * 0.002) / 5.16109991 = 0.006067.
        scale: 0.00606,
        radius: 0.85,
    },
    sprinkles: {
        yOffset: 0.01,
        rotation: [0, 0, 0],
        scale: 0.09,
        radius: 0.88,
    },
};

const BALLS_TIER_SCALE = [1, 0.8, 0.6, 0.55];
const CANDLE_DIGIT_SPACING = 0.25;
const CANDLE_DIGIT_FALLBACK_SCALE = 0.045;
const CANDLE_NUMBER_Y_OFFSET = [-0.12, -0.12, -0.08, -0.08];
const TIER_TOP_ROTATION = [0, 0.18, 0.25, 0.35];
const getToppingPosition = (
    layout,
    config,
    selectedTierIndex,
    candleMode,
    form,
    tierBounds,
    footprint = 0
) => {
    const tierRadius =
        TIER_TOP_RADIUS[selectedTierIndex] ?? TIER_TOP_RADIUS[0];

    const radius = config.radius * tierRadius;

    const isCandle = config === TOPPING_3D_CONFIG.candle;
    const isCherry = config === TOPPING_3D_CONFIG.cherry;

    const [placementMin, placementMax] = isCandle
        ? getCandlePlacementBounds(selectedTierIndex, candleMode)
        : [0, 100];

    let boundedX = Math.max(
        placementMin,
        Math.min(placementMax, layout.x)
    );

    let boundedY = Math.max(
        placementMin,
        Math.min(placementMax, layout.y)
    );

    if (tierBounds) {
        const margin = (isCandle ? 0.01 : 0.10) + footprint;
        const tierScale = TIER_TOP_RADIUS[selectedTierIndex] ?? 1;
        const minX = tierBounds.min.x + margin;
        const maxX = tierBounds.max.x - margin;
        const minZ = tierBounds.min.z + margin;
        const maxZ = tierBounds.max.z - margin;

        let x = THREE.MathUtils.lerp(minX, maxX, boundedX / 100);
        let z = THREE.MathUtils.lerp(minZ, maxZ, boundedY / 100);

        if (form === 1) {
            const centerX = (minX + maxX) / 2;
            const centerZ = (minZ + maxZ) / 2;
            const halfWidth = Math.max((maxX - minX) / 2, 0.001);
            const halfDepth = Math.max((maxZ - minZ) / 2, 0.001);
            const normalizedX = (x - centerX) / halfWidth;
            const normalizedZ = (z - centerZ) / halfDepth;
            const distance = Math.hypot(normalizedX, normalizedZ);

            if (distance > 1) {
                const scale = 1 / distance;
                x = centerX + normalizedX * scale * halfWidth;
                z = centerZ + normalizedZ * scale * halfDepth;
            }
        }

        const topSurfaceY =
            tierBounds.max.y ??
            TIER_TOP_Y[selectedTierIndex] ??
            TIER_TOP_Y[0];

        return [x, topSurfaceY + (isCherry ? -0.04 : config.yOffset), z];
    }



    const x = ((boundedX - 50) / 50) * radius;
    const z = ((boundedY - 50) / 50) * radius;

    const topSurfaceY =
        tierBounds?.max.y ??
        TIER_TOP_Y[selectedTierIndex] ??
        TIER_TOP_Y[0];

    let y = topSurfaceY + config.yOffset;

    if (isCherry) {
        y = topSurfaceY - 0.08;
    }

    return [x, y, z];
};

const getCandlePlacementBounds = (selectedTierIndex, candleMode = "number") => {
    // Allow the 2D UI dot to be dragged freely to the edges
    return [0, 100];
};
const getFlavorMaterialProps = (flavorName, textureByFlavor, fallbackColor) => {
    // Choco's original material tint is darker than its UI flavor swatch.
    const flavorColor = flavorName === DEFAULT_FLAVOR ? "#683434" : FLAVOR_VISUALS[flavorName]?.color;
    return {
        color: fallbackColor || flavorColor,
        roughness: flavorName === "Vanilla Chiffon" ? 1 : 0.65,
        metalness: 0.0,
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

const getDecorationInfo = (object) => {
    let current = object;
    while (current) {
        const name = (current.name || "").toLowerCase();
        let decorationKey = DECORATION_BASES.find((base) => name.includes(base));
        if (!decorationKey && name.includes("love")) {
            decorationKey = "love_topper";
        }
        if (decorationKey) {
            return { decorationKey, name: `${name} ${(object.name || "").toLowerCase()}`, root: current };
        }
        current = current.parent;
    }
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

const getNodeScaleArray = (node, multiplier = 1) => {
    if (!node?.scale) {
        const fallback = CANDLE_DIGIT_FALLBACK_SCALE * multiplier;
        return [fallback, fallback, fallback];
    }

    return [
        node.scale.x * multiplier,
        node.scale.y * multiplier,
        node.scale.z * multiplier,
    ];
};

const getToppingFootprint = (geometry, scale) => {
    if (!geometry) return 0;
    geometry.computeBoundingSphere();
    return (geometry.boundingSphere?.radius || 0) * Math.abs(scale);
};

const getNodeHorizontalHalfExtents = (node, scale, rotation) => {
    if (!node?.geometry) return { x: 0, z: 0 };
    node.geometry.computeBoundingBox();

    const transformedBounds = node.geometry.boundingBox.clone().applyMatrix4(
        new THREE.Matrix4().compose(
            new THREE.Vector3(),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
            new THREE.Vector3(...scale.map((value) => Math.abs(value)))
        )
    );

    return {
        x: Math.max(Math.abs(transformedBounds.min.x), Math.abs(transformedBounds.max.x)),
        z: Math.max(Math.abs(transformedBounds.min.z), Math.abs(transformedBounds.max.z)),
    };
};

const getNodeWidth = (node) => {
    if (!node?.geometry) return 0;
    node.geometry.computeBoundingBox();
    return (node.geometry.boundingBox?.max.x - node.geometry.boundingBox?.min.x || 0) *
        Math.abs(node.scale?.x || CANDLE_DIGIT_FALLBACK_SCALE);
};

const getCenteredNutTransform = (tierBounds, selectedTierIndex, form, geometries = []) => {
    const baseScale = TOPPING_3D_CONFIG.nuts.scale * TOPPING_SIZES.medium;

    // 1. Permanently fix the off-center pivot by centering the 3D geometry
    geometries.forEach((g) => {
        if (g && !g.userData.isCentered) {
            g.center();
            g.userData.isCentered = true;
        }
    });

    // 2. Measure the cake surface width
    const size = new THREE.Vector3();
    if (tierBounds) tierBounds.getSize(size);
    const topWidth = Math.min(size.x || 2, size.z || 2);

    // 3. Measure the actual dimensions of the nuts 
    let maxLocalX = 0, maxLocalY = 0;
    geometries.forEach((geometry) => {
        if (!geometry) return;
        geometry.computeBoundingBox();
        const boxSize = geometry.boundingBox.getSize(new THREE.Vector3());
        maxLocalX = Math.max(maxLocalX, boxSize.x);
        maxLocalY = Math.max(maxLocalY, boxSize.y);
    });

    const nutWorldWidth = Math.max(maxLocalX, maxLocalY);

    // 4. Calculate the proper scale-down size
    const coverageRatio = form === 1 ? 0.55 : 0.55;
    const targetWidth = topWidth * coverageRatio;

    const currentBaseWidth = nutWorldWidth * Math.abs(baseScale);
    const fitScale = currentBaseWidth > 0 ? (targetWidth / currentBaseWidth) : 0.5;
    const finalScale = baseScale * fitScale;

    // 5. Calculate perfect Y height to sit flush on the cake
    const topY = tierBounds?.max?.y ?? TIER_TOP_Y[selectedTierIndex] ?? TIER_TOP_Y[0];

    return {
        // X and Z are locked to 0 for a perfect center placement!
        position: [0, getGroundedNutY(geometries, finalScale, TOPPING_3D_CONFIG.nuts.rotation, topY), 0],
        scale: finalScale,
    };
}

const ICING_TRANSFORMS = {
    0: {
        round: {
            position: [0, -0.775166, 0],
            scale: [1.2, 1.013, 1.2],
        },
        rectangle: {
            position: [0.008, -1.249, -0.000],
            scale: [1.268, 1.146, 1.267],
        },
    },

    1: {
        round: {
            position: [0, 0, 0],
            scale:[1.01, 1.0, 1.01],
        },
        rectangle: {
            position: [0, 0, 0],
            scale: [1.01, 1.0, 1.01],
        },
    },

    2: {
        round: {
            position: [0, 0, 0],
            scale: [1.01, 1.0, 1.01],
        },
        rectangle: {
            position: [0, 0, 0],
            scale: [1.01, 1.0, 1.01],
        },
    },

    3: {
        round: {
            position: [0, 0, 0],
            scale: [1.01, 1.0, 1.01],
        },
        rectangle: {
            position: [0, 0, 0],
            scale: [1.01, 1.0, 1.01],
        },
    },
};

const sceneMaterialStates = new WeakMap();

function applyMaterialsToScene(scene, {
    cakeColor,
    defaultCakeColor,
    tierColors = [],
    form,
    selectedLayerFlavors = [],
    textureByFlavor = {},
    icingColor,
    cherryTexture,
    cherryVisible = false,
    sprinklesVisible = false,
    tierIndex = 0,
    designStyle = "simple",
    cakeTheme = "birthday",
    selectedDecoration = null,
    selectedDecorations = [],
    decorationTransforms = {},
    icingMaterial,
    heartIcingMaterial,
    cherryMaterial,
}) {
    if (!scene) return;

    const previous = sceneMaterialStates.get(scene);
    const updateScene = !previous || previous.form !== form || previous.tierIndex !== tierIndex ||
        previous.icingColor !== icingColor?.color || previous.cherryTexture !== cherryTexture ||
        previous.cherryVisible !== cherryVisible || previous.sprinklesVisible !== sprinklesVisible ||
        previous.designStyle !== designStyle || previous.cakeTheme !== cakeTheme ||
        previous.selectedDecoration !== selectedDecoration ||
        previous.selectedDecorations?.join("|") !== selectedDecorations.join("|") ||
        previous.decorationTransforms !== decorationTransforms;
    const cakeMeshes = [];
    const transformedDecorationRoots = new Set();

    // Color and flavor edits reuse the mounted scene and its sorted cake meshes.
    if (updateScene) scene.traverse((child) => {
        if (!child.isMesh) return;

        const lname = (child.name || "").toLowerCase();

        if (isInsideHeartIcing(child)) {
            child.visible = form === 3 && designStyle === "coquette";
            child.material = heartIcingMaterial;
            child.castShadow = true;
            child.receiveShadow = true;
            return;
        }

        if (lname.includes("chandel") || lname.includes("candle")) { child.visible = false; return; }
        if (lname.includes("nut")) { child.visible = false; return; }
        if (lname.includes("bar") || lname.includes("choco")) { child.visible = false; return; }
        if (lname.includes("ball")) { child.visible = false; return; }

        if (lname.includes("icing")) {
            const isRectangleIcing =
                lname.includes("rectangle") || lname.includes("rect");

            const isRoundIcing =
                lname.includes("round");

            child.visible = form !== 3 && designStyle === "drip" && (
                (!isRectangleIcing && !isRoundIcing) ||
                (isRoundIcing && form === 1) ||
                (isRectangleIcing && form === 2)
            );

            child.material = icingMaterial;

            if (child.visible) {
                const type = isRectangleIcing ? "rectangle" : "round";

                const transform =
                    ICING_TRANSFORMS[tierIndex]?.[type];

                if (transform) {
                    child.position.set(...transform.position);
                    if (tierIndex === 0) child.position.y += TIER1_DRIP_Y_OFFSET;
                    child.scale.set(...transform.scale);
                }
            }

            child.castShadow = true;
            child.receiveShadow = true;

            return;
        }

        const decoration = getDecorationInfo(child);
        if (decoration) {
            const { decorationKey, name: decorationName } = decoration;
            const isHeart = decorationName.includes("_heart") || form === 3 && !decorationName.includes("_round") && !decorationName.includes("_rect");
            const isCompatibleWithShape =
                !decorationName.includes("_round") && !decorationName.includes("_rectangle") && !decorationName.includes("_rect") && !decorationName.includes("_heart")
                    || (decorationName.includes("_round") && form === 1)
                    || ((decorationName.includes("_rectangle") || decorationName.includes("_rect")) && form === 2)
                    || (isHeart && form === 3);
            const selected = selectedDecorations.includes(decorationKey) || selectedDecoration === decorationKey;
            const themeCompatible =
                !THEMED_DECORATIONS.has(decorationKey)
                || (decorationKey === "figurine" && cakeTheme === "wedding")
                || (["birthday_topper1", "birthday_topper2"].includes(decorationKey) && cakeTheme === "birthday")
                || (["happy_anniv_topper", "wedding_topper"].includes(decorationKey) && cakeTheme === "wedding")
                || (decorationKey === "love_topper" && cakeTheme === "wedding")
                || (decorationKey === "congrats_topper" && cakeTheme === "others");
            child.visible = Boolean(selected && isCompatibleWithShape && themeCompatible);
            child.userData.decorationKey = decorationKey;
            const transform = decorationTransforms[decorationKey];
            if (child.visible && transform && !transformedDecorationRoots.has(decoration.root)) {
                transformedDecorationRoots.add(decoration.root);
                if (transform.position) decoration.root.position.set(...transform.position);
                if (transform.rotation) decoration.root.rotation.set(...transform.rotation);
            }
            child.castShadow = true;
            child.receiveShadow = true;
            return;
        }

        if (lname.includes("cherry")) {
            // The selected topping is rendered with its configurable position below.
            child.visible = false;
            child.material = cherryMaterial;
            child.castShadow = true;
            child.receiveShadow = true;
            return;
        }

        if (lname.includes("sprinkle")) {
            const isRectangleSprinkle = lname.includes("rectangle") || lname.includes("rect");
            const isRoundSprinkle = lname.includes("round");
            child.visible = sprinklesVisible && (
                (!isRectangleSprinkle && !isRoundSprinkle) ||
                (isRoundSprinkle && form === 1) ||
                (isRectangleSprinkle && form === 2)
            );
            child.castShadow = true;
            child.receiveShadow = true;
            return;
        }

        const shape = getCakeShape(child.name);
        if (shape) {
            child.visible = (shape === "round" && form === 1) ||
                (shape === "rectangle" && form === 2) ||
                (shape === "heart" && form === 3);
            child.userData.cakeBaseShape = shape;
            cakeMeshes.push(child);
            return;
        }

        const isRect =
            child.name === "Cake_Rectangle" ||
            lname.includes("cake_rectangle") ||
            lname.includes("cake_rect") ||
            (lname.includes("rect") && lname.includes("cake"));

        const isHeart =
            lname.includes("heart") ||
            child.name === "Cake_Heart";
        if (isHeart) {
            child.visible = form === 3;
            return;
        }

        const isRound =
            !isRect && (
                child.name === "Cake" ||
                lname === "cake" ||
                lname === "cake_01" ||
                lname.includes("cake")
            );

        if (isRound) {
            child.visible = form === 1;
            cakeMeshes.push(child);
            return;
        }
        if (isRect) {
            child.visible = form === 2;
            cakeMeshes.push(child);
            return;
        }

        if (form === 3) {
            child.visible = true;
            child.castShadow = true;
            child.receiveShadow = true;
            return;
        }

        child.castShadow = true;
        child.receiveShadow = true;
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
            }
            cakeLayers.set(mesh, { material: mesh.material, flavorName, cakeColor: effectiveCakeColor });
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            return;
        }
        const materialProps = getFlavorMaterialProps(flavorName, textureByFlavor, effectiveCakeColor);
        const previousLayer = cakeLayers.get(mesh);
        if (!previousLayer || previousLayer.material !== mesh.material) {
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

    if (updateScene && sortedCakeMeshes.length) {
        scene.updateWorldMatrix(true, true);
        let topY = -Infinity;
        sortedCakeMeshes.forEach((mesh) => {
            const bounds = new THREE.Box3().setFromObject(mesh);
            topY = Math.max(topY, bounds.max.y);
        });
        if (Number.isFinite(topY)) {
            const groundedDecorationRoots = new Set();
            scene.traverse((child) => {
                if (!child.isMesh || !child.visible || !child.userData.decorationKey) return;
                const decoration = getDecorationInfo(child);
                const root = decoration?.root || child;
                if (groundedDecorationRoots.has(root)) return;
                groundedDecorationRoots.add(root);
                root.updateWorldMatrix(true, false);
                const decorationBounds = new THREE.Box3();
                root.traverse((part) => {
                    if (part.isMesh && part.visible) decorationBounds.expandByObject(part);
                });
                if (decorationBounds.isEmpty()) return;
                const worldPosition = root.getWorldPosition(new THREE.Vector3());
                worldPosition.y += topY - TOPPER_EMBED_DEPTH - decorationBounds.min.y;
                if (root.parent) root.position.copy(root.parent.worldToLocal(worldPosition));
                else root.position.y += topY - TOPPER_EMBED_DEPTH - decorationBounds.min.y;
                root.updateWorldMatrix(true, false);
            });
        }
    }

    setHeartIcingObjects(scene, form === 3 && designStyle === "coquette", heartIcingMaterial);

    sceneMaterialStates.set(scene, {
        form, tierIndex, icingColor: icingColor?.color, cherryTexture, cherryVisible, sprinklesVisible,
        designStyle, cakeTheme, selectedDecoration, selectedDecorations, decorationTransforms,
        cakeMeshes: sortedCakeMeshes, cakeLayers,
    });
}

export function CakeTierScene({ selectedTierIndex: requestedTierIndex, autoSpin, cakeGroupRef, controlsRef, onReady, readOnlyToppings = false }) {
    const customization = useCustomization();
    const form = customization.form;
    const selectedTierIndex = form === 3 ? 0 : requestedTierIndex;
    const activeTierUrl = form === 3
        ? TIER_MODEL_URLS.heart
        : TIER_MODEL_URLS[`tier${selectedTierIndex + 1}`] || TIER_MODEL_URLS.tier1;
    const loadedTier = useGLTF(activeTierUrl, DRACO_DECODER_PATH);
    // Each canvas needs its own scene graph and material instances. Reusing the
    // cached scene reparents it when several rotatable previews are mounted.
    const activeTier = useMemo(() => {
        // Clone per mesh, even when tiers share a material in the source GLTF.
        const ownedMaterials = new Set();
        const copyMaterial = (material) => {
            if (!material) return material;
            const copy = material.clone();
            ownedMaterials.add(copy);
            return copy;
        };
        const scene = loadedTier.scene.clone(true);
        scene.traverse((object) => {
            if (object.isMesh) {
                object.material = Array.isArray(object.material)
                    ? object.material.map(copyMaterial) : copyMaterial(object.material);
                object.userData.originalModelMaterials = Array.isArray(object.material)
                    ? object.material.map((material) => material.clone())
                    : object.material.clone();
            }
        });
        setHeartIcingObjects(scene, false);
        return {
            ...loadedTier,
            scene,
            materials: Object.fromEntries(Object.entries(loadedTier.materials).map(([name, material]) => [name, copyMaterial(material)])),
            ownedMaterials,
        };
    }, [loadedTier]);
    const { nodes, materials } = activeTier;
    useEffect(() => () => {
        const ownedMaterials = new Set(activeTier.ownedMaterials);
        activeTier.scene.traverse((object) => {
            if (!object.isMesh) return;
            forEachMaterial(object.material, (material) => ownedMaterials.add(material));
            forEachMaterial(object.userData.originalModelMaterials, (material) => ownedMaterials.add(material));
        });
        sceneMaterialStates.get(activeTier.scene)?.cakeLayers.forEach(({ material }) => {
            forEachMaterial(material, (item) => ownedMaterials.add(item));
        });
        ownedMaterials.forEach((material) => material.dispose());
    }, [activeTier]);
    const {
        cakeColor,
        tierColors,
        defaultCakeColor,
        icingColor,
        flavors,
        flavorTextureMap,
        tierFlavors,
        candle,
        candleMode,
        candleColor,
        candleNumber,
        chocolate,
        chocolateLayouts,
        balls,
        nuts,
        cherry,
        cherryLayouts,
        sprinkles,
        toppingLayout,
        inscriptionText,
        textFont,
        inscriptionColor,
        inscriptionLayout,
        setInscriptionLayout,
        textSize,
        designStyle,
        cakeTheme,
        selectedDecoration,
        selectedDecorations,
        activeDecoration,
        decorationTransforms,
        decorationTransformMode,
        setDecorationTransform,
        setActiveDecoration,
    } = customization;

    const tierKey = `tier${selectedTierIndex + 1}`;
    const selectedTierFlavors = tierFlavors[tierKey];
    const baseFlavor = selectedTierFlavors?.[0] || DEFAULT_FLAVOR;
    const flavorTextureKeys = useMemo(() => [...new Set(
        [baseFlavor, ...(selectedTierFlavors || [])]
            .map((flavorName) => flavorTextureMap[flavorName] || "choco")
    )], [baseFlavor, selectedTierFlavors, flavorTextureMap]);
    const flavorTextureUrls = useMemo(() => ({
        ...Object.fromEntries(flavorTextureKeys.flatMap((key) => Object.entries(TEXTURE_URLS[key]).map(
            ([property, url]) => [`${key}_${property}`, url]
        ))),
        ...(cherry ? { cherry: TIER1_CHERRY_TEXTURE } : {}),
    }), [flavorTextureKeys, cherry]);
    const loadedFlavorTextures = useTexture(flavorTextureUrls);

    const textureSetsByKey = useMemo(() => Object.fromEntries(
        flavorTextureKeys.map((key) => [
            key,
            Object.fromEntries(Object.keys(TEXTURE_URLS[key]).map((property) => [
                property,
                loadedFlavorTextures[`${key}_${property}`],
            ])),
        ])
    ), [flavorTextureKeys, loadedFlavorTextures]);
    const cherryTexture = loadedFlavorTextures.cherry || null;
    useLayoutEffect(() => {
        if (!cherryTexture) return;
        cherryTexture.colorSpace = THREE.SRGBColorSpace;
        cherryTexture.needsUpdate = true;
    }, [cherryTexture]);
    const icingMaterial = useMemo(() => new THREE.MeshPhysicalMaterial({
        color: icingColor?.color || "#3B1F18",
        roughness: 0.3,
        metalness: 0,
        clearcoat: 0.25,
        clearcoatRoughness: 0.4,
        side: THREE.DoubleSide,
    }), [icingColor?.color]);
    const heartIcingMaterial = useMemo(() => {
        const material = icingMaterial.clone();
        material.color.set(icingColor?.color || "#3B1F18");
        return material;
    }, [icingMaterial, icingColor?.color]);
    const cherryMaterial = useMemo(() => new THREE.MeshStandardMaterial({
        color: "#FFFFFF",
        roughness: 0.42,
        metalness: 0,
        map: cherryTexture || null,
    }), [cherryTexture]);
    useEffect(() => () => icingMaterial.dispose(), [icingMaterial]);
    useEffect(() => () => heartIcingMaterial.dispose(), [heartIcingMaterial]);
    useEffect(() => () => cherryMaterial.dispose(), [cherryMaterial]);
    const activeTierScene = activeTier.scene;

    const activeTierBounds = useMemo(() => {
        if (!activeTierScene) return null;

        const clone = activeTierScene.clone(true);

        // Match the exact transform used by the rendered cake
        if (selectedTierIndex === 0) {
            clone.position.set(0, 0, 0);
            clone.scale.setScalar(1);
            clone.rotation.set(0, 0, 0);
        } else {
            clone.position.set(0, -0.95, 0);
            clone.scale.setScalar(0.9);
            clone.rotation.set(0, Math.PI, 0);
        }

        const cakeBounds = new THREE.Box3();
        const selectedShape = form === 1 ? "round" : form === 3 ? "heart" : "rectangle";

        clone.traverse((child) => {
            if (!child.isMesh) return;

            const lname = (child.name || "").toLowerCase();
            const isTopping = [
                "candle",
                "chandel",
                "nut",
                "bar",
                "ball",
                "cherry",
                "sprinkle",
                "plate",
                "topper",
            ].some((part) => lname.includes(part));

            const shape = getCakeShape(child.name);
            const isMatchingIcing =
                lname.includes("icing") &&
                ((lname.includes("round") && selectedShape === "round") ||
                    ((lname.includes("rectangle") || lname.includes("rect")) && selectedShape === "rectangle"));

            child.visible = !isTopping && (
                form === 3 ||
                shape === selectedShape ||
                isMatchingIcing
            );
        });

        clone.updateMatrixWorld(true);

        clone.traverse((child) => {
            if (child.isMesh && child.visible) {
                cakeBounds.expandByObject(child);
            }
        });

        if (cakeBounds.isEmpty()) return new THREE.Box3().setFromObject(clone);

        // Multi-tier models contain wider lower layers. Use only the highest
        // visible surface for topping placement and sizing.
        const topSurfaceBounds = new THREE.Box3();
        const worldVertex = new THREE.Vector3();
        const topY = cakeBounds.max.y;
        clone.traverse((child) => {
            if (!child.isMesh || !child.visible) return;

            const positions = child.geometry?.attributes?.position;
            if (!positions) return;

            for (let index = 0; index < positions.count; index += 1) {
                worldVertex.fromBufferAttribute(positions, index).applyMatrix4(child.matrixWorld);
                if (worldVertex.y >= topY - 0.08) topSurfaceBounds.expandByPoint(worldVertex);
            }
        });

        if (!topSurfaceBounds.isEmpty()) {
            topSurfaceBounds.min.y = cakeBounds.min.y;
            topSurfaceBounds.max.y = cakeBounds.max.y;
            return topSurfaceBounds;
        }

        return cakeBounds;
    }, [
        activeTierScene,
        selectedTierIndex,
        form,
    ]);

    const textureByFlavor = useMemo(() => {
        const map = {};
        (flavors || []).forEach((flavorName) => {
            const key = flavorTextureMap[flavorName] || "choco";
            map[flavorName] = textureSetsByKey[key];
        });
        return map;
    }, [flavors, flavorTextureMap, textureSetsByKey]);

    const matProps = useMemo(() => ({
        cakeColor,
        tierColors,
        defaultCakeColor,
        form,
        selectedLayerFlavors: selectedTierFlavors,
        textureByFlavor,
        icingColor,
        cherryTexture,
        cherryVisible: cherry,
        sprinklesVisible: sprinkles,
        designStyle,
        cakeTheme,
        selectedDecoration,
        selectedDecorations,
        decorationTransforms,
        icingMaterial,
        heartIcingMaterial,
        cherryMaterial,
    }), [
        cakeColor,
        tierColors,
        defaultCakeColor,
        form,
        selectedTierFlavors,
        textureByFlavor,
        icingColor,
        cherryTexture,
        cherry,
        sprinkles,
        designStyle,
        cakeTheme,
        selectedDecoration,
        selectedDecorations,
        decorationTransforms,
        icingMaterial,
        heartIcingMaterial,
        cherryMaterial,
    ]);

    useLayoutEffect(() => {
        applyMaterialsToScene(activeTier.scene, {
            ...matProps,
            tierIndex: selectedTierIndex,
        });
        onReady?.(true);
    }, [activeTier, matProps, selectedTierIndex, onReady]);

    const activeDecorationObject = useMemo(() => {
        if (!activeDecoration || !activeTier?.scene) return null;
        let match = null;
        activeTier.scene.traverse((object) => {
            if (match || !object.isMesh) return;
            const decoration = getDecorationInfo(object);
            if (decoration?.decorationKey !== activeDecoration) return;
            if (form === 1 && decoration.name.includes("_rect")) return;
            if (form === 2 && decoration.name.includes("_round")) return;
            if (form === 3 && (decoration.name.includes("_rect") || decoration.name.includes("_round"))) return;
            match = decoration.root;
        });
        return match;
    }, [activeTier, activeDecoration, form]);

    const toppingDrag = useToppingDragPlacement({ scene: activeTier.scene, cakeGroupRef, controlsRef, state: customization, readOnly: readOnlyToppings });
    const tierCount = selectedTierIndex + 1;
    const previousSingleCandleTier = useRef(null);
    useEffect(() => {
        if (!candle || (toppingLayout.candle?.mode || candleMode || "gold") !== "gold" || readOnlyToppings) {
            previousSingleCandleTier.current = null;
            return;
        }
        if (toppingDrag.isDragging.current) return;
        const entry = toppingDrag.entries?.get("candle");
        if (!entry?.position) return;
        const bounds = toppingDrag.placementBounds(entry);
        const { surface, surfaceBox: footprint } = bounds;
        const previous = previousSingleCandleTier.current;
        previousSingleCandleTier.current = {
            tierCount,
            position: entry.position.clone(),
            isOnTop: Math.abs(entry.position.y + footprint.min.y + entry.insertionDepth - surface.topY) <= 0.08,
        };
        if (!previous || previous.tierCount === tierCount || !previous.isOnTop) return;

        const target = previous.position.clone();
        target.x = THREE.MathUtils.clamp(target.x, surface.minX + TOPPING_PLACEMENT_GAP - footprint.min.x, surface.maxX - TOPPING_PLACEMENT_GAP - footprint.max.x);
        target.z = THREE.MathUtils.clamp(target.z, surface.minZ + TOPPING_PLACEMENT_GAP - footprint.min.z, surface.maxZ - TOPPING_PLACEMENT_GAP - footprint.max.z);
        target.y = surface.topY - footprint.min.y - entry.insertionDepth + TOPPING_SURFACE_OFFSET;
        const position = findToppingPosition({
            box: entry.box, position: target, ...bounds,
            obstacles: toppingDrag.obstacles("candle"),
        });
        if (!position) return;
        position.y = toppingDrag.height(entry, position);
        toppingDrag.commit(toppingDrag.apply(entry, position, false));
        previousSingleCandleTier.current.position.copy(position);
        previousSingleCandleTier.current.isOnTop = true;
    }, [tierCount, activeTierBounds, candle, candleMode, toppingLayout.candle, readOnlyToppings, toppingDrag]);
    const inscriptionDragging = useMemo(() => ({ current: false }), []);

    useFrame((_, delta) => {
        if (autoSpin && cakeGroupRef.current && !toppingDrag.isDragging.current && !inscriptionDragging.current) {
            cakeGroupRef.current.rotation.y -= delta * 0.4;
        }
    });

    const selectedToppings = useMemo(
        () => ({ candle, chocolate, balls, nuts, cherry, sprinkles }),
        [candle, chocolate, balls, nuts, cherry, sprinkles]
    );
    const chocolateFallbackMaterial = useMemo(() => new THREE.MeshStandardMaterial({
        color: "#5A2415",
        roughness: 0.55,
        metalness: 0,
    }), []);
    useEffect(() => () => chocolateFallbackMaterial.dispose(), [chocolateFallbackMaterial]);
    const chocolateNode = useMemo(() => nodes.bar?.geometry
        ? nodes.bar
        : Object.values(nodes).find((node) => {
            const nodeName = (node?.name || "").toLowerCase();
            return node?.geometry && (nodeName.includes("bar") || nodeName.includes("choco"));
        }), [nodes]);
    const chocolateGeometry = chocolateNode?.geometry;
    const ballsFootprint = useMemo(() => getToppingFootprint(
        nodes.balls?.geometry,
        TOPPING_3D_CONFIG.balls.scale * TOPPING_SIZES[toppingLayout.balls.size] * (BALLS_TIER_SCALE[selectedTierIndex] ?? 1)
    ), [nodes.balls?.geometry, toppingLayout.balls.size, selectedTierIndex]);
    const cherryFootprint = useMemo(() => getToppingFootprint(
        nodes.cherry?.geometry,
        TOPPING_3D_CONFIG.cherry.scale
    ), [nodes.cherry?.geometry]);
    const nutTransform = useMemo(() => getCenteredNutTransform(
        activeTierBounds,
        selectedTierIndex,
        form,
        nodes.nuts?.geometry ? [nodes.nuts.geometry] : [nodes.Mesh021?.geometry, nodes.Mesh021_1?.geometry]
    ), [activeTierBounds, selectedTierIndex, form, nodes]);

    const renderCandleNumber = () => {
        const selectedCandleMode = toppingLayout.candle?.mode || candleMode || "gold";
        const selectedCandleColor = toppingLayout.candle?.color || candleColor || "gold";
        const digitScaleMultiplier = TOPPING_SIZES[toppingLayout.candle.size] || 1;
        const singleCandleScale = TOPPING_3D_CONFIG.candle.scale * digitScaleMultiplier;
        const digits = String(Math.max(1, Math.min(100, Number(candleNumber) || 1))).split("");
        const candleNodes = selectedCandleMode === "gold"
            ? [nodes.chandel || nodes.Candle_White_Default].filter(Boolean)
            : digits.map((digit) => nodes[`candle_${digit}`]).filter(Boolean);
        const candleWidth = candleNodes.reduce((width, node) => width + getNodeWidth(node), 0) +
            (selectedCandleMode === "number" ? (digits.length - 1) * CANDLE_DIGIT_SPACING : 0);
        const topSize = new THREE.Vector3();
        activeTierBounds?.getSize(topSize);
        const topWidth = Math.min(topSize.x, topSize.z);
        const requestedCandleWidth = candleWidth * digitScaleMultiplier;
        const ledgeIndex = Math.min(toppingLayout.candle.relativePlacement?.ledgeIndex ?? 0, selectedTierIndex);
        const resizeOnLowerLedge = selectedCandleMode === "number" && ledgeIndex <= selectedTierIndex &&
            (selectedTierIndex === 1 && ledgeIndex === 1 || selectedTierIndex >= 2 && ledgeIndex >= 2);
        const candleSizeMultiplier = !resizeOnLowerLedge && requestedCandleWidth > 0 && topWidth > 0
            ? Math.min(1, (topWidth * 0.72) / requestedCandleWidth)
            : 1;
        const effectiveCandleScale = digitScaleMultiplier * candleSizeMultiplier;
        const candleExtents = candleNodes.map((node) => getNodeHorizontalHalfExtents(
            node,
            selectedCandleMode === "gold"
                ? Array(3).fill(Math.abs(singleCandleScale))
                : getNodeScaleArray(node, effectiveCandleScale),
            selectedCandleMode === "gold" ? TOPPING_3D_CONFIG.candle.rotation : [0, 0, 0]
        ));
        const candleFootprint = selectedCandleMode === "number"
            ? Math.max(
                candleWidth * effectiveCandleScale / 2,
                ...candleExtents.map((extent) => extent.z),
                0.025
            )
            : Math.max(...candleExtents.map((extent) => Math.max(extent.x, extent.z)), 0.025);

        // Pass form and activeTierBounds so it clamps safely inside the cake edges!
        const candlePosition = getToppingPosition(
            toppingLayout.candle,
            TOPPING_3D_CONFIG.candle,
            selectedTierIndex,
            selectedCandleMode,
            form,
            activeTierBounds,
            candleFootprint
        );
        const candleNumberPosition = [
            candlePosition[0],
            // Use the selected tier index to grab the specific height from your new array
            candlePosition[1] + (CANDLE_NUMBER_Y_OFFSET[selectedTierIndex] ?? -0.12),
            candlePosition[2],
        ];
        const candleMaterial = selectedCandleColor === "white"
            ? (materials.Candle_White_Default || materials.chandel || materials.Default)
            : (materials.chandel || materials.Candle_White_Default || materials.Default);

        if (selectedCandleMode === "gold") {
            const goldCandleMesh = nodes.chandel?.geometry || nodes.Candle_White_Default?.geometry;
            if (!goldCandleMesh) return null;

            return (
                <DraggableCakeTopping id="candle" controller={toppingDrag} anchor={candlePosition} layout={toppingLayout.candle} insertionDepth="existing">
                <mesh
                    geometry={goldCandleMesh}
                    material={materials.chandel || materials.Candle_White_Default || materials.Default}
                    position={candlePosition}
                    rotation={TOPPING_3D_CONFIG.candle.rotation}
                    scale={singleCandleScale}
                    castShadow
                    receiveShadow
                />
                </DraggableCakeTopping>
            );
        }

        const spacing = CANDLE_DIGIT_SPACING * effectiveCandleScale;
        const digitMaterial = candleMaterial;
        const hasDigitMeshes = digits.every((digit) => nodes[`candle_${digit}`]?.geometry);

        if (!hasDigitMeshes) {
            const fallbackCandle = nodes.chandel?.geometry || nodes.Candle_White_Default?.geometry;
            if (!fallbackCandle) return null;

            return (
                <DraggableCakeTopping id="candle" controller={toppingDrag} anchor={candleNumberPosition} layout={toppingLayout.candle} insertionDepth="existing">
                <mesh
                    geometry={fallbackCandle}
                    material={candleMaterial}
                    position={candleNumberPosition}
                    rotation={TOPPING_3D_CONFIG.candle.rotation}
                    scale={TOPPING_3D_CONFIG.candle.scale * effectiveCandleScale}
                    castShadow
                    receiveShadow
                />
                </DraggableCakeTopping>
            );
        }

        const digitWidths = digits.map((digit) => {
            const node = nodes[`candle_${digit}`];
            if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
            return (node.geometry.boundingBox.max.x - node.geometry.boundingBox.min.x) * Math.abs(getNodeScaleArray(node, effectiveCandleScale)[0]);
        });
        const digitCenters = [0];
        for (let index = 1; index < digits.length; index += 1) {
            digitCenters.push(digitCenters[index - 1] + Math.max(spacing, (digitWidths[index - 1] + digitWidths[index]) / 2 + 0.015));
        }
        const digitGroupCenter = (digitCenters[0] - digitWidths[0] / 2 + digitCenters.at(-1) + digitWidths.at(-1) / 2) / 2;

        const cakeTopY =
    activeTierBounds?.max.y ??
    TIER_TOP_Y[selectedTierIndex] ??
    TIER_TOP_Y[0];

const candleEmbedDepth = 0.10 * effectiveCandleScale;

return (
    <DraggableCakeTopping id="candle" controller={toppingDrag} anchor={candlePosition} layout={toppingLayout.candle} insertionDepth={candleEmbedDepth}>
    <group
        position={[
            candlePosition[0],
            cakeTopY - candleEmbedDepth,
            candlePosition[2],
        ]}
    >
        {digits.map((digit, idx) => {
            const node = nodes[`candle_${digit}`];

            const digitScale = getNodeScaleArray(
                node,
                effectiveCandleScale
            );

            node.geometry.computeBoundingBox();

            const bounds = node.geometry.boundingBox;

            const scaledBottomY = bounds
                ? Math.min(
                    bounds.min.y * digitScale[1],
                    bounds.max.y * digitScale[1]
                )
                : 0;

            const xOffset =
                digitCenters[idx] - digitGroupCenter - (bounds.min.x + bounds.max.x) * digitScale[0] / 2;

            return (
                <mesh
                    key={`${digit}-${idx}`}
                    geometry={node.geometry}
                    material={digitMaterial}
                    position={[xOffset, -scaledBottomY, 0]}
                    rotation={[0, 0, 0]}
                    scale={digitScale}
                    castShadow
                    receiveShadow
                />
            );
        })}
    </group>
    </DraggableCakeTopping>
);
    };

    const renderCustomToppings = () => (
        <>
            {selectedToppings.candle && renderCandleNumber()}

            {selectedToppings.nuts && nodes.nuts?.geometry && (
                <mesh
                    geometry={nodes.nuts.geometry}
                    material={materials.Default}
                    position={[0, nutTransform.position[1], 0]}
                    rotation={TOPPING_3D_CONFIG.nuts.rotation}
                    scale={nutTransform.scale}
                />
            )}

            {selectedToppings.nuts && !nodes.nuts?.geometry && nodes.Mesh021?.geometry && nodes.Mesh021_1?.geometry && (
                <group
                    position={[0, nutTransform.position[1], 0]}
                    rotation={TOPPING_3D_CONFIG.nuts.rotation}
                    scale={nutTransform.scale}
                >
                    <mesh geometry={nodes.Mesh021.geometry} material={materials.Default} />
                    <mesh geometry={nodes.Mesh021_1.geometry} material={materials.Default} />
                </group>
            )}

            {selectedToppings.chocolate && chocolateGeometry && chocolateLayouts.map((layout, index) => {
                const scale = TOPPING_3D_CONFIG.chocolate.scale * 0.5 * (TOPPING_SIZES[layout.size] || 1);
                const footprint = getToppingFootprint(chocolateGeometry, scale);
                const position = getToppingPosition(layout, TOPPING_3D_CONFIG.chocolate, selectedTierIndex, undefined, form, activeTierBounds, footprint);
                return (
                    <DraggableCakeTopping key={`chocolate-${index}`} id={`chocolate-${index}`} controller={toppingDrag} anchor={position} layout={layout}>
                        <mesh
                            geometry={chocolateGeometry}
                            material={materials.choco || chocolateNode.material || chocolateFallbackMaterial}
                            position={position}
                            quaternion={getChocolateQuaternion(layout.rotation, TOPPING_3D_CONFIG.chocolate.rotation)}
                            scale={scale}
                            visible={true}
                            castShadow
                            receiveShadow
                        />
                    </DraggableCakeTopping>
                );
            })}

            {selectedToppings.balls && nodes.balls?.geometry && (
                <DraggableCakeTopping id="balls" controller={toppingDrag} anchor={getToppingPosition(toppingLayout.balls, TOPPING_3D_CONFIG.balls, selectedTierIndex, undefined, form, activeTierBounds, ballsFootprint)} layout={toppingLayout.balls}>
                <mesh
                    geometry={nodes.balls.geometry}
                    material={materials.balls}
                    position={getToppingPosition(
                        toppingLayout.balls,
                        TOPPING_3D_CONFIG.balls,
                        selectedTierIndex,
                        undefined,
                        form,
                        activeTierBounds,
                        ballsFootprint
                    )}
                    rotation={TOPPING_3D_CONFIG.balls.rotation}
                    scale={TOPPING_3D_CONFIG.balls.scale * TOPPING_SIZES[toppingLayout.balls.size] * (BALLS_TIER_SCALE[selectedTierIndex] ?? 1)}
                />
                </DraggableCakeTopping>
            )}
            {selectedToppings.cherry && nodes.cherry?.geometry && (
                cherryLayouts.map((layout, index) => (
                    <DraggableCakeTopping key={`cherry-${index}`} id={`cherry-${index}`} controller={toppingDrag} anchor={getToppingPosition(layout, TOPPING_3D_CONFIG.cherry, selectedTierIndex, undefined, form, activeTierBounds, cherryFootprint)} layout={layout}>
                    <mesh
                        key={`cherry-${index}`}
                        geometry={nodes.cherry.geometry}
                        material={materials.cherry || materials.Default}
                        position={getToppingPosition(
                            layout,
                            TOPPING_3D_CONFIG.cherry,
                            selectedTierIndex,
                            undefined,
                            form,
                            activeTierBounds,
                            cherryFootprint
                        )}
                        rotation={TOPPING_3D_CONFIG.cherry.rotation}
                        scale={TOPPING_3D_CONFIG.cherry.scale}
                        castShadow
                    />
                    </DraggableCakeTopping>
                ))
            )}

        </>
    );

    return (
        <group ref={cakeGroupRef} dispose={null} position={CAKE_GROUP_POSITION}>
            <primitive
                object={activeTier.scene}
                position={selectedTierIndex === 0 ? [0, 0, 0] : [0, -0.95, 0]}
                scale={selectedTierIndex === 0 ? 1 : 0.9}
                rotation={selectedTierIndex === 0 ? [0, 0, 0] : [0, Math.PI, 0]}
            />

            {activeDecorationObject && !readOnlyToppings && (
                <TransformControls
                    object={activeDecorationObject}
                    mode={decorationTransformMode === "rotate" ? "rotate" : "translate"}
                    onDraggingChanged={(event) => {
                        if (controlsRef?.current) controlsRef.current.enabled = !event.value;
                    }}
                    onMouseDown={() => {
                        if (controlsRef?.current) controlsRef.current.enabled = false;
                    }}
                    onMouseUp={() => {
                        if (controlsRef?.current) controlsRef.current.enabled = true;
                    }}
                    onObjectChange={() => {
                        if (!activeDecorationObject || !activeDecoration) return;
                        setDecorationTransform(activeDecoration, {
                            position: [
                                activeDecorationObject.position.x,
                                activeDecorationObject.position.y,
                                activeDecorationObject.position.z,
                            ],
                            rotation: [
                                activeDecorationObject.rotation.x,
                                activeDecorationObject.rotation.y,
                                activeDecorationObject.rotation.z,
                            ],
                        });
                    }}
                />
            )}

            {renderCustomToppings()}
            <CakeInscription
                selectedTierIndex={selectedTierIndex}
                text={inscriptionText}
                font={textFont}
                color={inscriptionColor}
                topY={activeTierBounds?.max.y}
                messageLayout={inscriptionLayout}
                textSize={textSize}
                onLayoutChange={setInscriptionLayout}
                surfaceBounds={activeTierBounds}
                surfaceScene={activeTier.scene}
                controlsRef={controlsRef}
                draggingRef={inscriptionDragging}
                toppingDrag={toppingDrag}
                round={form === 1}
                readOnly={readOnlyToppings}
            />
        </group>
    );
}



export function Tier1Cake(props) { return <CakeTierScene {...props} selectedTierIndex={0} />; }
export function Tier2Cake(props) { return <CakeTierScene {...props} selectedTierIndex={1} />; }
export function Tier3Cake(props) { return <CakeTierScene {...props} selectedTierIndex={2} />; }
export function Tier4Cake(props) { return <CakeTierScene {...props} selectedTierIndex={3} />; }

Object.values(TIER_MODEL_URLS).forEach((url) => useGLTF.preload(url, DRACO_DECODER_PATH));
