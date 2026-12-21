// src/components/CakeInscription.jsx
import { createElement, useMemo, useCallback, useRef, useEffect, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HandGrab } from "lucide-react";
import { DragControls } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { Text as ThreeText } from "three-text/mesh/react";
import { TEXT_FONT_OPTIONS } from "../contexts/Customization";
import SideCakeInscription from "./SideCakeInscription";
import { topMessage } from "../utils/cakeMessageCollision";
import { normalizeCakeMessage, normalizeCakeMessageLayout, wrapCakeMessage } from "../utils/cakeMessage";
import { clampCakeMessagePosition, curveCakeMessageGeometry, fitCakeMessageGeometry, getCakeMessageDragPosition, getCakeMessageSurface } from "../utils/cakeMessagePlacement";

ThreeText.setHarfBuzzPath("/hb/hb.wasm");

const MESSAGE_DRAG_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(renderToStaticMarkup(
    createElement(HandGrab, { color: "#DDD8C6", size: 40, strokeWidth: 2.25 })
))}") 20 20, auto`;

const TEXT_LAYOUT_BY_TIER = [
    { y: 2.35, radius: 1, size: 0.22, z: 0.22 },
    { y: 1.80, radius: 0.72, size: 0.18, z: 0.18 },
    { y: 2.30, radius: 0.52, size: 0.16, z: 0.12 },
    { y: 2.75, radius: 0.40, size: 0.13, z: 0.10 },
];

const FONT_PATHS = Object.fromEntries(
    TEXT_FONT_OPTIONS.map((fontOption) => [fontOption.value, fontOption.path])
);

