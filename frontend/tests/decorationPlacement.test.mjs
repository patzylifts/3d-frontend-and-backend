import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformWithOxc } from "vite";
import * as THREE from "three";
import { Box3, BoxGeometry, CylinderGeometry, Euler, Group, Matrix4, Mesh, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { createDecorationPlacement } from "../src/utils/decorationPlacement.js";
import { topMessage } from "../src/utils/cakeMessageCollision.js";
import { clampCakeMessagePosition, fitCakeMessageGeometry, getCakeMessageSurface } from "../src/utils/cakeMessagePlacement.js";
import { buildFloral } from "../src/components/cake/floral.js";
import { readSurface } from "../src/utils/toppingDragController.js";
import { getTransformedToppingBox } from "../src/utils/toppingDragPlacement.js";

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
        setDecorationTransform(id, value) {
            this.decorationTransforms[id] = { ...this.decorationTransforms[id], ...value };
        },
    };
    const state = {
        cakeGroupRef: { current: group }, controlsRef: { current: controls }, customization, camera,
        gl: { domElement: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 500 }) } },
        onNoSpace: id => assert.fail("No space for " + id),
    };
    const markers = new Map();
    const placement = createDecorationPlacement(() => state, {
        publish: (id, marker) => markers.set(id, marker),
        clear: id => markers.delete(id),
    }, () => {});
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
    function drag(item, destination) {
        placement.pointerDown(item.id, pointer(item.hit.point));
        assert.equal(controls.enabled, false);
        placement.pointerMove(pointer(destination));
        placement.pointerUp(pointer(destination));
        assert.equal(controls.enabled, true);
    }
    return { add, drag, placement, group, controls, customization, state, markers };
}

test("an edit with no free space restores the last accepted text, font and position", () => {
    const { placement, state, customization } = setup(true, 1);
    const layout = { x: 35, y: 45, textSize: 70, surface: "top" };
    Object.assign(customization, {
        inscriptionText: "Ana", textFont: "classic", inscriptionLayout: layout,
        setInscriptionText(text) { this.inscriptionText = text; },
        setTextFont(font) { this.textFont = font; },
        setInscriptionLayout(next) { this.inscriptionLayout = next; },
    });
    const warnings = [];
    state.onNoSpace = id => warnings.push(id);
    placement.acceptMessage(() => false, layout);
    customization.inscriptionText = "Happy birthday Ana";
    customization.textFont = "script";
    customization.inscriptionLayout = { ...layout, textSize: 200 };
    placement.rejectMessage();
    placement.rejectMessage();
    assert.deepEqual(warnings, ["inscription"]);
    assert.equal(customization.inscriptionText, "Ana");
    assert.equal(customization.textFont, "classic");
    assert.deepEqual(customization.inscriptionLayout, layout);
});

test("Heart lettering clears the notch between two valid corners and stays inside the tip", () => {
    const group = new Group();
    const mesh = new Mesh();
    mesh.userData.cakeBaseShape = "heart";
    group.add(mesh);
    const rim = [[-1, 0], [-0.5, -1], [0, -0.4], [0.5, -1], [1, 0], [0, 1]]
        .map(([x, z]) => new Vector3(x, 1, z));
    const cap = { minX: -1, maxX: 1, meshes: [mesh],
        stakeFaces: rim.map((a, i) => ({ a, b: rim[(i + 1) % rim.length], c: new Vector3(0, 1, 0) })) };
    const bounds = new Box3().setFromPoints(rim);
    const surface = getCakeMessageSurface(group, group, bounds, false, cap);
    for (const width of [0.8, 2.5]) {
        const text = new BoxGeometry(width, 0.2, 0.02);
        text.computeBoundingBox();
        const box = fitCakeMessageGeometry(text, 2, surface);
        const rear = clampCakeMessagePosition(new Vector3(0, 0, -1), box, surface);
        assert.ok(rear.z + box.min.z > -0.4);
        const front = clampCakeMessagePosition(new Vector3(0, 0, 1), box, surface);
        assert.ok(front.z + box.max.z < 1 - Math.abs(front.x) - box.max.x);
    }
});

