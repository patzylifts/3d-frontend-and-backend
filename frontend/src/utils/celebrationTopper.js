import { Box3, Vector3 } from "three";
import { getCherryLedgePlanes } from "./toppingDragPlacement.js";

const signs = new Set(["birthday_topper1", "birthday_topper2", "wedding_topper",
    "happy_anniv_topper", "love_topper", "congrats_topper"]);
const up = new Vector3(0, 1, 0);
export const signGap = 0.02;

// The lettering is often off-center. Measure the bottom of the stake in the pivot's
// local coordinates, including both feet on the wedding model.
export function measureStake(item) {
    if (!signs.has(item.asset)) return null;
    const { root } = item;
    root.updateWorldMatrix(true, true);
    const inverse = root.matrixWorld.clone().invert();
    const feet = [];
    const vertex = new Vector3();
    root.traverse(child => {
        if (!child.isMesh) return;
        const matrix = inverse.clone().multiply(child.matrixWorld);
        for (let i = 0; i < child.geometry.attributes.position.count; i++) {
            child.getVertexPosition(i, vertex).applyMatrix4(matrix);
            if (vertex.y <= item.height * 0.08) feet.push(vertex.clone());
        }
    });
    if (!feet.length) return { offset: new Vector3(), halfX: 0, halfZ: 0, inset: item.margin };
    const base = new Box3().setFromPoints(feet);
    const half = base.getSize(new Vector3()).multiplyScalar(0.5);
    // Sample the lower corners as well as the tip so a sloping lip supports the whole base.
    const offset = base.getCenter(new Vector3()).setY(0);
    const contacts = [];
    for (const side of [-1, 1]) {
        const points = feet.filter(p => side * (p.x - offset.x) >= 0);
        contacts.push(points.reduce((a, b) => a.y < b.y ? a : b));
    }
    for (let i = 0; i < 8; i++) {
        const x = Math.cos(i * Math.PI / 4), z = Math.sin(i * Math.PI / 4);
        const score = p => x * p.x + z * p.z - p.y;
        const corner = feet.reduce((a, b) => score(a) > score(b) ? a : b);
        if (!contacts.includes(corner)) contacts.push(corner);
    }
    return { offset, halfX: half.x, halfZ: half.z, inset: 0.003, contacts };
}

// Walk equal distances in either direction, including around rectangular corners.
export function rimTarget(surface, fraction) {
    if (surface.round) {
        const angle = 130 * Math.PI / 180 + fraction * 2 * Math.PI;
        return new Vector3(Math.cos(angle), 0, Math.sin(angle));
    }
    const w = surface.maxX - surface.minX, d = surface.maxZ - surface.minZ;
    const length = 2 * (w + d);
    const s = (w * 0.225 + (1 + fraction) * length) % length;
    if (s < w) return new Vector3(s - w / 2, 0, -d / 2);
    if (s < w + d) return new Vector3(w / 2, 0, s - w - d / 2);
    if (s < 2 * w + d) return new Vector3(1.5 * w + d - s, 0, d / 2);
    return new Vector3(-w / 2, 0, length - s - d / 2);
}

// Shrink each edge of the measured cap by the rotated stake's extent on its normal.
export function clampStake(surface, center, stake, target, angle, perimeter = false) {
    const offset = stake.offset.clone().applyAxisAngle(up, angle);
    const delta = target.clone().add(offset).sub(center).setY(0);
    const cos = Math.cos(angle), sin = Math.sin(angle);
    let fraction = perimeter ? Infinity : 1;
    const planes = getCherryLedgePlanes(surface);
    for (let i = 0; i < planes.length; i++) {
        const { x, z, wall } = planes[i];
        const distance = x * delta.x + z * delta.z;
        if (distance <= 0) continue;
        const extent = Math.abs(x * cos - z * sin) * stake.halfX + Math.abs(x * sin + z * cos) * stake.halfZ;
        const limit = wall - x * center.x - z * center.z - extent - stake.inset;
        // Clamp rectangular faces independently so dragging past an edge still follows the pointer.
        if (!surface.round && !perimeter && i < 4) {
            const excess = Math.max(0, distance - limit);
            delta.x -= x * excess;
            delta.z -= z * excess;
        } else fraction = Math.min(fraction, limit / distance);
    }
    return delta.multiplyScalar(fraction).add(center).sub(offset);
}

// Swept separating axes for two upright boxes. With no motion this is the spawn check.
export function signCollision(a, start, yaw, b, origin, spin, motion, scaleA = 1, scaleB = 1) {
    const dx = start.x - origin.x, dz = start.z - origin.z;
    const c = Math.abs(Math.cos(yaw - spin)), s = Math.abs(Math.sin(yaw - spin));
    let entry = 0, exit = 1, normal;
    for (const first of [true, false]) {
        const angle = first ? yaw : spin;
        const x = Math.cos(angle), z = -Math.sin(angle);
        const box = first ? a : b, other = first ? b : a;
        const scale = first ? scaleA : scaleB, otherScale = first ? scaleB : scaleA;
        const rx = box.halfX * scale + (other.halfX * c + other.halfZ * s) * otherScale + signGap;
        const rz = box.halfZ * scale + (other.halfZ * c + other.halfX * s) * otherScale + signGap;
        if (!axis(x, z, rx) || !axis(-z, x, rz)) return null;
    }
    return { entry, normal };

    function axis(x, z, radius) {
        const distance = dx * x + dz * z;
        const speed = motion ? motion.x * x + motion.z * z : 0;
        if (Math.abs(speed) < 1e-9) return Math.abs(distance) < radius;
        const t1 = (-radius - distance) / speed, t2 = (radius - distance) / speed;
        const near = Math.min(t1, t2);
        if (near >= entry) {
            entry = near;
            normal = new Vector3(x, 0, z);
        }
        exit = Math.min(exit, Math.max(t1, t2));
        return entry < exit;
    }
}
