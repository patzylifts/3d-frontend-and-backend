import { Matrix4, Vector3 } from "three";

const profiles = new WeakMap();

// The exported heart is rotated. Trace its cap triangles in cake coordinates,
// keeping the notch that the general convex topping outline bridges.
export function heartCap(surface) {
    if (profiles.has(surface)) return profiles.get(surface);
    const { minX, maxX, stakeFaces } = surface;
    const step = (maxX - minX) / 192;
    const columns = Array.from({ length: 193 }, (_, i) => ({
        x: minX + step * i, back: Infinity, front: -Infinity,
    }));
    function edge(a, b) {
        if (b.x < a.x) return edge(b, a);
        if (a.x === b.x) return;
        const start = Math.max(0, Math.ceil((a.x - minX) / step));
        for (let i = start; i < columns.length && columns[i].x <= b.x; i++) {
            const col = columns[i];
            const z = a.z + (b.z - a.z) * (col.x - a.x) / (b.x - a.x);
            col.back = Math.min(col.back, z);
            col.front = Math.max(col.front, z);
        }
    }
    if (stakeFaces) {
        for (const { a, b, c } of stakeFaces) {
            edge(a, b);
            edge(b, c);
            edge(c, a);
        }
    } else {
        // The raised cream surface replaces the cap and has no stake faces.
        const { index, attributes: { position } } = surface.cream.geometry;
        const a = new Vector3(), b = new Vector3();
        for (let i = 0; i < index.count; i++) {
            const next = i % 3 === 2 ? i - 2 : i + 1;
            edge(a.fromBufferAttribute(position, index.getX(i)), b.fromBufferAttribute(position, index.getX(next)));
        }
    }
    const profile = { columns, step };
    profiles.set(surface, profile);
    return profile;
}

const usable = new WeakMap();
export function heartMessageCap(surface, scene, parent) {
    if (usable.has(surface)) return usable.get(surface);
    const { columns, step } = heartCap(surface);
    const icing = scene.getObjectByName("icing_heart");
    if (!icing?.visible) return heartCap(surface);
    const inset = columns.map(col => ({ ...col }));
    const inverse = parent.matrixWorld.clone().invert();
    const point = new Vector3();
    icing.traverseVisible(mesh => {
        if (!mesh.isMesh) return;
        const matrix = new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
        for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
            mesh.getVertexPosition(i, point).applyMatrix4(matrix);
            if (point.y < surface.topY) continue;
            const j = Math.round((point.x - surface.minX) / step);
            const col = inset[j];
            if (!col) continue;
            if (point.z < (columns[j].back + columns[j].front) / 2) col.back = Math.max(col.back, point.z);
            else col.front = Math.min(col.front, point.z);
        }
    });
    const profile = { columns: inset, step };
    usable.set(surface, profile);
    return profile;
}

// Intersect the allowed Z ranges across the full padded width, including
// both ends and the intervening cleft. Cache the result for pointer moves.
const limits = new WeakMap();
export function heartLimits(box, surface, scale = 1) {
    const { columns, step } = surface.heart;
    const cached = limits.get(box);
    if (scale === 1 && cached?.columns === columns) return cached.ranges;
    const pad = step * 4;
    const left = Math.ceil((-box.min.x * scale + pad) / step);
    const right = Math.ceil((box.max.x * scale + pad) / step);
    const ranges = [];
    for (let i = left; i < columns.length - right; i++) {
        let min = -Infinity, max = Infinity;
        for (let j = i - left; j <= i + right; j++) {
            min = Math.max(min, columns[j].back);
            max = Math.min(max, columns[j].front);
        }
        min += pad - box.min.z * scale;
        max -= pad + box.max.z * scale;
        if (min <= max) ranges.push({ x: columns[i].x, min, max });
    }
    if (scale === 1) limits.set(box, { columns, ranges });
    return ranges;
}

export function clampHeart(target, box, surface, ranges = heartLimits(box, surface)) {
    let best = Infinity, x, z;
    const half = surface.heart.step / 2;
    for (const range of ranges) {
        const u = Math.max(range.x - half, Math.min(range.x + half, target.x));
        const v = Math.max(range.min, Math.min(range.max, target.z));
        const d = (u - target.x) ** 2 + (v - target.z) ** 2;
        if (d < best) {
            best = d;
            x = u;
            z = v;
            if (!d) break;
        }
    }
    return best < Infinity ? target.set(x, target.y, z) : null;
}