for (const round of [true, false]) {
    test(`top lettering blocks a floral swap and a decoration drop at its end, round=${round}`, () => {
        const { placement, add, state } = setup(round, 1);
        const box = new Box3(new Vector3(-0.45, 0, -0.1), new Vector3(0.45, 0.02, 0.1));
        const center = new Vector3(0, 1.002, 0);
        placement.setMessageFootprint(box, center);
        const bloom = new Box3(new Vector3(0.43, 1.2, -0.03), new Vector3(0.58, 1.4, 0.04));
        assert.equal(placement.canPlaceFloral([bloom]), false);
        assert.equal(placement.canPlaceFloral([bloom.clone().translate(new Vector3(0, 0, 0.4))]), true);
        const candle = add("candle", 0.12, 0.4, true).entry;
        const start = candle.hit.point.clone();
        const warnings = [];
        state.onNoSpace = id => warnings.push(id);
        placement.moveMarker("candle", 71, 50);
        placement.end();
        assert.deepEqual(warnings, ["candle"]);
        assert.ok(candle.hit.point.equals(start));
        placement.setMessageFootprint(null);
        placement.setFloral([bloom], "Right");
        const next = placement.placeMessage(box, center, placement.surface);
        assert.ok(next && !topMessage(box, next)(bloom));
    });

    test(`side lettering clears flowers across the entire word, round=${round}`, () => {
        const { placement } = setup(round, 1);
        const wall = { round, minX: -1, maxX: 1, minZ: -1, maxZ: 1, center: new Vector3(), radius: 1, minY: 0, maxY: 1 };
        const box = new Box3(new Vector3(-0.36, -0.1, 0), new Vector3(0.36, 0.1, 0.02));
        const requested = { face: "back", sideX: 0, sideY: 0.5, angle: Math.PI - 0.01 };
        const bloom = new Box3(new Vector3(-0.36, 0.45, -1.1), new Vector3(-0.28, 0.55, -0.92));
        const initial = placement.placeSideMessage(wall, box, requested);
        placement.acceptMessage(initial.test, requested);
        assert.equal(placement.canPlaceFloral([bloom]), false);
        assert.equal(placement.canPlaceFloral([bloom.clone().translate(new Vector3(0, 0.3, 0))]), true);
        placement.setMessageFootprint(null);
        placement.setFloral([bloom], "Right");
        const clear = placement.placeSideMessage(wall, box, requested);
        assert.ok(clear && !clear.test(bloom));
    });

    test(`Floral follows every ledge and stays locked, round=${round}`, () => {
        for (const count of [1, 2, 3, 4]) {
            const { group, placement, markers } = setup(round, count);
            const surface = readSurface(group.children[0], group, round, count);
            for (const side of ["Left", "Right"]) {
                const floral = buildFloral(surface, group, side, "wafer_paper");
                assert.ok(floral.group.children.every(mesh => mesh.isInstancedMesh && mesh.raycast() === null));
                assert.equal(floral.boxes.length, floral.group.children.reduce((n, mesh) => n + mesh.count, 0));
                const roses = floral.boxes.slice(0, floral.group.children[0].count);
                for (let y = 0; y < count; y++) {
                    assert.ok(roses.some(b => Math.abs(b.min.y - y) < 1e-5));
                }
                placement.setFloral(floral.boxes, side);
                assert.equal(markers.get("floral").x < 50, side === "Left");
                assert.equal(placement.moveMarker("floral", 50, 50), false);
                floral.group.dispose();
            }
        }
    });

    test(`preflight reserves a batch without moving neighbors, round=${round}`, () => {
        const { placement, add, markers, customization } = setup(round, 3);
        const original = add("candle", 0.2, 0.5, true).entry;
        const cap = new Box3(new Vector3(-1, 3.1, -1), new Vector3(1, 3.6, 1));
        placement.setFloral([cap], "Right");
        const saved = JSON.stringify(customization.decorationTransforms);
        const candidate = (id, topOnly = false) => ({
            id, topOnly, root: new Group(), bounds: new Box3(new Vector3(-0.07, 0, -0.06), new Vector3(0.07, 0.3, 0.06)),
        });
        assert.equal(placement.findAvailablePlacement([candidate("chocolate-0", true)]), false);
        assert.equal(placement.findAvailablePlacement([candidate("giftbox"), candidate("chocolate-0", true)]), false);
        assert.equal(placement.entries.size, 1);
        assert.equal(placement.findAvailablePlacement([candidate("giftbox"), candidate("giftbox-1")]), true);
        assert.equal(placement.entries.size, 1);
        assert.equal(markers.size, 2);
        assert.equal(JSON.stringify(customization.decorationTransforms), saved);
        assert.equal(placement.canPlaceFloral([new Box3().setFromCenterAndSize(original.hit.point, new Vector3(1, 1, 1))]), false);
        const tier = new Box3(new Vector3(-1.3, 1.98, -1.3), new Vector3(1.3, 2.5, 1.3));
        placement.setFloral([cap, tier], "Right");
        assert.ok(placement.findAvailablePlacement([candidate("giftbox")]));
        const gift = add("giftbox", 0.14, 0.3).entry;
        assert.ok(Math.abs(gift.hit.point.y - 1) < 0.001);
        assert.equal(placement.beginGizmo("floral"), false);
        placement.moveMarker("giftbox", 50, 50);
        assert.ok(gift.hit.point.y > 2.9);
        placement.end();
        assert.ok(gift.hit.point.y < 1.1);
        placement.setFloral([], null);
        assert.ok(!markers.has("floral"));
    });

    test(`rotated decorations keep their size across every ${round ? "round" : "rectangular"} ledge`, () => {
        const { add, placement } = setup(round, 4);
        for (const id of ["ginko_leaf", "cute_flower", "giftbox-2", "hershey_kisses-1", "ribbon", "oreo", "flower1", "ball1", "flower2", "butterfly"]) {
            const { entry, remove } = add(id, 0.18, 0.25);
            const initialScale = id === "flower1" || id === "flower2" ? 0.8 : 1;
            placement.beginGizmo(id);
            for (let i = 0; i < 3; i++) {
                const wall = 1 + i * 0.25;
                placement.dragGizmo(id, new Matrix4().makeRotationY(Math.PI / 2).setPosition(0, 99, wall + 0.125));
                const { position, scale } = entry.root;
                assert.ok(Math.abs(position.y - (3 - i + 0.002)) < 1e-6, id);
                assert.deepEqual(scale.toArray(), Array(3).fill(initialScale), id);
                assert.ok(position.z - 0.09 * initialScale > wall, id);
                assert.ok(position.z + 0.09 * initialScale < wall + 0.25, id);
            }
            placement.dragGizmo(id, new Matrix4());
            placement.end();
            assert.equal(entry.root.scale.x, initialScale);
            assert.ok(Math.abs(entry.root.position.y - 4.002) < 1e-6);
            remove();
        }
    });

    test(`a narrow ${round ? "round" : "rectangular"} ledge never resizes a decoration`, () => {
        const { add, placement, customization } = setup(round, 2);
        for (const id of ["giftbox", "ball1", "flower2", "butterfly-1", "cherry-0"]) {
            const small = id === "flower2" || id === "butterfly-1";
            if (small) customization.decorationTransforms[id] = { size: "small" };
            const { entry, remove } = add(id, 0.36, 0.25);
            const original = entry.root.scale.clone();
            assert.equal(original.x, small ? 0.8 : 1);
            placement.beginGizmo(id);
            placement.dragGizmo(id, new Matrix4().makeRotationY(Math.PI / 2).setPosition(0, 0, 1.125));
            assert.deepEqual(entry.root.scale, original, id);
            const { y, z } = entry.root.position;
            assert.ok(Math.abs(y - 1.002) < 1e-6, id);
            assert.ok(z - 0.18 * original.x > 1 && z < 1.25, id);
            assert.ok(z + 0.18 * original.x > 1.25, id);
            placement.end();
            assert.deepEqual(entry.root.scale, original, id);
            remove();
        }
    });

    test(`a rose can move on every ${round ? "round" : "rectangular"} wall while toppers stay on top`, () => {
        const { add, drag } = setup(round, 4);
        const { entry: rose } = add("flower1", 0.25, 0.2);
        for (let tier = 4; tier >= 1; tier--) {
            const target = new Vector3(0, tier - 0.5, 1 + (4 - tier) * 0.25);
            drag(rose, target);
            assert.ok(rose.hit.point.distanceTo(target) < 0.001);
            assert.ok(rose.hit.normal.z > 0.99);
            assert.ok(new Vector3(0, 1, 0).applyQuaternion(rose.root.quaternion).distanceTo(rose.hit.normal) < 0.001);
        }
        const { entry: topper } = add("birthday_topper1", 0.6, 0.7, true);
        drag(topper, new Vector3(5, 4, 0));
        assert.ok(topper.hit.point.x > 0.4 && topper.hit.point.x <= 1 - topper.margin);
        assert.equal(topper.hit.point.y, 4);
        assert.equal(topper.hit.normal.y, 1);
    });

    test(`both roses keep their ${round ? "round" : "rectangle"} wall contact across size changes and reloads`, () => {
        for (const id of ["flower1", "flower2-1"]) {
            const { add, drag, customization, placement, markers } = setup(round, 4);
            const { entry, remove } = add(id, 0.25, 0.2);
            const target = new Vector3(0, 1.5, 1.5);
            drag(entry, target);
            for (const size of ["medium", "small"]) {
                customization.setDecorationTransform(id, { size });
                placement.updateSizes(1);
                assert.equal(entry.root.scale.x, size === "small" ? 0.8 : 1);
                assert.ok(entry.hit.point.distanceTo(target) < 0.001);
                assert.equal(markers.get(id).tier, 2);
                assert.equal(markers.get(id).wall, true);
            }
            remove();
            const restored = add(id, 0.25, 0.2).entry;
            assert.ok(restored.hit.point.distanceTo(target) < 0.001);
            assert.ok(restored.hit.normal.z > 0.99);
            customization.transformMode = "rotate";
            placement.beginGizmo(id);
            const rotation = new Matrix4().makeRotationY(0.4).multiply(restored.root.matrix).setPosition(restored.root.position);
            placement.dragGizmo(id, rotation);
            placement.end();
            assert.ok(restored.hit.point.distanceTo(target) < 0.001);
            assert.ok(Math.abs(customization.decorationTransforms[id].spin - 0.4) < 1e-6);
            placement.moveMarker(id, 50, 50);
            placement.end();
            assert.equal(markers.get(id).tier, 0);
            assert.equal(markers.get(id).wall, false);
            assert.equal(markers.get(id).rings.length, 4);
        }
    });
}

