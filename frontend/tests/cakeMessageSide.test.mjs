import test from "node:test";
import assert from "node:assert/strict";
import { BoxGeometry, CylinderGeometry, Group, Matrix4, Mesh, Ray, Vector3 } from "three";
import { normalizeCakeMessageLayout } from "../src/utils/cakeMessage.js";
import { readSurface } from "../src/utils/toppingDragController.js";
import { fitCakeSideGeometry, getCakeMessageWalls, placeCakeSideMessage, projectCakeSideDrag, SIDE_MESSAGE_OFFSET } from "../src/utils/cakeMessageSide.js";

test("side placement survives normalization, edits and saved-layout restoration", () => {
    const layout = normalizeCakeMessageLayout({ surface: "side", tier: 3, face: "right", angle: 1.2, sideX: 0.6, sideY: 1.7 });
    assert.deepEqual(normalizeCakeMessageLayout(JSON.parse(JSON.stringify(layout))), layout);
    const edited = normalizeCakeMessageLayout({ ...layout, textSize: 150 });
    for (const key of ["surface", "tier", "face", "angle", "sideX", "sideY"]) assert.equal(edited[key], layout[key]);
    const invalid = normalizeCakeMessageLayout({ surface: "side", tier: 99, angle: Infinity, face: "invalid", sideX: 7 });
    assert.equal(invalid.tier, 3);
    assert.equal(invalid.angle, 0);
    assert.equal(invalid.face, "front");
    assert.equal(invalid.sideX, 1);
});

test("changing text width keeps a rectangular message at its dragged horizontal position", () => {
    const wall = { minX: -1, maxX: 1, minZ: -1, maxZ: 1, minY: 0, maxY: 1, center: new Vector3(), round: false };
    const settings = normalizeCakeMessageLayout({ surface: "side", sideX: 0.2, sideY: 0.5 });
    const small = new BoxGeometry(0.4, 0.2, 0.01), large = new BoxGeometry(0.8, 0.2, 0.01);
    small.computeBoundingBox();
    large.computeBoundingBox();
    assert.deepEqual(placeCakeSideMessage(wall, small.boundingBox, settings).position,
        placeCakeSideMessage(wall, large.boundingBox, settings).position);
    small.dispose();
    large.dispose();
});

for (const round of [true, false]) {
    test(`side text fits all ${round ? "round" : "rectangular"} tier walls and respects vertical limits`, () => {
        for (let count = 1; count <= 4; count++) {
            const parent = new Group(), scene = new Group();
            parent.add(scene);
            scene.rotation.y = Math.PI;
            scene.scale.setScalar(0.9);
            scene.position.y = -0.95;
            for (let i = 0; i < count; i++) {
                const radius = 1 - i * 0.15;
                const mesh = new Mesh(round ? new CylinderGeometry(radius, radius, 0.6, 64) : new BoxGeometry(radius * 2, 0.6, radius * 2));
                mesh.position.y = 0.3 + i * 0.6;
                mesh.userData.cakeBaseShape = round ? "round" : "rectangle";
                scene.add(mesh);
            }
            const walls = getCakeMessageWalls(readSurface(scene, parent, round, count), parent);
            assert.equal(walls.length, count);
            for (const wall of walls) for (const face of ["front", "right", "back", "left"]) {
                const geometry = new BoxGeometry(3, 0.9, 0.01, 64);
                const box = fitCakeSideGeometry(geometry, wall, face, 1.2);
                const original = geometry.attributes.position.array.slice();
                fitCakeSideGeometry(geometry, wall, face, 1.2);
                assert.deepEqual(geometry.attributes.position.array, original);
                for (const sideY of [-100, 100, null]) {
                    const settings = normalizeCakeMessageLayout({ surface: "side", angle: 0.7, face, sideX: 1, sideY });
                    const placement = placeCakeSideMessage(wall, box, settings);
                    const transform = new Matrix4().makeRotationY(placement.angle).setPosition(placement.position);
                    const positions = geometry.attributes.position;
                    for (let i = 0; i < positions.count; i++) {
                        const p = new Vector3().fromBufferAttribute(positions, i).applyMatrix4(transform);
                        assert.ok(p.y >= wall.minY - 1e-6 && p.y <= wall.maxY + 1e-6);
                        if (round) assert.ok(Math.hypot(p.x - wall.center.x, p.z - wall.center.z) >= wall.radius + SIDE_MESSAGE_OFFSET - 1e-6);
                        else {
                            const direction = new Vector3(Math.sin(placement.angle), 0, Math.cos(placement.angle));
                            assert.ok(p.clone().sub(placement.position).dot(direction) >= -1e-6);
                            if (face === "front" || face === "back") assert.ok(p.x >= wall.minX && p.x <= wall.maxX);
                            else assert.ok(p.z >= wall.minZ && p.z <= wall.maxZ);
                        }
                    }
                    const normal = new Vector3(Math.sin(placement.angle), 0, Math.cos(placement.angle));
                    const ray = new Ray(placement.position.clone().addScaledVector(normal, 3), normal.negate());
                    const start = projectCakeSideDrag(ray, wall, placement);
                    assert.ok(Math.abs(start.y - placement.position.y) < 1e-6);
                    const tangent = new Vector3(Math.cos(placement.angle), 0, -Math.sin(placement.angle));
                    const end = placement.position.clone().addScaledVector(tangent, 2);
                    ray.lookAt(end);
                    const moved = projectCakeSideDrag(ray, wall, placement);
                    assert.ok(Math.abs(moved.y - start.y) < 1e-6);
                    assert.ok(Math.abs(moved.horizontal - start.horizontal - (round ? 2 / (wall.radius + SIDE_MESSAGE_OFFSET) : 2)) < 1e-6);
                }
                geometry.dispose();
            }
            scene.traverse(mesh => mesh.geometry?.dispose());
        }
    });
}
