import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { Text as ThreeText } from "three-text/mesh/react";
import * as THREE from "three";
import { TEXT_FONT_OPTIONS } from "../contexts/Customization";
import { normalizeCakeMessage, normalizeCakeMessageLayout, wrapCakeMessage } from "../utils/cakeMessage";
import { fitCakeSideGeometry, getCakeMessageWalls, placeCakeSideMessage, projectCakeSideDrag } from "../utils/cakeMessageSide";

export default function SideCakeInscription({ text, font, color, messageLayout, textSize,
    onLayoutChange, surfaceBounds, controlsRef, draggingRef, toppingDrag, readOnly }) {
    const { camera, gl, invalidate } = useThree();
    const root = useRef();
    const placement = useRef();
    const geometry = useRef();
    const interaction = useRef();
    const [walls, setWalls] = useState([]);
    const [wrapped, setWrapped] = useState(null);
    const settings = normalizeCakeMessageLayout({ ...messageLayout, textSize });
    const tier = Math.min(settings.tier, walls.length - 1);
    const wall = walls[tier];
    const safeText = normalizeCakeMessage(text);
    const fontPath = TEXT_FONT_OPTIONS.find(option => option.value === font)?.path || TEXT_FONT_OPTIONS[0].path;
    const width = wall ? Math.min(wall.maxX - wall.minX, wall.maxZ - wall.minZ) : 1;
    const fontSize = 0.11 * settings.textSize / 100 * width;
    const maxWidth = width * settings.width / 100;
    const key = `${safeText}:${fontPath}:${fontSize}:${maxWidth}`;
    const material = useMemo(() => new THREE.MeshStandardMaterial({
        color, roughness: 0.65, metalness: 0, side: THREE.DoubleSide, depthTest: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }), [color]);
    useEffect(() => () => material.dispose(), [material]);
    useEffect(() => {
        const measured = getCakeMessageWalls(toppingDrag.surface, root.current.parent);
        setWalls(measured);
        toppingDrag?.setMessageFootprint(null);
    }, [surfaceBounds, toppingDrag]);

    const apply = useCallback(next => {
        if (!root.current || !wall || !placement.current?.box) return;
        const { box, fitHeight } = placement.current;
        const seated = placeCakeSideMessage(wall, box, next);
        // Only refit oversized text when the local gap changes. Keep the original arc for clearance.
        const height = Math.min(box.max.y - box.min.y, seated.maxHeight);
        if (height < box.max.y - box.min.y) seated.position.y = wall.minY + height / 2;
        if (height !== fitHeight || wall.depthAt) {
            fitCakeSideGeometry(geometry.current, wall, next.face, maxWidth, height, seated);
            placement.current.fitHeight = height;
        }
        root.current.position.copy(seated.position);
        root.current.rotation.set(0, seated.angle, 0);
        root.current.updateMatrixWorld(true);
        placement.current = { ...placement.current, ...seated, settings: next };
        invalidate();
    }, [wall, maxWidth, invalidate]);
    const fit = useCallback(value => {
        if (!wall || !value.attributes.position?.count) return;
        const box = fitCakeSideGeometry(value, wall, settings.face, maxWidth);
        geometry.current = value;
        placement.current = { box, fitHeight: box.max.y - box.min.y };
        apply(settings);
    }, [wall, settings.face, settings.angle, settings.sideX, settings.sideY, maxWidth, apply]);
    useEffect(() => { if (geometry.current) fit(geometry.current); }, [fit]);
    const live = useRef();
    live.current = { wall, apply, onLayoutChange, tier };

    const finish = useCallback(cancel => {
        const drag = interaction.current;
        if (!drag) return;
        interaction.current = null;
        if (drag.controls) drag.controls.enabled = drag.enabled;
        gl.domElement.style.cursor = drag.cursor;
        if (draggingRef) draggingRef.current = false;
        if (drag.target?.hasPointerCapture?.(drag.id)) drag.target.releasePointerCapture(drag.id);
        if (cancel) live.current.apply(drag.settings);
        else {
            const next = placement.current.settings;
            live.current.onLayoutChange?.({ surface: "side", tier: live.current.tier,
                face: next.face, angle: next.angle, sideX: placement.current.horizontal, sideY: placement.current.position.y });
        }
    }, [gl, draggingRef]);
    useEffect(() => {
        const doc = gl.domElement.ownerDocument;
        const move = event => {
            const drag = interaction.current;
            if (!drag || drag.id !== event.pointerId || !root.current?.parent) return;
            const { wall, apply } = live.current;
            const rect = gl.domElement.getBoundingClientRect();
            const pointer = new THREE.Vector2(2 * (event.clientX - rect.left) / rect.width - 1,
                1 - 2 * (event.clientY - rect.top) / rect.height);
            const raycaster = new THREE.Raycaster();
            raycaster.setFromCamera(pointer, camera);
            const parent = root.current.parent;
            parent.updateWorldMatrix(true, false);
            const ray = raycaster.ray.clone().applyMatrix4(parent.matrixWorld.clone().invert());
            const hit = projectCakeSideDrag(ray, wall, drag.placement);
            if (!hit) return;
            const next = { ...drag.settings, sideY: drag.placement.position.y + hit.y - drag.start.y };
            const delta = hit.horizontal - drag.start.horizontal;
            if (wall.round) next.angle += delta;
            else next.sideX = drag.placement.horizontal + delta;
            apply(next);
        };
        const up = event => { if (event.pointerId === interaction.current?.id) finish(false); };
        const cancel = () => finish(true);
        doc.addEventListener("pointermove", move);
        doc.addEventListener("pointerup", up);
        doc.addEventListener("pointercancel", cancel);
        window.addEventListener("blur", cancel);
        return () => {
            cancel();
            doc.removeEventListener("pointermove", move);
            doc.removeEventListener("pointerup", up);
            doc.removeEventListener("pointercancel", cancel);
            window.removeEventListener("blur", cancel);
        };
    }, [camera, gl, finish]);
    useEffect(() => { finish(true); }, [safeText, font, wall, readOnly, finish]);

    return <group ref={root} name="side-inscription" onPointerDown={readOnly ? undefined : event => {
        if (event.button !== 0 || event.isPrimary === false || !placement.current || interaction.current) return;
        event.stopPropagation();
        const parent = root.current.parent;
        parent.updateWorldMatrix(true, false);
        const ray = event.ray.clone().applyMatrix4(parent.matrixWorld.clone().invert());
        const start = projectCakeSideDrag(ray, wall, placement.current);
        if (!start) return;
        const controls = controlsRef?.current;
        interaction.current = { id: event.pointerId, start, placement: placement.current,
            settings: { ...settings }, target: event.target, controls, enabled: controls?.enabled, cursor: gl.domElement.style.cursor };
        event.target.setPointerCapture(event.pointerId);
        if (controls) controls.enabled = false;
        if (draggingRef) draggingRef.current = true;
        gl.domElement.style.cursor = "grabbing";
    }}>
        {safeText && wall && <ThreeText font={fontPath} size={fontSize} depth={0.014} lineHeight={0.9}
            ref={mesh => { if (mesh) mesh.castShadow = true; }}
            material={material} layout={{ width: wrapped?.key === key ? wrapped.width : undefined, align: "center",
                respectExistingBreaks: true, hyphenate: false }}
            onLoad={(value, info) => {
                if (info) {
                    const measure = text => info.measureTextWidth(text, 0.01) * fontSize / info.getLoadedFont().upem;
                    const message = wrapCakeMessage(safeText, maxWidth, measure);
                    const width = Math.max(maxWidth, ...message.split("\n").map(measure)) * (1 + 1e-6);
                    if (wrapped?.key !== key || wrapped.width !== width || wrapped.text !== message) setWrapped({ key, width, text: message });
                }
                fit(value);
            }}
            onError={error => console.error("Cake side inscription failed:", error)}>
            {wrapped?.key === key ? wrapped.text : safeText}
        </ThreeText>}
    </group>;
}
