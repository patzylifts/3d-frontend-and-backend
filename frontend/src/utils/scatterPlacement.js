import { Box3, BufferGeometry, Float32BufferAttribute, Group, Matrix4, Mesh, Vector3 } from "three";

const gap = 0.001;
const piecesByScene = new WeakMap();

// Keep the imported colors and shapes, but seat each disconnected piece separately.
function readPieces(scene) {
    if (piecesByScene.has(scene)) return piecesByScene.get(scene);
    scene.updateWorldMatrix(true, true);
    const pieces = [];
    scene.traverse((mesh) => {
        if (!mesh.isMesh) return;
        const geometry = mesh.geometry;
        const positions = geometry.attributes.position;
        const parents = Array.from({ length: positions.count }, (_, i) => i);
        const find = (i) => {
            while (parents[i] !== i) { parents[i] = parents[parents[i]]; i = parents[i]; }
            return i;
        };
        const join = (a, b) => { parents[find(a)] = find(b); };
        const vertices = new Map();
        const point = new Vector3();
        for (let i = 0; i < positions.count; i++) {
            point.fromBufferAttribute(positions, i);
            const key = point.toArray().map((v) => v.toFixed(5)).join(":");
            if (vertices.has(key)) join(i, vertices.get(key));
            else vertices.set(key, i);
        }
        const index = geometry.index;
        const count = index?.count ?? positions.count;
        const at = (i) => index ? index.getX(i) : i;
        for (let i = 0; i < count; i += 3) {
            join(at(i), at(i + 1));
            join(at(i), at(i + 2));
        }
        const components = new Map();
        for (let i = 0; i < count; i++) {
            const root = find(at(i));
            if (!components.has(root)) components.set(root, []);
            components.get(root).push(at(i));
        }
        const transformed = geometry.clone().applyMatrix4(mesh.matrixWorld);
        for (const indices of components.values()) {
            if (mesh.matrixWorld.determinant() < 0) {
                for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
            }
            const points = indices.map((i) => new Vector3().fromBufferAttribute(transformed.attributes.position, i));
            const bounds = new Box3().setFromPoints(points);
            pieces.push({ geometry: transformed, indices, bounds, material: mesh.material });
        }
    });
    piecesByScene.set(scene, pieces);
    return pieces;
}

