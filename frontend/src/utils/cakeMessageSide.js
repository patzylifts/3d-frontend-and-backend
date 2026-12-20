import { Box3, Matrix4, Plane, Vector3 } from "three";

export const SIDE_MESSAGE_OFFSET = 0.02;
const edge = 0.045;
const originals = new WeakMap();
const angles = { front: 0, right: Math.PI / 2, back: Math.PI, left: -Math.PI / 2 };

// The cascade and inscription share cake-group coordinates. Measure the actual
// pleats and instanced spheres once per rebuild, including the bends over ledges.
function waferEnvelope(paper, wall) {
    const spans = [];
    if (!paper) return spans;
    const { center, round, radius, maxZ } = wall;
    const project = (x, y, z) => {
        x -= center.x;
        z -= center.z;
        return { u: round ? Math.atan2(x, z) : x, y,
            depth: round ? Math.hypot(x, z) - radius : z + center.z - maxZ };
    };
    function add(left, right, bottom, top, depth) {
        if (depth > 0 && bottom <= wall.maxY && top >= wall.minY)
            spans.push({ left, right, bottom, top, depth });
    }
    const matrix = new Matrix4();
    for (const mesh of paper.children) {
        if (mesh.isInstancedMesh) {
            for (let i = 0; i < mesh.count; i++) {
                mesh.getMatrixAt(i, matrix);
                const m = matrix.elements, r = matrix.getMaxScaleOnAxis();
                const p = project(m[12], m[13], m[14]);
                const du = round ? Math.asin(r / (radius + p.depth)) : r;
                add(p.u - du, p.u + du, p.y - r, p.y + r, p.depth + r);
            }
        } else {
            const { attributes: { position }, index } = mesh.geometry;
            const points = Array.from({ length: position.count }, (_, i) =>
                project(position.getX(i), position.getY(i), position.getZ(i)));
            for (let i = 0; i < index.count; i += 3) {
                const a = points[index.getX(i)], b = points[index.getX(i + 1)], c = points[index.getX(i + 2)];
                add(Math.min(a.u, b.u, c.u), Math.max(a.u, b.u, c.u),
                    Math.min(a.y, b.y, c.y), Math.max(a.y, b.y, c.y), Math.max(a.depth, b.depth, c.depth));
            }
        }
    }
    return spans.sort((a, b) => b.depth - a.depth);
}

export function getCakeMessageWalls(caps, parent) {
    const { round } = caps;
    const inverse = parent.matrixWorld.clone().invert();
    const points = [];
    const drips = [];
    const vertex = new Vector3();
    for (const mesh of caps.meshes) {
        const transform = new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
        for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
            mesh.getVertexPosition(i, vertex).applyMatrix4(transform);
            (mesh.userData.cakeDrip ? drips : points).push(vertex.clone());
        }
    }
    const bounds = new Box3().setFromPoints(points);
    return [...(caps.ledges?.tiers || [caps])].reverse().map((cap, index, tiers) => {
        const minY = index ? tiers[index - 1].topY : bounds.min.y;
        const height = cap.topY - minY;
        // Sparse models store wall vertices near the bevels, outside the middle half.
        const middle = points.filter(p => p.y > minY + height * 0.1 &&
            p.y < cap.topY - (drips.length ? 0 : height * 0.1));
        const wall = middle.length ? new Box3().setFromPoints(middle) :
            new Box3(new Vector3(cap.minX, minY, cap.minZ), new Vector3(cap.maxX, cap.topY, cap.maxZ));
        const center = wall.getCenter(new Vector3());
        // Project the icing onto this wall once. The lowest overlapping sample limits each drag.
        const icing = [];
        for (const p of drips) {
            if (p.y <= minY + edge || p.y >= cap.topY - edge + 0.01) continue;
            const x = p.x - center.x, z = p.z - center.z;
            if (round) icing.push({ u: Math.atan2(x, z), y: p.y });
            else if (Math.abs(x) > Math.abs(z)) {
                icing.push({ face: x > 0 ? "right" : "left", u: x > 0 ? -z : z, y: p.y });
            } else icing.push({ face: z > 0 ? "front" : "back", u: z > 0 ? x : -x, y: p.y });
        }
        icing.sort((a, b) => a.y - b.y);
        const level = {
            minX: wall.min.x, maxX: wall.max.x, minZ: wall.min.z, maxZ: wall.max.z,
            minY: minY + edge, maxY: cap.topY - edge, center, round, icing,
            radius: middle.length ? middle.reduce((radius, p) =>
                Math.max(radius, Math.hypot(p.x - center.x, p.z - center.z)), 0) :
                Math.max(wall.max.x - wall.min.x, wall.max.z - wall.min.z) / 2,
        };
        level.wafer = waferEnvelope(parent.getObjectByName("Wafer Paper"), level);
        return level;
    });
}

