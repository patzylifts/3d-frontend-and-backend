import { Box3, BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import { readSurface } from "../../utils/toppingDragController.js";

const quarter = Math.PI / 2;
const columns = 12;

// Sweep the same cross sections around a cylinder or the GLB's rounded square.
function perimeter(bounds, round) {
    const { x, z } = bounds.getCenter(new Vector3());
    const radius = (bounds.max.x - bounds.min.x) / 2;
    const corner = round ? radius : radius * 0.116;
    const flat = radius - corner;
    const side = flat * 2 + quarter * corner;
    return {
        length: side * 4,
        point(s, offset) {
            const face = Math.floor(s / side);
            const u = s - face * side;
            const theta = Math.max(0, u - flat * 2) / corner;
            const a = Math.min(flat, u - flat) + (corner + offset) * Math.sin(theta);
            const b = flat + (corner + offset) * Math.cos(theta);
            const cos = Math.cos(face * quarter), sin = Math.sin(face * quarter);
            return [x + cos * a + sin * b, z + cos * b - sin * a];
        },
    };
}

function addTier(positions, indices, bounds, round, top, height, level) {
    const rim = perimeter(bounds, round);
    const count = Math.round(rim.length / (height * 0.405));
    const pitch = rim.length / count;
    const center = bounds.getCenter(new Vector3());
    const cap = positions.length / 3;
    positions.push(center.x, top, center.z);
    // Keep the pattern stable through color changes and camera movement.
    const phase = level * 2.37;
    const split = i => pitch * (i + 0.18 * level + 0.105 * Math.sin(Math.PI * 2 * i * 5 / count + phase));
    const seams = Array.from({ length: count }, () => []);
    for (let i = 0; i < count; i++) {
        const start = split(i), end = split(i + 1);
        const mid = (start + end) / 2;
        const span = (end - start) / 2;
        const width = height * (0.032 + 0.004 * Math.sin(4.31 * i + phase));
        const length = height * (0.395 + 0.41 * ((0.31 + i * 0.618 + level * 0.39) % 1));
        const pool = height * 0.14;
        const neck = height * 0.285;
        let previous;
        let bandRow = 0;
        function row(depth, half, thickness, edge, ripple = 0) {
            const band = half === span;
            const current = [];
            for (let j = 0; j <= columns; j++) {
                const angle = (2 * j / columns - 1) * quarter;
                const s = mid + half * Math.sin(angle);
                const t = 2 * Math.PI * s / rim.length;
                const wave = Math.sin(7 * t + phase) + 0.48 * Math.sin(13 * t);
                const y = depth + ripple * wave * height;
                const dome = Math.cos(angle);
                const offset = band && depth < pool
                    ? edge + thickness * dome ** 2 + height * 0.004 * (Math.sin(11 * t) + Math.cos(17 * t + phase))
                    : edge + thickness * dome;
                const [x, z] = rim.point(s, offset);
                // Share the edges of neighboring strips so gloss crosses the joins.
                const seam = band && (j === 0 || j === columns) ? seams[j ? (i + 1) % count : i] : null;
                let v = seam?.[bandRow];
                if (v === undefined) {
                    v = positions.length / 3;
                    positions.push(x, top - y, z);
                    if (seam) seam[bandRow] = v;
                }
                current.push(v);
                if (!j) continue;
                if (!previous) indices.push(cap, current[j - 1], v);
                else indices.push(previous[j - 1], current[j - 1], v, previous[j - 1], v, previous[j]);
            }
            previous = current;
            bandRow++;
        }

        // Roll the flat cap over the rim, then round the underside of the pool.
        const lip = height * (round ? 0.048 : 0.085);
        const film = height * 0.023;
        row(0, span, 0, film - lip - 0.04);
        for (let j = 0; j <= 5; j++) {
            const a = j * quarter / 5;
            row(lip * (1 - Math.cos(a)), span, width * 0.18 * Math.sin(a),
                film - lip * (1 - Math.sin(a)), 0.004 + 0.006 * Math.sin(a));
        }
        row(pool - film, span, width * 0.26, film, 0.022);
        row(pool - film * 0.3, span, width * 0.53, film * 0.61, 0.022);
        row(pool, span, width * 1.04, -0.002, 0.022);

        // Quarter ellipses leave smooth arches between adjacent streams.
        for (let j = 1; j <= 7; j++) {
            const a = j * quarter / 7;
            row(pool + (neck - pool) * (1 - Math.cos(a)),
                span + (width - span) * Math.sin(a), width, -0.002, 0.022 * Math.cos(a));
        }
        const bead = width * 1.2;
        row((neck + length - bead * 2) / 2, width * 0.92, width * 0.93, -0.002);
        row(length - bead * 2, width * 0.92, width, -0.002);
        row(length - bead * 1.46, width * 1.1, width * 1.18, -0.002);
        for (let j = 0; j < 5; j++) {
            const a = j * quarter / 5;
            const r = bead * Math.cos(a);
            row(length - bead * (1 - Math.sin(a)), r, r * 1.1, -0.002);
        }
        const tip = positions.length / 3;
        const [x, z] = rim.point(mid, -0.002);
        positions.push(x, top - length, z);
        for (let j = 1; j <= columns; j++) indices.push(previous[j - 1], tip, previous[j]);
    }
}

export function createDripGeometry(scene, round, tierCount) {
    const surface = readSurface(scene, scene, round, tierCount);
    const tiers = surface.ledges.tiers ?? [surface];
    const body = new Box3();
    const inverse = scene.matrixWorld.clone().invert();
    for (const mesh of surface.meshes) {
        const matrix = inverse.clone().multiply(mesh.matrixWorld);
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        body.union(mesh.geometry.boundingBox.clone().applyMatrix4(matrix));
    }
    const positions = [], indices = [];
    for (const [i, tier] of tiers.entries()) {
        const bottom = tiers[i + 1]?.topY ?? body.min.y;
        // The flat part of a rectangular cap stops short of its beveled wall.
        const wall = round ? tier : tiers[i + 1]?.upperWall;
        const bounds = wall ? new Box3(new Vector3(wall.minX, bottom, wall.minZ),
            new Vector3(wall.maxX, tier.topY, wall.maxZ)) : body;
        const height = tier.topY - bottom;
        addTier(positions, indices, bounds, round, tier.topY + height * 0.022, height, i);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    const uv = [];
    for (let i = 0; i < positions.length; i += 3) {
        uv.push(positions[i] * 0.15, (positions[i + 2] + positions[i + 1]) * 0.15);
    }
    geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}
