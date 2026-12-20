import { TessellateModifier } from "three/examples/jsm/modifiers/TessellateModifier.js";
import { waferContour } from "./waferContour.js";
import { Box3, Matrix4, Plane, Vector3 } from "three";

export const SIDE_MESSAGE_OFFSET = 0.02;
const edge = 0.045;
const clearance = wall => wall.depthAt ? 0.012 : SIDE_MESSAGE_OFFSET;
const originals = new WeakMap();
const angles = { front: 0, right: Math.PI / 2, back: Math.PI, left: -Math.PI / 2 };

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
        const paper = parent.getObjectByName("Wafer Paper");
        if (paper) {
            // Stay above the part of the waterfall that turns onto the next shelf.
            if (index) {
                const lower = tiers[index - 1];
                const step = (lower.maxZ - lower.minZ - wall.max.z + wall.min.z) / 2;
                level.minY += Math.max(0, Math.min(height * 0.26, step * 0.85));
            }
            let sample;
            level.depthAt = (u, y) => (sample ??= waferContour(paper, level))(u, y);
        }
        return level;
    });
}

export function fitCakeSideGeometry(geometry, wall, face, maxWidth, maxHeight = wall.maxY - wall.minY, placement) {
    if (wall.depthAt && !geometry.userData.waferSubdivided) {
        const fine = new TessellateModifier(0.014, 13).modify(geometry);
        geometry.copy(fine);
        fine.dispose();
        geometry.userData.waferSubdivided = true;
        originals.delete(geometry);
    }
    const positions = geometry.attributes.position;
    if (!originals.has(geometry)) {
        geometry.computeBoundingBox();
        originals.set(geometry, { vertices: positions.array.slice(), bounds: geometry.boundingBox.clone() });
    }
    // Always deform from the flat glyphs. Reuse their measured bounds while dragging.
    const { vertices, bounds } = originals.get(geometry);
    const center = bounds.getCenter(new Vector3());
    const size = bounds.getSize(new Vector3());
    const span = wall.round ? wall.radius * Math.PI * 1.4 :
        face === "left" || face === "right" ? wall.maxZ - wall.minZ : wall.maxX - wall.minX;
    const scale = Math.min(1, Math.min(maxWidth, span - edge * 2) / size.x, maxHeight / size.y);
    const halfWidth = size.x * scale / 2, halfHeight = size.y * scale / 2;
    const box = new Box3(new Vector3(-halfWidth, -halfHeight, 0), new Vector3(halfWidth, halfHeight, size.z));
    const radius = wall.radius + clearance(wall);
    for (let i = 0; i < positions.count; i++) {
        const x = (vertices[i * 3] - center.x) * scale;
        const y = (vertices[i * 3 + 1] - center.y) * scale;
        let z = vertices[i * 3 + 2] - bounds.min.z;
        const angle = wall.round ? x / radius : 0;
        if (placement && wall.depthAt) {
            const world = angle + placement.angle;
            const u = wall.round ? wall.radius * Math.atan2(Math.sin(world), Math.cos(world)) : x + placement.horizontal;
            z += wall.depthAt(u, placement.position.y + y);
        }
        if (wall.round) {
            positions.setXYZ(i, Math.sin(angle) * (radius + z), y, Math.cos(angle) * (radius + z) - radius);
        } else positions.setXYZ(i, x, y, z);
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
        (wall.maxZ - wall.minZ) / 2) + clearance(wall);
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
    const position = new Vector3(wall.center.x + Math.sin(angle) * distance + Math.cos(angle) * horizontal,
        y, wall.center.z + Math.cos(angle) * distance - Math.sin(angle) * horizontal);
    return { position, angle, horizontal, maxHeight: ceiling - wall.minY };
}

export function projectCakeSideDrag(ray, wall, placement) {
    // Unroll the cylinder onto one vertical plane so dragging continues past its silhouette.
    const normal = wall.round ? ray.origin.clone().sub(wall.center).setY(0).normalize() :
        new Vector3(Math.sin(placement.angle), 0, Math.cos(placement.angle));
    const plane = new Plane().setFromNormalAndCoplanarPoint(normal, placement.position);
    const hit = ray.intersectPlane(plane, new Vector3());
    if (!hit) return null;
    const distance = hit.x * normal.z - hit.z * normal.x;
    return { y: hit.y, horizontal: wall.round ? distance / (wall.radius + clearance(wall)) : distance };
}