// Sample upward cap triangles in cake coordinates, including the heart's cleft.
export function buildSurfaceScatter(scene, surface, id, cakeGroup) {
    const pieces = readPieces(scene);
    const result = new Group();
    const tiers = surface.ledges?.tiers || [surface];
    cakeGroup.updateWorldMatrix(true, true);
    const inverse = cakeGroup.matrixWorld.clone().invert();
    const caps = [];
    const edge = new Vector3(), normal = new Vector3();
    for (const mesh of surface.meshes) {
        const matrix = new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld);
        const winding = Math.sign(matrix.determinant());
        const geometry = mesh.geometry;
        const at = (i) => new Vector3().fromBufferAttribute(geometry.attributes.position,
            geometry.index ? geometry.index.getX(i) : i).applyMatrix4(matrix);
        const count = geometry.index?.count ?? geometry.attributes.position.count;
        for (let i = 0; i < count; i += 3) {
            const a = at(i), b = at(i + 1), c = at(i + 2);
            normal.subVectors(b, a).cross(edge.subVectors(c, a));
            // Include bevels so a lower cap cannot be sampled through an upper wall.
            if (normal.y * winding <= 1e-10) continue;
            caps.push({ a, b, c, denominator: (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z), minX: Math.min(a.x, b.x, c.x),
                maxX: Math.max(a.x, b.x, c.x), minZ: Math.min(a.z, b.z, c.z), maxZ: Math.max(a.z, b.z, c.z) });
        }
    }
    // Index cap triangles once; each piece only samples its small surface cell.
    const minX = Math.min(...tiers.map((tier) => tier.minX));
    const minZ = Math.min(...tiers.map((tier) => tier.minZ));
    const spanX = Math.max(...tiers.map((tier) => tier.maxX)) - minX;
    const spanZ = Math.max(...tiers.map((tier) => tier.maxZ)) - minZ;
    const cellX = (x) => Math.max(0, Math.min(31, Math.floor(32 * (x - minX) / spanX)));
    const cellZ = (z) => Math.max(0, Math.min(31, Math.floor(32 * (z - minZ) / spanZ)));
    const cells = Array.from({ length: 1024 }, () => []);
    for (const cap of caps) {
        for (let x = cellX(cap.minX); x <= cellX(cap.maxX); x++) {
            for (let z = cellZ(cap.minZ); z <= cellZ(cap.maxZ); z++) cells[x + z * 32].push(cap);
        }
    }
    const sample = new Vector3();
    function height(x, z) {
        let y = -Infinity;
        for (const cap of cells[cellX(x) + cellZ(z) * 32]) {
            if (x < cap.minX || x > cap.maxX || z < cap.minZ || z > cap.maxZ) continue;
            const { a, b, c, denominator } = cap;
            const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / denominator;
            const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / denominator;
            const w = 1 - u - v;
            if (u >= -1e-7 && v >= -1e-7 && w >= -1e-7) {
                y = Math.max(y, u * a.y + v * b.y + w * c.y);
            }
        }
        return y;
    }
    const batches = new Map();
    function seat(piece, x, z, scale, tier) {
        const center = piece.bounds.getCenter(new Vector3());
        const y = height(x, z);
        if (!Number.isFinite(y) || Math.abs(y - tier.topY) > 0.08) return;
        // Keep the entire piece on the exposed cap, including narrow lower ledges.
        for (const px of [piece.bounds.min.x, piece.bounds.max.x]) {
            for (const pz of [piece.bounds.min.z, piece.bounds.max.z]) {
                const edgeY = height(x + (px - center.x) * scale, z + (pz - center.z) * scale);
                if (!Number.isFinite(edgeY) || Math.abs(edgeY - y) > 0.02) return;
            }
        }
        const attributes = piece.geometry.attributes;
        let baseY = -Infinity;
        // Raise by the exact support height under the transformed vertices.
        // A single group-wide minimum would sink pieces into uneven frosting.
        for (const i of new Set(piece.indices)) {
            sample.fromBufferAttribute(attributes.position, i);
            const support = height(x + (sample.x - center.x) * scale, z + (sample.z - center.z) * scale);
            if (!Number.isFinite(support) || Math.abs(support - y) > 0.02) return;
            baseY = Math.max(baseY, support - (sample.y - piece.bounds.min.y) * scale);
        }
        if (!batches.has(piece.material)) batches.set(piece.material, { position: [], normal: [], uv: [] });
        const batch = batches.get(piece.material);
        for (const i of piece.indices) {
            sample.fromBufferAttribute(attributes.position, i);
            batch.position.push(x + (sample.x - center.x) * scale,
                baseY + gap + (sample.y - piece.bounds.min.y) * scale, z + (sample.z - center.z) * scale);
            if (attributes.normal) batch.normal.push(attributes.normal.getX(i), attributes.normal.getY(i), attributes.normal.getZ(i));
            if (attributes.uv) batch.uv.push(attributes.uv.getX(i), attributes.uv.getY(i));
        }
    }
    if (id === "nuts") {
        const bounds = new Box3();
        pieces.forEach((piece) => bounds.union(piece.bounds));
        const center = bounds.getCenter(new Vector3());
        const size = bounds.getSize(new Vector3());
        const width = Math.min(surface.maxX - surface.minX, surface.maxZ - surface.minZ);
        const scale = width * 0.35 / Math.max(size.x, size.z);
        for (const piece of pieces) {
            const point = piece.bounds.getCenter(new Vector3());
            seat(piece, (surface.minX + surface.maxX) / 2 + (point.x - center.x) * scale,
                (surface.minZ + surface.maxZ) / 2 + (point.z - center.z) * scale, scale, surface);
        }
    } else {
        const bounds = new Box3();
        pieces.forEach((piece) => bounds.union(piece.bounds));
        const center = bounds.getCenter(new Vector3());
        const size = bounds.getSize(new Vector3());
        for (const tier of tiers) {
            const sizeX = tier.maxX - tier.minX, sizeZ = tier.maxZ - tier.minZ;
            const scale = Math.min(sizeX, sizeZ) / Math.max(size.x, size.z);
            for (const piece of pieces) {
                // Retain every original sprinkle, its color, angle, and authored
                // scatter position. Adapt the round source footprint to each cap.
                const point = piece.bounds.getCenter(new Vector3());
                let u = 2 * (point.x - center.x) / size.x;
                let v = 2 * (point.z - center.z) / size.z;
                if (!tier.round) {
                    // Inverse concentric disk mapping fills a rectangular top
                    // evenly, without stretching the individual sprinkle shapes.
                    const radius = Math.hypot(u, v);
                    let angle = Math.atan2(v, u);
                    if (angle < -Math.PI / 4) angle += 2 * Math.PI;
                    if (angle < Math.PI / 4) { u = radius; v = angle * radius * 4 / Math.PI; }
                    else if (angle < 3 * Math.PI / 4) { v = radius; u = -(angle - Math.PI / 2) * radius * 4 / Math.PI; }
                    else if (angle < 5 * Math.PI / 4) { u = -radius; v = -(angle - Math.PI) * radius * 4 / Math.PI; }
                    else { v = -radius; u = (angle - 3 * Math.PI / 2) * radius * 4 / Math.PI; }
                }
                seat(piece, (tier.minX + tier.maxX) / 2 + u * sizeX / 2,
                    (tier.minZ + tier.maxZ) / 2 + v * sizeZ / 2, scale, tier);
            }
        }
    }
    for (const [material, batch] of batches) {
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(batch.position, 3));
        if (batch.normal.length) geometry.setAttribute("normal", new Float32BufferAttribute(batch.normal, 3));
        else geometry.computeVertexNormals();
        if (batch.uv.length) geometry.setAttribute("uv", new Float32BufferAttribute(batch.uv, 2));
        const mesh = new Mesh(geometry, material);
        mesh.castShadow = mesh.receiveShadow = true;
        result.add(mesh);
    }
    return result;
}