function addSign({ placement, group }, id) {
    const root = new Group();
    group.add(root);
    const stake = new Mesh(new BoxGeometry(0.02, 0.4, 0.02));
    stake.position.set(0.04, 0.2, 0);
    const letters = new Mesh(new BoxGeometry(0.6, 0.3, 0.04));
    letters.position.y = 0.55;
    root.add(stake, letters);
    const contacts = [];
    const bounds = getTransformedToppingBox(root, group, contacts);
    placement.register(id, root, bounds, true, null, contacts);
    return placement.entries.get(id);
}

for (const round of [true, false]) {
    test(`celebration stakes reach the ${round ? "round" : "square"} rim without moving other pieces`, () => {
        const cake = setup(round, 3);
        const first = addSign(cake, "birthday_topper1");
        const start = first.hit.point.clone();
        const second = addSign(cake, "love_topper");
        assert.deepEqual(first.hit.point, start);
        for (const { hit: { point } } of [first, second]) {
            const r = round ? Math.hypot(point.x + 0.04, point.z) : Math.max(Math.abs(point.x + 0.04), Math.abs(point.z));
            assert.ok(r > 0.96 && r <= 0.99);
            assert.ok(Math.abs(point.y - 3) < 1e-6);
        }
        assert.ok(Math.abs(start.x - second.hit.point.x) > 0.6 || Math.abs(start.z - second.hit.point.z) > 0.04);
        // Follow the free side of the rim around the second sign.
        cake.drag(first, new Vector3(0, 3, round ? 2 : -2));
        cake.drag(first, new Vector3(4, 3, 0));
        assert.ok(first.hit.point.x + 0.04 > 0.96 && first.hit.point.x + 0.04 <= 0.99);
    });
}

