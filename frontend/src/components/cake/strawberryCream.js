import * as THREE from "three";
export { buildStrawberryFruit } from "./strawberryFruit.js";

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
    const rows = 72;
    for (let row = 0; row <= rows; row++) {
        const t = row / rows;
        rim.forEach((edge, i) => {
            const x = THREE.MathUtils.lerp(center.x, edge.x, t);
            const z = THREE.MathUtils.lerp(center.z, edge.z, t);
            const u = (x - center.x) / width, v = (z - center.z) / width;
            // Sweep soft spatula ridges around the cap and gather the cream at each berry.
            const angle = Math.atan2(v, u);
            const sweep = 34 * t + 2 * angle + 1.4 * Math.sin(3 * angle + 7 * t);
            const folds = (Math.sin(sweep) + 0.24 * Math.sin(2 * sweep)) * Math.min(1, t * 5);
            let rise = 0.009 * folds + 0.002 * Math.sin(18 * u + 26 * v) - 0.014 * t ** 24;
            // Soft contact shading underneath the strawberries.
            let shade = 1 + 0.085 * folds;
            for (const { position, radius } of fruit) {
                const dx = x - position.x, dz = z - position.z;
                const distance = (dx * dx + dz * dz) / radius ** 2;
                if (distance > 9) continue;
                const r = Math.sqrt(distance);
                const curl = Math.cos(6 * Math.atan2(dz, dx) + 3 * r);
                rise += (0.018 + 0.006 * curl) * Math.exp(-4 * (r - 0.94) ** 2);
                shade *= 1 - 0.78 * Math.exp(-distance * 0.95);
            }
            positions.push(x, row === rows ? edge.y - 0.0005 : center.y + width * rise, z);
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
    const cream = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({
        color: "#FBF6EC", vertexColors: true, roughness: 0.58, metalness: 0, envMapIntensity: 0.3,
        sheen: 0.25, sheenColor: "#FBF6EC", sheenRoughness: 0.7, clearcoat: 0.12, clearcoatRoughness: 0.48,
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
    const count = 10;
    const fruit = [{ position: center, radius: width * 0.18 }];
    for (let i = 0; i < count; i++) {
        const position = path.getPointAt(i / count).lerp(center, 0.28);
        const clearance = Math.min(...rim.map(p => Math.hypot(p.x - position.x, p.z - position.z)));
        const radius = Math.min(width * (0.081 + 0.006 * Math.sin(i * 4)), clearance * 0.9);
        const space = position.distanceTo(center) - fruit[0].radius;
        fruit.push({ position, radius: Math.min(radius, space) });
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
