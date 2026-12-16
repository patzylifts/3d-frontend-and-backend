import { Box3, Matrix4, Plane, Vector3 } from "three";

export const SIDE_MESSAGE_OFFSET = 0.02;
const edge = 0.045;
const originals = new WeakMap();
const angles = { front: 0, right: Math.PI / 2, back: Math.PI, left: -Math.PI / 2 };

export function getCakeMessageWalls(caps, parent) {
    const { round } = caps;
    const inverse = parent.matrixWorld.clone().invert();
    const points = [];
    const dripHeights = [];
    const vertex = new Vector3();
    for (const mesh of caps.meshes) {
        const transform = new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
        for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
            mesh.getVertexPosition(i, vertex).applyMatrix4(transform);
            if (mesh.userData.cakeDrip) dripHeights.push(vertex.y);
            else points.push(vertex.clone());
        }
    }
    const bounds = new Box3().setFromPoints(points);
    return [...(caps.ledges?.tiers || [caps])].reverse().map((cap, index, tiers) => {
        const minY = index ? tiers[index - 1].topY : bounds.min.y;
        const height = cap.topY - minY;
        // Sparse models store wall vertices near the bevels, outside the middle half.
        const middle = points.filter(p => p.y > minY + height * 0.1 && p.y < cap.topY - height * 0.1);
        const wall = middle.length ? new Box3().setFromPoints(middle) :
            new Box3(new Vector3(cap.minX, minY, cap.minZ), new Vector3(cap.maxX, cap.topY, cap.maxZ));
        const center = wall.getCenter(new Vector3());
        // Keep the lettering on bare frosting below any overhanging drip.
        const dripBottom = dripHeights.reduce((bottom, y) =>
            y > minY + edge && y < bottom ? y : bottom, cap.topY);
        return {
            minX: wall.min.x, maxX: wall.max.x, minZ: wall.min.z, maxZ: wall.max.z,
            minY: minY + edge, maxY: Math.min(cap.topY - edge, dripBottom - 0.01), center, round,
            radius: middle.length ? middle.reduce((radius, p) =>
                Math.max(radius, Math.hypot(p.x - center.x, p.z - center.z)), 0) :
                Math.max(wall.max.x - wall.min.x, wall.max.z - wall.min.z) / 2,
        };
    });
}

export function fitCakeSideGeometry(geometry, wall, face, maxWidth) {
    const positions = geometry.attributes.position;
    if (!originals.has(geometry)) originals.set(geometry, positions.array.slice());
    positions.array.set(originals.get(geometry));
    geometry.computeBoundingBox();
    geometry.center();
    const size = geometry.boundingBox.getSize(new Vector3());
    const span = wall.round ? wall.radius * Math.PI * 1.4 :
        face === "left" || face === "right" ? wall.maxZ - wall.minZ : wall.maxX - wall.minX;
    const scale = Math.min(1, Math.min(maxWidth, span - edge * 2) / size.x,
        (wall.maxY - wall.minY) / size.y);
    geometry.scale(scale, scale, 1);
    geometry.computeBoundingBox();
    // The back of the extrusion touches the offset surface.
    geometry.translate(0, 0, -geometry.boundingBox.min.z);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox.clone();
    if (wall.round) {
        const radius = wall.radius + SIDE_MESSAGE_OFFSET;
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
    const y = Math.max(wall.minY - box.min.y, Math.min(wall.maxY - box.max.y,
        settings.sideY ?? (wall.minY + wall.maxY) / 2));
    const distance = (wall.round ? wall.radius : sideFace ? (wall.maxX - wall.minX) / 2 :
        (wall.maxZ - wall.minZ) / 2) + SIDE_MESSAGE_OFFSET;
    const position = new Vector3(wall.center.x + Math.sin(angle) * distance + Math.cos(angle) * horizontal,
        y, wall.center.z + Math.cos(angle) * distance - Math.sin(angle) * horizontal);
    return { position, angle, horizontal };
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