test("a fast topper drag crosses an obstruction and keeps a clear landing", () => {
    const cake = setup(false, 1);
    cake.add("giftbox", 0.2, 0.5);
    const sign = addSign(cake, "congrats_topper");
    cake.drag(sign, new Vector3(0, 1, -0.6));
    cake.drag(sign, new Vector3(0.25, 1, 0.7));
    assert.ok(sign.hit.point.distanceTo(new Vector3(0.25, 1, 0.7)) < 1e-6);
});

test("a sign can turn through a neighbor and keep its clear final rotation", () => {
    const cake = setup(true, 1);
    cake.customization.decorationTransforms.giftbox = { contact: [0, 1, 0.3] };
    cake.add("giftbox", 0.1, 0.5);
    cake.customization.decorationTransforms.wedding_topper = { contact: [0, 1, 0] };
    const sign = addSign(cake, "wedding_topper");
    cake.placement.beginGizmo(sign.id);
    cake.placement.dragGizmo(sign.id, new Matrix4().makeRotationY(Math.PI));
    cake.placement.end();
    assert.equal(sign.angle, Math.PI);
});

test("a rose dropped on a topper settles beside its lettering without moving the topper", () => {
    const { add, drag, placement } = setup(true, 1);
    const { entry: rose, remove } = add("flower1", 0.48, 0.27);
    const { entry: topper } = add("birthday_topper1", 0.75, 0.75, true);
    const fixed = topper.hit.point.clone();
    drag(rose, topper.hit.point);
    assert.deepEqual(topper.hit.point, fixed);
    const delta = rose.hit.point.clone().sub(fixed);
    assert.ok(Math.abs(delta.x) >= rose.halfX * rose.sizeScale + topper.halfX ||
        Math.abs(delta.z) >= rose.halfZ * rose.sizeScale + topper.halfZ);
    remove();
    assert.deepEqual([...placement.entries.keys()], ["birthday_topper1"]);
});

