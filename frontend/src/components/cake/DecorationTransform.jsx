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
    // At low camera angles an axis picker can project over the center grab.
    center.raycast = function (caster, hits) {
        const first = hits.length;
        THREE.Mesh.prototype.raycast.call(this, caster, hits);
        if (hits.length > first) hits[first].distance = 0;
    };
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
        // Drei attaches the selected root in its layout effect. Sync the pickers before paint.
        control.updateMatrixWorld();
        // The stock single-axis planes pivot with the camera and follow the object
        // between tiers. Translate on one fixed horizontal plane for the entire grab.
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0));
        const raycast = control.plane.raycast;
        control.plane.raycast = function (caster, hits) {
            if (control.mode !== "translate") return raycast.call(this, caster, hits);
            plane.constant = -(control.dragging ? control.worldPositionStart : control.worldPosition).y;
            const point = caster.ray.intersectPlane(plane, new THREE.Vector3());
            if (point) hits.push({ point, object: this, distance: point.distanceTo(caster.ray.origin) });
        };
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
        const guard = event => {
            if (placement.isDragging.current) event.stopImmediatePropagation();
        };
        control.addEventListener("dragging-changed", dragging);
        canvas.addEventListener("pointerdown", guard, true);
        canvas.addEventListener("pointerdown", capture);
        canvas.ownerDocument.addEventListener("pointercancel", cancel);
        window.addEventListener("blur", cancel);
        return () => {
            cancel();
            control.plane.raycast = raycast;
            control.removeEventListener("dragging-changed", dragging);
            canvas.removeEventListener("pointerdown", guard, true);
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
            onObjectChange={({ target }) => {
                if (!root.current || target.object !== root.current) return;
                target.object.updateWorldMatrix(true, false);
                placement.dragGizmo(id, target.object.matrixWorld);
                target.updateMatrixWorld();
            }} />,
        scene
    );
}
