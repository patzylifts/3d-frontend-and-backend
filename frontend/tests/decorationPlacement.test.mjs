import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Box3, BoxGeometry, CylinderGeometry, Group, Mesh, PerspectiveCamera, Vector3 } from "three";
import { createDecorationPlacement } from "../src/utils/decorationPlacement.js";
import { readSurface } from "../src/utils/toppingDragController.js";

test("each cake base has self-contained Draco geometry and no bundled decorations", () => {
    for (const id of ["tier1", "tier2", "tier3", "tier4", "heart"]) {
        const file = readFileSync(new URL(`../public/models/customizer/${id}.glb`, import.meta.url));
        assert.equal(file.toString("ascii", 0, 4), "glTF");
        assert.equal(file.readUInt32LE(8), file.length);
        const model = JSON.parse(file.toString("utf8", 20, 20 + file.readUInt32LE(12)));
        assert.ok([...model.buffers, ...(model.images || [])].every(resource => !resource.uri));
        assert.ok(model.meshes.every(mesh => mesh.primitives.every(p => p.extensions?.KHR_draco_mesh_compression)));
        assert.ok(model.nodes.every(node => /^(?:heart|stand|Base-2|icing_\w+|(?:round|rectangle)\d+\w*_layer)$/i.test(node.name)));
    }
});

function setup(round, count) {
    const group = new Group();
    const cake = new Group();
    group.add(cake);
    for (let i = 0; i < count; i++) {
        const radius = 1 + (count - i - 1) * 0.25;
        const mesh = new Mesh(round ? new CylinderGeometry(radius, radius, 1, 64) : new BoxGeometry(radius * 2, 1, radius * 2));
        mesh.userData.cakeBaseShape = round ? "round" : "rectangle";
        mesh.position.y = i + 0.5;
        cake.add(mesh);
    }
    const camera = new PerspectiveCamera(45, 1, 0.01, 30);
    camera.position.set(0, count + 2, 9);
    camera.lookAt(0, count / 2, 0);
    camera.updateMatrixWorld();
    const controls = { enabled: true };
    const customization = {
        form: round ? 1 : 2, decorationTransforms: {}, setActiveDecoration() {},
        setDecorationTransform(id, value) { this.decorationTransforms[id] = value; },
    };
    const state = {
        cakeGroupRef: { current: group }, controlsRef: { current: controls }, customization, camera,
        gl: { domElement: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }) } },
        onNoSpace: id => assert.fail("No space for " + id),
    };
    const placement = createDecorationPlacement(() => state, null, () => {});
    placement.setSurface(readSurface(cake, group, round, count));
    function add(id, width, height, topOnly = false) {
        const root = new Group();
        group.add(root);
        const bounds = new Box3(new Vector3(-width / 2, 0, -0.1), new Vector3(width / 2, height, 0.1));
        const remove = placement.register(id, root, bounds, topOnly);
        return { entry: placement.entries.get(id), remove };
    }
    function pointer(point) {
        const pos = point.clone().project(camera);
        return { pointerId: 1, button: 0, clientX: 250 * (1 + pos.x), clientY: 250 * (1 - pos.y), stopPropagation() {} };
    }
    function drag(item, destination, mode = "translate") {
        customization.decorationTransformMode = mode;
        placement.pointerDown(item.id, pointer(item.hit.point));
        assert.equal(controls.enabled, false);
        placement.pointerMove(pointer(destination));
        placement.pointerUp(pointer(destination));
        assert.equal(controls.enabled, true);
    }
    return { add, drag, placement };
}

for (const round of [true, false]) {
    test(`a rose can move and rotate on every ${round ? "round" : "rectangular"} wall while toppers stay on top`, () => {
        const { add, drag } = setup(round, 4);
        const { entry: rose } = add("flower1", 0.25, 0.2);
        for (let tier = 4; tier >= 1; tier--) {
            const target = new Vector3(0, tier - 0.5, 1 + (4 - tier) * 0.25);
            drag(rose, target);
            assert.ok(rose.hit.point.distanceTo(target) < 0.001);
            assert.ok(rose.hit.normal.z > 0.99);
            const before = rose.angle;
            drag(rose, target.clone().setX(0.8), "rotate");
            assert.notEqual(rose.angle, before);
            assert.ok(rose.hit.point.distanceTo(target) < 0.001);
            assert.ok(new Vector3(0, 1, 0).applyQuaternion(rose.root.quaternion).distanceTo(rose.hit.normal) < 0.001);
        }
        const { entry: topper } = add("birthday_topper1", 0.6, 0.7, true);
        drag(topper, new Vector3(5, 4, 0));
        assert.ok(topper.hit.point.x > 0.4 && topper.hit.point.x <= 1 - topper.margin);
        assert.equal(topper.hit.point.y, 4);
        assert.equal(topper.hit.normal.y, 1);
    });
}

test("a centered rose leaves room for a new topper and cannot be dragged into it", () => {
    const { add, drag, placement } = setup(true, 1);
    const { entry: rose, remove } = add("flower1", 0.48, 0.27);
    const { entry: topper } = add("birthday_topper1", 0.75, 0.75, true);
    assert.equal(rose.sphere.intersectsSphere(topper.sphere), false);
    drag(rose, topper.hit.point);
    assert.equal(rose.sphere.intersectsSphere(topper.sphere), false);
    remove();
    assert.deepEqual([...placement.entries.keys()], ["birthday_topper1"]);
});