for (const round of [true, false]) {
    test(`number candles stay in front through drags and drops, round=${round}`, () => {
        const { add, placement, drag, state } = setup(round, 4);
        const candle = add("numberCandle", 0.18, 0.4).entry;
        assert.ok(candle.hit.point.z > 0.1);
        for (const [tier, z] of [[3, 1.125], [2, 1.375], [1, 1.625], [4, 0.5]]) {
            placement.beginGizmo(candle.id);
            placement.dragGizmo(candle.id, new Matrix4().makeTranslation(0, 0, z));
            placement.end();
            assert.ok(Math.abs(candle.hit.point.y - tier) < 1e-6);
            assert.ok(candle.hit.point.z > 0);
        }
        add("candle", 0.15, 0.4, true);
        drag(candle, new Vector3(0, 4, -0.8));
        assert.ok(candle.hit.point.z >= 0);
        placement.moveMarker(candle.id, 50, 0);
        assert.ok(candle.hit.point.z >= 0);
        placement.end();
        assert.ok(candle.hit.point.z >= 0);
        state.camera.position.set(9, 6, 0);
        placement.beginGizmo(candle.id);
        placement.dragGizmo(candle.id, new Matrix4().makeTranslation(-1.4, 0, 1.12));
        assert.ok(candle.hit.point.x >= -1e-8);
        placement.end();
        assert.ok(candle.hit.point.x >= -1e-8);
    });

    test(`independent candles and pass-through on ${round ? "round" : "rectangular"} tiers`, () => {
        const { add, placement, markers, customization, controls } = setup(round, 4);
        const single = add("candle", 0.12, 0.4, true).entry;
        const number = add("numberCandle", 0.18, 0.4).entry;
        const model = new Mesh(new BoxGeometry());
        const original = model.material;
        number.root.add(model);
        const saved = customization.decorationTransforms.numberCandle;
        placement.beginGizmo(number.id);
        placement.dragGizmo(number.id, new Matrix4().makeTranslation(0, 4, 0));
        assert.deepEqual(number.hit.point, single.hit.point);
        assert.equal(model.material.opacity, 0.65);
        assert.equal(original.opacity, 1);
        assert.equal(controls.enabled, false);
        assert.equal(customization.decorationTransforms.numberCandle, saved);
        placement.end();
        assert.equal(model.material, original);
        assert.ok(number.hit.point.distanceTo(single.hit.point) > 0.15);
        assert.equal(controls.enabled, true);
        for (let i = 1; i < 4; i++) {
            placement.moveMarker(number.id, 50, 50 + 100 * (0.875 + i * 0.25) / 3.5);
            placement.end();
            assert.equal(markers.get(number.id).tier, i);
            assert.ok(Math.abs(number.root.position.y - (4.002 - i)) < 1e-6);
        }
        placement.moveMarker(single.id, 50, 100);
        placement.end();
        assert.equal(markers.get(single.id).tier, 0);
    });
}

