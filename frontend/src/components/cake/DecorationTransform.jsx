import { useLayoutEffect, useRef } from "react";
import { createPortal, useThree } from "@react-three/fiber";
import { TransformControls } from "@react-three/drei";
import * as THREE from "three";
import { useCustomization } from "../../contexts/Customization";

// WebGL lines stay one pixel wide. Give the existing axis pickers solid handles.
function styleHandles({ gizmo, picker, helper }) {
    gizmo.translate.clear();
    gizmo.rotate.clear();
    helper.translate.clear();
    helper.rotate.clear();
    const add = (group, axis, geometry, color) => {
        const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
            color, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
        }));
        mesh.name = axis;
        mesh.renderOrder = Infinity;
        group.add(mesh);
    };
    for (const [axis, color] of [["X", "#F33148"], ["Z", "#1478EF"]]) {
        const orient = geometry => axis === "X" ? geometry.rotateZ(-Math.PI / 2) : geometry.rotateX(Math.PI / 2);
        add(gizmo.translate, axis, orient(new THREE.CylinderGeometry(0.035, 0.035, 0.88, 12).translate(0, 0.44, 0)), color);
        add(gizmo.translate, axis, orient(new THREE.ConeGeometry(0.105, 0.28, 16).translate(0, 0.97, 0)), color);
        const hit = picker.translate.getObjectByName(axis);
        hit.geometry.dispose();
        hit.geometry = orient(new THREE.CylinderGeometry(0.15, 0.12, 1, 12).translate(0, 0.63, 0));
    }
    const center = picker.translate.getObjectByName("XZ");
    center.geometry.dispose();
    center.geometry = new THREE.BoxGeometry(0.29, 0.29, 0.29);
    add(gizmo.translate, "XZ", new THREE.BoxGeometry(0.15, 0.15, 0.15), "#555FCB");
    for (const [angle, color] of [[0, "#1773ED"], [Math.PI, "#7945D3"]]) {
        const arc = new THREE.TorusGeometry(1, 0.04, 12, 64, Math.PI - 0.38);
        add(gizmo.rotate, "Y", arc.rotateX(Math.PI / 2).rotateY(angle), color);
        const tip = new THREE.ConeGeometry(0.12, 0.34, 16).rotateX(-Math.PI / 2).scale(1, 0.2, 1);
        add(gizmo.rotate, "Y", tip.translate(-1, 0, 0).rotateY(angle + 0.22), color);
    }
}

export default function DecorationTransform({ id, root, placement }) {
    const { scene, gl } = useThree();
    const { transformMode, setTransformMode } = useCustomization();
    const controls = useRef();
    const rotate = transformMode === "rotate";
    useLayoutEffect(() => {
        const control = controls.current;
        const canvas = gl.domElement;
        control.connect(canvas);
        styleHandles(control.gizmo);
        setTransformMode("translate");
        const dragging = ({ value }) => {
            if (value) placement.beginGizmo(id);
            else placement.end();
        };
        const cancel = () => {
            if (!control.dragging) return;
            placement.cancel();
            control.onPointerUp({ button: 0 });
        };
        // A handle can cover another piece. Only the handle gets that gesture.
        const capture = event => {
            if (control.dragging) event.stopPropagation();
        };
        control.addEventListener("dragging-changed", dragging);
        canvas.addEventListener("pointerdown", capture);
        canvas.ownerDocument.addEventListener("pointercancel", cancel);
        window.addEventListener("blur", cancel);
        return () => {
            cancel();
            control.removeEventListener("dragging-changed", dragging);
            canvas.removeEventListener("pointerdown", capture);
            canvas.ownerDocument.removeEventListener("pointercancel", cancel);
            window.removeEventListener("blur", cancel);
            control.dispose();
            setTransformMode(null);
        };
    }, [gl, id, placement, setTransformMode]);

    // Handles use world coordinates, even when the cake group is spinning.
    return createPortal(
        <TransformControls ref={controls} object={root} domElement={gl.domElement}
            mode={rotate ? "rotate" : "translate"} size={1.2}
            showX={!rotate} showY={rotate} showZ={!rotate}
            onObjectChange={() => {
                root.current.updateWorldMatrix(true, false);
                placement.dragGizmo(id, root.current.matrixWorld);
            }} />,
        scene
    );
}