export function fitCakeSideGeometry(geometry, wall, face, maxWidth, maxHeight = wall.maxY - wall.minY, lift = 0) {
    const positions = geometry.attributes.position;
    if (!originals.has(geometry)) originals.set(geometry, positions.array.slice());
    positions.array.set(originals.get(geometry));
    geometry.computeBoundingBox();
    geometry.center();
    const size = geometry.boundingBox.getSize(new Vector3());
    const span = wall.round ? wall.radius * Math.PI * 1.4 :
        face === "left" || face === "right" ? wall.maxZ - wall.minZ : wall.maxX - wall.minX;
    const scale = Math.min(1, Math.min(maxWidth, span - edge * 2) / size.x,
        maxHeight / size.y);
    geometry.scale(scale, scale, 1);
    geometry.computeBoundingBox();
    // The back of the extrusion touches the offset surface.
    geometry.translate(0, 0, -geometry.boundingBox.min.z);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox.clone();
    if (wall.round) {
        const radius = wall.radius + SIDE_MESSAGE_OFFSET + lift;
        for (let i = 0; i < positions.count; i++) {
            const angle = positions.getX(i) / radius;
            const r = radius + positions.getZ(i);
            positions.setXYZ(i, Math.sin(angle) * r, positions.getY(i), Math.cos(angle) * r - radius);
        }
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return box;
}

export function placeCakeSideMessage(wall, box, settings) {
    const angle = wall.round ? settings.angle : angles[settings.face] ?? 0;
    const sideFace = settings.face === "left" || settings.face === "right";
    const span = sideFace ? wall.maxZ - wall.minZ : wall.maxX - wall.minX;
    const travel = Math.max(0, (span - (box.max.x - box.min.x)) / 2 - edge);
    const horizontal = wall.round ? 0 : Math.max(-travel, Math.min(travel, settings.sideX));
    const distance = (wall.round ? wall.radius : sideFace ? (wall.maxX - wall.minX) / 2 :
        (wall.maxZ - wall.minZ) / 2) + SIDE_MESSAGE_OFFSET;
    // The unwrapped Box3 width measures arc length, including across the back seam.
    const halfWidth = (box.max.x - box.min.x) / 2 + 0.01;
    const halfAngle = halfWidth / distance;
    const turn = 2 * Math.PI;
    const drip = wall.icing?.find(({ u, face }) => {
        if (!wall.round) return face === settings.face && Math.abs(u - horizontal) <= halfWidth;
        const delta = u - angle;
        return Math.abs(delta - turn * Math.round(delta / turn)) <= halfAngle;
    });
    const ceiling = drip ? drip.y - 0.01 : wall.maxY;
    const y = Math.max(wall.minY - box.min.y, Math.min(ceiling - box.max.y,
        settings.sideY ?? (wall.minY + ceiling) / 2));
    // Lift the entire inscription together so a stroke crossing a fold stays continuous.
    let lift = 0;
    if (wall.wafer?.length && (wall.round || settings.face === "front")) {
        const u = wall.round ? angle - turn * Math.round(angle / turn) : horizontal;
        const half = wall.round ? halfAngle : halfWidth;
        for (const span of wall.wafer) {
            if (span.depth <= lift) break;
            const dx = Math.max(0, span.left - u - half, u - half - span.right) * (wall.round ? distance : 1);
            const dy = Math.max(0, span.bottom - y - box.max.y, y + box.min.y - span.top);
            // Ease down just outside the border so the text does not pop during a drag.
            lift = Math.max(lift, span.depth * (1 - Math.max(dx, dy) / 0.06));
        }
    }
    const position = new Vector3(wall.center.x + Math.sin(angle) * (distance + lift) + Math.cos(angle) * horizontal,
        y, wall.center.z + Math.cos(angle) * (distance + lift) - Math.sin(angle) * horizontal);
    return { position, angle, horizontal, lift, maxHeight: ceiling - wall.minY };
}

export function projectCakeSideDrag(ray, wall, placement) {
    // Unroll the cylinder onto one vertical plane so dragging continues past its silhouette.
    const normal = wall.round ? ray.origin.clone().sub(wall.center).setY(0).normalize() :
        new Vector3(Math.sin(placement.angle), 0, Math.cos(placement.angle));
    const plane = new Plane().setFromNormalAndCoplanarPoint(normal, placement.position);
    const hit = ray.intersectPlane(plane, new Vector3());
    if (!hit) return null;
    const distance = hit.x * normal.z - hit.z * normal.x;
    return { y: hit.y, horizontal: wall.round ? distance / (wall.radius + SIDE_MESSAGE_OFFSET) : distance };
}