test("the gizmo moves and rotates an upright topper in cake coordinates and persists both on release", () => {
    const { add, placement, group, controls, customization } = setup(false, 2);
    group.position.set(2, -0.8, -1);
    group.rotation.y = 0.7;
    group.scale.setScalar(0.9);
    group.updateWorldMatrix(true, true);
    const { entry: topper, remove } = add("birthday_topper1", 0.3, 0.7, true);
    assert.equal(placement.beginGizmo(topper.id), true);
    assert.equal(controls.enabled, false);
    assert.equal(placement.isDragging.current, true);
    const target = new Matrix4().compose(new Vector3(0.4, -20, 0.2),
        new Quaternion().setFromEuler(new Euler(0, 1.2, 0)), new Vector3(3, 3, 3));
    placement.dragGizmo(topper.id, group.matrixWorld.clone().multiply(target));
    assert.ok(topper.hit.point.distanceTo(new Vector3(0.4, 2, 0.2)) < 1e-8);
    assert.ok(Math.abs(topper.angle - 1.2) < 1e-8);
    assert.ok(new Vector3(0, 1, 0).applyQuaternion(topper.root.quaternion).distanceTo(new Vector3(0, 1, 0)) < 1e-8);
    assert.deepEqual(topper.root.scale.toArray(), [1, 1, 1]);
    assert.ok(topper.root.position.y > 2, "the bottom stays just above the frosting");
    // The document's pointerup must not finish a captured gizmo gesture early.
    placement.pointerUp({});
    assert.equal(placement.isDragging.current, true);
    placement.end();
    assert.equal(controls.enabled, true);
    assert.equal(placement.isDragging.current, false);
    const saved = customization.decorationTransforms[topper.id];
    assert.ok(Math.abs(saved.spin - 1.2) < 1e-8);
    assert.ok(new Vector3(...saved.contact).distanceTo(topper.hit.point) < 1e-8);
    remove();
    const restored = add("birthday_topper1", 0.3, 0.7, true).entry;
    assert.ok(restored.hit.point.distanceTo(new Vector3(...saved.contact)) < 1e-8);
    assert.equal(restored.angle, saved.spin);
});

test("gizmo movement clamps at the rim, cancels cleanly, and stays disabled in saved previews", () => {
    const { add, placement, controls, state } = setup(true, 1);
    const { entry: topper } = add("birthday_topper1", 0.3, 0.7, true);
    const start = topper.root.position.clone();
    placement.beginGizmo(topper.id);
    placement.dragGizmo(topper.id, new Matrix4().makeTranslation(20, 50, 0));
    assert.ok(topper.hit.point.x < 1 - topper.margin + 0.001);
    assert.ok(Math.abs(topper.hit.point.y - 1) < 1e-8);
    placement.cancel();
    assert.ok(topper.root.position.distanceTo(start) < 1e-8);
    assert.equal(controls.enabled, true);
    state.readOnlyToppings = true;
    assert.equal(placement.beginGizmo(topper.id), false);
    assert.equal(placement.isDragging.current, false);
});

test("rose and butterfly copies resize gradually around their planted base", () => {
    for (const id of ["flower1", "flower2", "butterfly"]) {
        const { add, customization, placement } = setup(true, 2);
        customization.decorationTransforms[id] = { size: "medium" };
        customization.decorationTransforms[id + "-1"] = { size: "medium" };
        const first = add(id, 0.2, 0.2).entry;
        const second = add(id + "-1", 0.2, 0.2).entry;
        const start = second.root.position.clone();
        customization.decorationTransforms[second.id].size = "small";
        placement.updateSizes(0.016);
        assert.ok(second.root.scale.x < 1 && second.root.scale.x > 0.8);
        placement.updateSizes(1);
        assert.equal(second.root.scale.x, 0.8);
        assert.equal(first.root.scale.x, 1);
        assert.ok(second.root.position.distanceTo(start) < 1e-6);
        customization.decorationTransforms[second.id].size = "medium";
        placement.updateSizes(1);
        assert.equal(second.root.scale.x, 1);
    }
});