export function CakeInscription({ selectedTierIndex, text = "", font = "classic", color = "#EF4444", topY, messageLayout, textSize, onLayoutChange, surfaceBounds, surfaceScene, controlsRef, draggingRef, toppingDrag, round = true, readOnly = false }) {
    const safeText = normalizeCakeMessage(text);
    const layout = TEXT_LAYOUT_BY_TIER[selectedTierIndex] ?? TEXT_LAYOUT_BY_TIER[0];
    const settings = normalizeCakeMessageLayout({ ...messageLayout, textSize: textSize ?? messageLayout?.textSize });
    const diameter = surfaceBounds ? Math.min(surfaceBounds.max.x - surfaceBounds.min.x, surfaceBounds.max.z - surfaceBounds.min.z) : layout.radius * 2;
    const relativeScale = settings.textSize / 100 * (diameter / (2 * TEXT_LAYOUT_BY_TIER[0].radius));
    const fontSize = TEXT_LAYOUT_BY_TIER[0].size * relativeScale;
    const maxWidth = diameter * settings.width / 100;
    const fontPath = FONT_PATHS[font] ?? TEXT_FONT_OPTIONS[0].path;
    const wrapKey = `${fontPath}:${fontSize}:${maxWidth}:${safeText}`;
    const [wrapped, setWrapped] = useState(null);
    const renderedText = wrapped?.key === wrapKey ? wrapped.text : safeText;
    const renderWidth = wrapped?.key === wrapKey ? wrapped.width : undefined;
    const geometryLayoutKey = `${wrapKey}:${renderWidth}:${renderedText}`;
    const rootRef = useRef(null);
    const dragRef = useRef(null);
    const geometryRef = useRef(null);
    const geometryLayoutRef = useRef(null);
    const pendingReclampRef = useRef(null);
    const placementRef = useRef(null);
    const interactionRef = useRef(null);
    const dragStart = useRef({ local: new THREE.Vector3(), world: new THREE.Vector3() });
    const matrix = useMemo(() => new THREE.Matrix4(), []);
    const invalidate = useThree((state) => state.invalidate);
    const canvas = useThree((state) => state.gl.domElement);

    const material = useMemo(
        () =>
            new THREE.MeshStandardMaterial({
                color,
                emissive: color,
                emissiveIntensity: 0.08,
                roughness: 0.42,
                metalness: 0.02,
                side: THREE.DoubleSide,
            }),
        [color]
    );
    useEffect(() => () => material.dispose(), [material]);

    const fitGeometry = useCallback((geometry, saveLayout) => {
        if (!geometry.attributes.position?.count) return;
        const bounds = surfaceBounds || new THREE.Box3(
            new THREE.Vector3(-layout.radius, 0, -layout.radius),
            new THREE.Vector3(layout.radius, topY ?? layout.y, layout.radius)
        );
        const surface = getCakeMessageSurface(surfaceScene, rootRef.current, bounds, round, toppingDrag?.surface);
        const boundaryKey = `${selectedTierIndex}:${round}:${surface.minX}:${surface.maxX}:${surface.minZ}:${surface.maxZ}:${surface.topY}`;
        if (!readOnly && placementRef.current && placementRef.current.boundaryKey !== boundaryKey) {
            pendingReclampRef.current = new THREE.Vector3().setFromMatrixPosition(matrix);
        }
        curveCakeMessageGeometry(geometry, settings.curve);
        let box = fitCakeMessageGeometry(geometry, maxWidth, surface);
        const requested = interactionRef.current ? new THREE.Vector3().setFromMatrixPosition(matrix) : pendingReclampRef.current ?? new THREE.Vector3(
            THREE.MathUtils.lerp(surface.minX, surface.maxX, settings.x / 100),
            0,
            THREE.MathUtils.lerp(surface.minZ, surface.maxZ, settings.y / 100)
        );
        let clamped = clampCakeMessagePosition(requested, box, surface);
        const ready = geometryLayoutRef.current === geometryLayoutKey && renderWidth !== undefined;
        const validate = !interactionRef.current && (toppingDrag?.enabled || surface.heart && toppingDrag?.placeMessage);
        let position = validate ? toppingDrag.placeMessage(box, clamped, surface) : clamped;
        // Only shorten the lettering if the piped rim and occupied lobes leave
        // no full-size slot. Keep the user's size setting for the next rebuild.
        if (!position && surface.heart) {
            let low = 0.7, high = 1;
            for (let i = 0; i < 10; i++) {
                const scale = (low + high) / 2;
                const trial = box.clone();
                trial.min.multiplyScalar(scale);
                trial.max.multiplyScalar(scale);
                const at = clampCakeMessagePosition(requested, trial, surface);
                if (toppingDrag.placeMessage(trial, at, surface)) low = scale;
                else high = scale;
            }
            geometry.scale(low, low, 1);
            box = fitCakeMessageGeometry(geometry, maxWidth, surface);
            clamped = clampCakeMessagePosition(requested, box, surface);
            position = toppingDrag.placeMessage(box, clamped, surface);
        }
        if (!position) {
            rootRef.current.visible = false;
            if (ready) toppingDrag.rejectMessage();
            return;
        }
        rootRef.current.visible = true;
        if (ready && (!position.equals(clamped) || surface.heart && (position.x !== requested.x || position.z !== requested.z))) {
            pendingReclampRef.current = position.clone();
        }
        const x = 100 * (position.x - surface.minX) / (surface.maxX - surface.minX);
        const y = 100 * (position.z - surface.minZ) / (surface.maxZ - surface.minZ);
        if (ready && !interactionRef.current) toppingDrag?.setMessageFootprint(box, position, { x, y });
        placementRef.current = { box, surface, boundaryKey };
        matrix.makeTranslation(position.x, position.y, position.z);
        if (dragRef.current) dragRef.current.matrix.copy(matrix);
        // Keep the current X/Z position across a boundary change. Commit its
        // clamped coordinates only after the new size and wrapping have loaded.
        if (!interactionRef.current && pendingReclampRef.current && ready) {
            pendingReclampRef.current = null;
            if (!readOnly && (Math.abs(x - settings.x) > 1e-5 || Math.abs(y - settings.y) > 1e-5)) saveLayout?.({ x, y });
        }
        invalidate();
    }, [surfaceBounds, surfaceScene, round, selectedTierIndex, layout.radius, layout.y, topY, settings.curve, settings.x, settings.y, maxWidth, matrix, invalidate, geometryLayoutKey, renderWidth, readOnly, toppingDrag]);

    const onLoad = useCallback((geometry, textInfo) => {
        if (textInfo) {
            const scale = fontSize / textInfo.getLoadedFont().upem;
            const measure = (value) => textInfo.measureTextWidth(value, 0.01) * scale;
            const wrappedText = wrapCakeMessage(safeText, maxWidth, measure);
            // Give the renderer enough width for every explicit line so its
            // automatic wrapping cannot split our whole words into letters.
            const wrappedWidth = Math.max(maxWidth, ...wrappedText.split("\n").map(measure)) * (1 + 1e-6);
            if (wrappedText !== renderedText || wrappedWidth !== renderWidth) setWrapped({ key: wrapKey, text: wrappedText, width: wrappedWidth });
        }
        geometryRef.current = geometry;
        geometryLayoutRef.current = geometryLayoutKey;
        fitGeometry(geometry, onLayoutChange);
    }, [fitGeometry, fontSize, maxWidth, renderedText, renderWidth, safeText, wrapKey, geometryLayoutKey, onLayoutChange]);
    useEffect(() => {
        // Parent layout effects update the visible cake shape first, so the
        // surface outline measured here belongs to the newly selected shape.
        if (safeText && geometryRef.current && geometryLayoutRef.current === geometryLayoutKey) fitGeometry(geometryRef.current, onLayoutChange);
    }, [fitGeometry, onLayoutChange, safeText, geometryLayoutKey]);

    const beginInteraction = () => {
        if (readOnly || interactionRef.current) return;
        interactionRef.current = { controls: controlsRef?.current, enabled: controlsRef?.current?.enabled, canvas, cursor: canvas.style.cursor, position: new THREE.Vector3().setFromMatrixPosition(matrix) };
        interactionRef.current.lastValid = interactionRef.current.position;
        if (toppingDrag?.acceptMessage) interactionRef.current.obstacles = toppingDrag.obstacles();
        canvas.style.cursor = MESSAGE_DRAG_CURSOR;
        if (controlsRef?.current) controlsRef.current.enabled = false;
        if (draggingRef) draggingRef.current = true;
    };
    const restoreInteraction = useCallback(() => {
        const interaction = interactionRef.current;
        interactionRef.current = null;
        if (interaction?.controls) interaction.controls.enabled = interaction.enabled;
        if (interaction) interaction.canvas.style.cursor = interaction.cursor;
        if (draggingRef) draggingRef.current = false;
        return interaction;
    }, [draggingRef]);
    const endInteraction = (resolveCollision = true) => {
        const interaction = restoreInteraction();
        if (!interaction) return;
        const placement = placementRef.current;
        if (placement) {
            const { box, surface } = placement;
            const dropped = resolveCollision ? new THREE.Vector3().setFromMatrixPosition(matrix) : interaction.position;
            const position = resolveCollision && toppingDrag?.enabled ? toppingDrag.placeMessage(box, dropped, surface, {
                isPositionAllowed: (candidate) => clampCakeMessagePosition(candidate, box, surface).distanceToSquared(candidate) < 1e-12,
                fallback: interaction.lastValid,
            }) : dropped;
            pendingReclampRef.current = null;
            matrix.setPosition(position);
            if (dragRef.current) dragRef.current.matrix.copy(matrix);
            const saved = { x: 100 * (position.x - surface.minX) / (surface.maxX - surface.minX), y: 100 * (position.z - surface.minZ) / (surface.maxZ - surface.minZ) };
            toppingDrag?.setMessageFootprint(box, position, saved);
            invalidate();
            onLayoutChange?.(saved);
        }
    };
    useEffect(() => () => { restoreInteraction(); }, [restoreInteraction]);
    useEffect(() => { if (!safeText) restoreInteraction(); }, [safeText, restoreInteraction]);
    useEffect(() => () => { toppingDrag?.setMessageFootprint(null); }, [toppingDrag]);
    useEffect(() => { if (!safeText) toppingDrag?.setMessageFootprint(null); }, [safeText, toppingDrag]);
    useEffect(() => {
        if (typeof window === "undefined") return;
        const cancel = () => endInteraction(false);
        window.addEventListener("blur", cancel);
        return () => window.removeEventListener("blur", cancel);
    });

    if (!safeText) return null;

    const message = (
        <ThreeText
            font={fontPath}
            size={fontSize}
            depth={0.018 * relativeScale}
            lineHeight={0.82}
            letterSpacing={0.01}
            removeOverlaps
            perGlyphAttributes
            layout={{
                width: renderWidth,
                align: "center",
                respectExistingBreaks: true,
                hyphenate: false,
            }}
            material={material}
            rotation={[-Math.PI / 2, 0, 0]}
            onLoad={onLoad}
            onError={(error) => console.error("Cake inscription failed:", error)}
        >
            {renderedText}
        </ThreeText>
    );
    return (
        <group ref={rootRef} onPointerDown={readOnly ? undefined : (event) => {
            if (event.button !== 0 || event.isPrimary === false) return;
            event.stopPropagation();
            beginInteraction();
        }} onPointerUp={readOnly ? undefined : () => endInteraction()} onPointerCancel={readOnly ? undefined : () => endInteraction(false)}>
            {readOnly ? <group ref={dragRef} matrix={matrix} matrixAutoUpdate={false}>{message}</group> : (
                <DragControls ref={dragRef} matrix={matrix} autoTransform={false} axisLock="y"
                    onDragStart={() => {
                        beginInteraction();
                        dragStart.current.local.setFromMatrixPosition(matrix);
                        rootRef.current.updateWorldMatrix(true, false);
                        dragStart.current.world.copy(dragStart.current.local).applyMatrix4(rootRef.current.matrixWorld);
                    }}
                    onDrag={(proposed) => {
                        const placement = placementRef.current;
                        if (!placement) return;
                        const local = getCakeMessageDragPosition(proposed, dragStart.current.local, dragStart.current.world, rootRef.current);
                        const position = clampCakeMessagePosition(local, placement.box, placement.surface);
                        matrix.setPosition(position);
                        dragRef.current.matrix.copy(matrix);
                        const drag = interactionRef.current;
                        if (drag?.obstacles && !drag.obstacles.some(topMessage(placement.box, position))) drag.lastValid = position;
                        invalidate();
                    }}
                    onDragEnd={() => endInteraction()}
                >{message}</DragControls>
            )}
        </group>
    );
}

function Inscription(props) {
    return props.messageLayout?.surface === "side"
        ? <SideCakeInscription {...props} /> : <CakeInscription {...props} />;
}
export default Inscription;
