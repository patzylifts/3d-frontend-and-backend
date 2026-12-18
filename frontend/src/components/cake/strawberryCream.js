import * as THREE from "three";

// Trace the exposed cap, including the heart's concave notch and the rounded
// corners of the rectangle. The convex outline used for dragging loses both.
function capRim(surface, center) {
    const count = 192;
    const rim = [];
    for (let i = 0; i < count; i++) {
        const angle = i * Math.PI * 2 / count;
        const dx = Math.cos(angle), dz = Math.sin(angle);
        let radius = 0, y = surface.topY;
        function intersect(a, b) {
            const p = (a.x - center.x) * dz - (a.z - center.z) * dx;
            const q = (b.x - center.x) * dz - (b.z - center.z) * dx;
            if ((p > 0) === (q > 0)) return;
            const t = p / (p - q);
            const distance = (a.x - center.x + t * (b.x - a.x)) * dx +
                (a.z - center.z + t * (b.z - a.z)) * dz;
            if (distance > radius) {
                radius = distance;
                y = THREE.MathUtils.lerp(a.y, b.y, t);
            }
        }
        for (const { a, b, c } of surface.stakeFaces) {
            intersect(a, b);
            intersect(b, c);
            intersect(c, a);
        }
        rim.push(new THREE.Vector3(center.x + radius * dx, y, center.z + radius * dz));
    }
    return rim;
}

function creamMesh(center, rim, width, fruit) {
    const positions = [], indices = [], colors = [];
    const rows = 44;
    for (let row = 0; row <= rows; row++) {
        const t = row / rows;
        rim.forEach((edge, i) => {
            const x = THREE.MathUtils.lerp(center.x, edge.x, t);
            const z = THREE.MathUtils.lerp(center.z, edge.z, t);
            const u = (x - center.x) / width, v = (z - center.z) / width;
            const folds = Math.sin(42 * u + 3 * Math.sin(22 * v)) * Math.cos(36 * v + 2 * Math.sin(21 * u));
            const y = center.y + width * (0.004 * folds + 0.001 * Math.sin(65 * (u + v)) - 0.009 * t ** 24);
            positions.push(x, row === rows ? edge.y - 0.0005 : y, z);
            // Soft contact shading underneath the baked, unlit fruit.
            let shade = 1 + 0.09 * folds;
            for (const { position, radius } of fruit) {
                const distance = ((position.x - x) ** 2 + (position.z - z) ** 2) / radius ** 2;
                shade -= 0.47 * Math.exp(-distance);
            }
            colors.push(shade, shade, shade);
            if (row === rows) return;
            const a = row * rim.length + i, b = row * rim.length + (i + 1) % rim.length;
            indices.push(a, b, a + rim.length, b, b + rim.length, a + rim.length);
        });
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const cream = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
        color: "#FFF2DB", vertexColors: true, roughness: 0.8, envMapIntensity: 0.3,
    }));
    cream.name = "strawberry_cream_base";
    cream.castShadow = cream.receiveShadow = true;
    return cream;
}

export function createCreamSurface(surface) {
    const width = Math.min(surface.maxX - surface.minX, surface.maxZ - surface.minZ);
    const topY = surface.topY + width * 0.038;
    const center = new THREE.Vector3((surface.minX + surface.maxX) / 2, topY, (surface.minZ + surface.maxZ) / 2);
    const rim = capRim(surface, center);
    const path = new THREE.CatmullRomCurve3(rim.map(p => p.clone().setY(topY)), true);
    const count = Math.round(path.getLength() / (width * 0.33));
    const fruit = [{ position: center, radius: width * 0.18 }];
    for (let i = 0; i < count; i++) {
        const position = path.getPointAt(i / count).lerp(center, 0.28);
        const clearance = Math.min(...rim.map(p => Math.hypot(p.x - position.x, p.z - position.z)));
        const radius = Math.min(width * (0.081 + 0.006 * Math.sin(i * 4)), clearance * 0.9);
        if (fruit.every(f => f.position.distanceTo(position) > f.radius + radius)) fruit.push({ position, radius });
    }

    // Keep the original surface for cake textures and lower ledges. Place
    // compatible toppings on the new cream instead of the hidden cake cap.
    const cream = creamMesh(center, rim, width, fruit);
    const meshes = [cream, ...surface.meshes];
    const ledges = { ...surface.ledges, topY, meshes };
    const top = { ...surface, topY, cream, fruit, meshes, ledges, stakeFaces: null };
    if (ledges.tiers) ledges.tiers = [top, ...ledges.tiers.slice(1)];
    return top;
}

// The scan is a single textured slice, including its crust. Extract only
// fruit from the atlas in source millimetres, keeping the original UVs.
// Feather the cut edges down into the cream so the open backs stay hidden.
function extractFruit(source, cx, cz, diameter, height) {
    const { position, uv } = source.attributes;
    const points = [], uvs = [], indices = [];
    const remap = new Map();
    const vertices = Array.from({ length: position.count }, (_, i) => {
        const x = position.getX(i) * 1000 - cx;
        const z = position.getZ(i) * 1000 - cz;
        return [x, height(x, position.getY(i) * 1000, z), z];
    });
    for (let i = 0; i < source.index.count; i += 3) {
        const face = [source.index.getX(i), source.index.getX(i + 1), source.index.getX(i + 2)];
        if (face.every(k => vertices[k][1] < -1.5)) continue;
        for (const k of face) {
            if (!remap.has(k)) {
                const [x, y, z] = vertices[k];
                remap.set(k, points.length / 3);
                points.push(x / diameter, Math.max(y, -2) / diameter, z / diameter);
                uvs.push(uv.getX(k), uv.getY(k));
            }
            indices.push(remap.get(k));
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    return geometry;
}

export function buildStrawberryFruit(scene, surface) {
    const { geometry, material } = scene.getObjectByProperty("isMesh", true);
    const strawberry = extractFruit(geometry, 15, -8, 36, (x, y, z) => {
        const edge = Math.min(x + 18, 19 - x, z + 20, 18 - z,
            x + z * 0.65 + 13, 13 - x + z * 0.5, 24 - x - z, 17 + x * 0.2 - z);
        return Math.min(y - 11 - x * 0.28, edge * 3 - 1);
    });
    const raspberry = extractFruit(geometry, 26.3, -48, 18, (x, y, z) =>
        Math.min(y - 7.5, (9 - Math.hypot(x, z * 1.1)) * 3));
    const berryMaterial = material.clone();
    berryMaterial.color.multiplyScalar(1.9);
    const berries = new THREE.InstancedMesh(raspberry, berryMaterial, surface.fruit.length - 1);
    const group = new THREE.Group();
    const slice = new THREE.Mesh(strawberry, material);
    slice.position.copy(surface.fruit[0].position);
    slice.scale.setScalar(surface.fruit[0].radius * 2);
    slice.rotation.y = -1.25;
    surface.fruit.slice(1).forEach(({ position, radius }, i) => {
        const matrix = new THREE.Matrix4().makeRotationY(i * 2.4);
        matrix.scale(new THREE.Vector3().setScalar(radius * 2)).setPosition(position);
        berries.setMatrixAt(i, matrix);
    });
    slice.castShadow = berries.castShadow = true;
    slice.raycast = berries.raycast = () => null;
    group.add(slice, berries);
    group.dispose = () => {
        berries.dispose();
        berryMaterial.dispose();
        raspberry.dispose();
        strawberry.dispose();
    };
    return group;
}