test("a blocked resize keeps the saved size and stays on the same surface", () => {
    const { add, customization, placement, state } = setup(false, 1);
    let warnings = 0;
    state.onResizeBlocked = () => warnings++;
    customization.decorationTransforms.flower2 = { size: "small" };
    const rose = add("flower2", 1.8, 0.2).entry;
    customization.decorationTransforms.ball1 = { contact: [0.83, 1, 0] };
    add("ball1", 0.15, 0.15);
    customization.setDecorationTransform("flower2", { size: "medium" });
    placement.updateSizes(1);
    placement.updateSizes(1);
    assert.equal(warnings, 1);
    assert.equal(rose.root.scale.x, 0.8);
    assert.equal(customization.decorationTransforms.flower2.size, "small");
    assert.equal(rose.hit.point.y, 1);
});

function modelBuilder() {
    const source = readFileSync(new URL("../src/components/cake/CakeDecorations.jsx", import.meta.url), "utf8");
    return runInNewContext(`${source.slice(source.indexOf("function buildModel("), source.indexOf("function Decoration("))}; buildModel`, {
        THREE, TOPPING_SIZES: {}, getTransformedToppingBox,
    });
}

test("rose petals keep independent colors, both blooms and a grounded pivot at either size", () => {
    const buildModel = modelBuilder();
    for (const id of ["flower1", "flower2"]) {
        const file = readFileSync(new URL(`../public/models/customizer/${id}.glb`, import.meta.url));
        const { materials } = JSON.parse(file.toString("utf8", 20, 20 + file.readUInt32LE(12)));
        const scene = new Group();
        for (const { name } of materials) scene.add(new Mesh(new BoxGeometry(), new THREE.MeshStandardMaterial({ name })));
        const leaf = new THREE.MeshStandardMaterial({ name: "leaf", color: "green" });
        scene.add(new Mesh(new BoxGeometry(), leaf));
        const first = buildModel(id, { scene }, 2);
        const second = buildModel(id, { scene }, 2);
        assert.equal(first.materials.length, id === "flower1" ? 1 : 2);
        assert.equal(first.object.children.at(-1).material, leaf);
        for (const material of first.materials) {
            material.color.set("#F4C430");
            assert.deepEqual([material.roughness, material.metalness, material.envMapIntensity], [0.72, 0, 0.35]);
        }
        assert.ok(second.materials.every(material => material.color.getHexString() === "ffffff"));
        const root = new Group();
        root.add(first.object);
        for (const size of [0.8, 1]) {
            root.scale.setScalar(size);
            const box = new Box3().setFromObject(root, true);
            assert.ok(Math.abs(box.min.y) < 1e-6);
            assert.ok(Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) > 2 * 0.21);
        }
    }
});

test("Gold Ball replaces the pearl texture on the clone only", () => {
    const scene = new Group();
    const original = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
    scene.add(new Mesh(new BoxGeometry(), original));
    const { object } = modelBuilder()("ball1", { scene }, 1);
    const gold = object.children[0].material;
    assert.equal(gold.map, null);
    assert.equal(gold.color.getHexString(), "d4af37");
    assert.deepEqual([gold.metalness, gold.roughness, gold.envMapIntensity], [0.9, 0.25, 0.65]);
    assert.equal(scene.children[0].material, original);
});

test("Oreo switches between flat and upright without lifting its bottom off the frosting", () => {
    const { group, placement, customization } = setup(false, 2);
    const scene = new Group();
    scene.add(new Mesh(new BoxGeometry(0.3, 0.08, 0.3)));
    scene.children[0].rotation.x = Math.PI / 2;
    const model = modelBuilder()("oreo", { scene }, 2);
    const root = new Group();
    group.add(root);
    root.add(model.object);
    placement.register("oreo", root, model.bounds, false, null, model.contacts, model.upright);
    for (const orientation of ["upright", "flat"]) {
        customization.setDecorationTransform("oreo", { orientation });
        placement.updateSizes(0.016);
        const box = new Box3().setFromObject(root, true);
        assert.ok(Math.abs(box.min.y - 2.002) < 1e-6);
        assert.ok(Math.abs(box.max.z - box.min.z - (orientation === "flat" ? 0.3 : 0.08)) < 1e-6);
    }
    placement.beginGizmo("oreo");
    for (const [z, y, height] of [[0, 2, 0.08], [1.125, 1, 0.3], [0, 2, 0.08]]) {
        placement.dragGizmo("oreo", new Matrix4().makeTranslation(0, 0, z));
        const bounds = new Box3().setFromObject(root, true);
        assert.ok(Math.abs(bounds.min.y - y - 0.002) < 1e-6);
        assert.ok(Math.abs(bounds.max.y - bounds.min.y - height) < 1e-6);
    }
    placement.end();
});

test("gift boxes have independent body materials and retain the original ribbon", async () => {
    const buildModel = modelBuilder();
    const file = readFileSync(new URL("../public/models/customizer/giftbox.glb", import.meta.url));
    const { materials } = JSON.parse(file.toString("utf8", 20, 20 + file.readUInt32LE(12)));
    const scene = new Group();
    for (const { name } of materials) scene.add(new Mesh(new BoxGeometry(), new THREE.MeshStandardMaterial({ name })));
    const first = buildModel("giftbox", { scene }, 1);
    const second = buildModel("giftbox", { scene }, 1);
    assert.equal(first.materials.length, 1);
    first.materials[0].color.set("#3A86FF");
    assert.equal(first.object.children[0].material.color.getHexString(), "3a86ff");
    assert.equal(second.object.children[0].material.color.getHexString(), "ffffff");
    assert.equal(first.object.children[1].material, scene.children[1].material);
});

test("only the editable selection mounts a decoration transform", async () => {
    const source = readFileSync(new URL("../src/components/cake/CakeDecorations.jsx", import.meta.url), "utf8")
        .replace(/^import .+;\r?$/gm, "").replace(/^export /gm, "");
    const { code } = await transformWithOxc(source, "CakeDecorations.jsx", { jsx: { runtime: "classic" } });
    const scene = new Group();
    scene.add(new Mesh(new BoxGeometry(0.4, 0.8, 0.05)));
    const selected = [];
    const { Decoration } = runInNewContext(`${code}\n;({ Decoration });`, {
        React: { createElement: (type, props, ...children) => ({ type, props: { ...props, children } }) },
        Component: class {}, THREE, DecorationTransform: "DecorationTransform", DECORATION_OPTIONS: [],
        useThree: select => select({ scene }),
        TOPPER_DECORATION_IDS: new Set(["birthday_topper1"]), TOPPING_SIZES: {},
        useCakeAsset: () => ({ scene }), useCustomization: () => ({ setActiveDecoration: (id) => selected.push(id) }),
        useMemo: (fn) => fn(), useRef: () => ({ current: null }), useLayoutEffect() {},
        getTransformedToppingBox,
    });
    const props = { id: "birthday_topper1", asset: "birthday_topper1", selected: true,
        placement: {}, surface: { minX: -1, maxX: 1, minZ: -1, maxZ: 1, meshes: [] } };
    const tree = Decoration(props);
    const [model, gizmo] = tree.props.children;
    model.props.onPointerDown({ button: 0, stopPropagation() {} });
    assert.deepEqual(selected, [props.id]);
    assert.equal(gizmo.type, "DecorationTransform");
    assert.equal(gizmo.props.root, model.props.ref);
    assert.equal(gizmo.props.id, props.id);
    for (const extra of [{ selected: false }, { readOnly: true }]) {
        const hidden = Decoration({ ...props, ...extra });
        assert.equal(hidden.props.children[1], false);
    }
});

test("TransformControls only allows horizontal movement and upright rotation", async () => {
    const source = readFileSync(new URL("../src/components/cake/DecorationTransform.jsx", import.meta.url), "utf8")
        .replace(/^import .+;\r?$/gm, "").replace("export default ", "");
    const { code } = await transformWithOxc(source, "DecorationTransform.jsx", { jsx: { runtime: "classic" } });
    for (const mode of ["translate", "rotate", "scale"]) {
        const { props } = runInNewContext(`${code}\n;DecorationTransform({});`, {
            React: { createElement: (type, props) => ({ type, props }) }, TransformControls: "TransformControls",
            useThree: () => ({ gl: {} }), useRef: () => ({}), useLayoutEffect() {},
            useCustomization: () => ({ transformMode: mode }), createPortal: child => child,
        });
        const rotate = mode === "rotate";
        assert.equal(props.mode, rotate ? "rotate" : "translate");
        assert.equal(props.size, 1.2);
        assert.deepEqual([props.showX, props.showY, props.showZ], [!rotate, rotate, !rotate]);
    }
});
