import * as THREE from "three";

const { PI, cos, sin, exp, abs, sqrt } = Math;
const tau = 2 * PI;

// Local +Z points towards the tip. The cut plane faces +Y.
function profile(phi, a) {
    const t = (1 - cos(phi)) / 2;
    return sin(phi) * (1.25 - 0.68 * t) *
        (1 + 0.027 * cos(3 * a + t) + 0.015 * sin(5 * a - t) + 0.009 * cos(8 * a + 2 * t));
}

// One indexed mesh per fruit, with material groups for skin, seeds, leaves and flesh.
function strawberryGeometry(half) {
    const geometry = new THREE.BufferGeometry();
    const positions = [], colors = [], uvs = [], indices = [];
    function grid(cols, rows, sample) {
        const start = positions.length / 3;
        for (let j = 0; j <= rows; j++) {
            for (let i = 0; i <= cols; i++) {
                const u = i / cols, v = j / rows;
                sample(u, v);
                uvs.push(u, v);
                if (i === cols || j === rows) continue;
                const k = start + j * (cols + 1) + i;
                indices.push(k, k + cols + 1, k + 1, k + 1, k + cols + 1, k + cols + 2);
            }
        }
    }
    let first = 0;
    function finishPart(index) {
        geometry.addGroup(first, indices.length - first, index);
        first = indices.length;
    }

    const width = half ? 0.74 : 0.97;
    const length = half ? 1.04 : 1;
    const arc = half ? PI : tau;
    const rows = 96;
    const seeds = [];
    for (let row = 0; row < 12; row++) {
        const latitude = 0.36 + row * 0.232;
        const count = Math.round(arc * profile(latitude, 0) / 0.285);
        for (let j = 0; j < count; j++) {
            const phase = row * 47 + j * 31;
            const a = arc * (j + 0.5 + 0.2 * cos(row * PI) + 0.13 * sin(phase * 2.3)) / count;
            const phi = latitude + 0.036 * sin(phase * 2.7);
            seeds.push({ a, phi, radius: profile(phi, a), size: (half ? 0.67 : 0.89) + 0.11 * cos(phase) });
        }
    }

    function skin(phi, a, depression) {
        const r = profile(phi, a) - depression * sin(phi);
        const t = (1 - cos(phi)) / 2;
        return new THREE.Vector3(width * r * cos(a) + 0.045 * t * t, -width * r * sin(a),
            -length * cos(phi) * (1 - depression));
    }

    grid(half ? 96 : 144, rows, (u, v) => {
        const a = arc * u, phi = PI * v;
        let pit = 0;
        for (const seed of seeds) {
            if (abs(seed.phi - phi) > 0.21) continue;
            const delta = abs(seed.a - a);
            const x = Math.min(delta, tau - delta) * seed.radius;
            if (x > 0.17) continue;
            const d = (x / 0.072) ** 2 + ((phi - seed.phi) / 0.092) ** 2;
            pit += exp(-d);
        }
        const fleck = sin(59 * a + phi) * cos(85 * phi + a);
        const p = skin(phi, a, 0.031 * pit + 0.0018 * fleck * sin(phi));
        positions.push(p.x, p.y, p.z);
        const shade = 0.43 + 0.17 * v + 0.055 * sin(a * 4 + phi * 7) + 0.035 * fleck - 0.31 * pit;
        colors.push(shade, 0.004 + 0.012 * v, 0.006 + 0.004 * sin(phi * 4));
    });
    finishPart(0);

    // Orient each achene along the local meridian, just proud of its pit.
    for (const { phi, a, size } of seeds) {
        const p = skin(phi, a, 0.024);
        const along = skin(phi + 0.001, a, 0).sub(skin(phi - 0.001, a, 0)).normalize();
        const across = skin(phi, a + 0.001, 0).sub(skin(phi, a - 0.001, 0)).normalize();
        const normal = new THREE.Vector3().crossVectors(along, across).normalize();
        grid(7, 5, (u, v) => {
            const r = sin(PI * v) * size * (1.15 - 0.34 * v);
            const q = p.clone().addScaledVector(along, -0.054 * cos(PI * v) * size)
                .addScaledVector(across, 0.029 * r * cos(tau * u))
                .addScaledVector(normal, -0.022 * r * sin(tau * u));
            positions.push(q.x, q.y, q.z);
            const gold = 0.72 + 0.18 * cos(a * 17 + phi * 9) - 0.13 * v;
            colors.push(gold, 0.46 * gold, 0.047 * gold);
        });
    }
    finishPart(1);

    for (let leaf = 0; leaf < 8; leaf++) {
        const a = leaf * tau / 8 + 0.15 * sin(leaf * 7);
        const reach = half ? 0.53 + 0.12 * cos(leaf * 5) : 0.99 + 0.04 * cos(leaf * 5);
        grid(10, 22, (u, v) => {
            const side = 2 * u - 1;
            const r = reach * v;
            const vein = exp(-100 * side * side);
            const span = 0.13 * side * sin(PI * v) ** 0.8 * (1 + 0.045 * sin(48 * v));
            const fold = 0.05 * side ** 2 + 0.018 * vein;
            const z = half ? -1.01 - 0.19 * sin(PI * v) - 0.15 * v * sin(a * 3) - fold
                : -1 + 0.63 * v ** 1.7 - fold;
            positions.push(r * cos(a) - span * sin(a), r * sin(a) + span * cos(a) - (half ? 0.24 * v : 0), z);
            const light = 0.7 + 0.24 * cos(leaf * 4) + 0.3 * vein + 0.06 * sin(62 * v - 12 * abs(side));
            colors.push(0.13 * light, 0.31 * light, 0.023 * light);
        });
    }
    finishPart(2);

    if (half) {
        grid(80, rows, (u, v) => {
            const left = skin(PI * v, PI, 0), right = skin(PI * v, 0, 0);
            const p = left.lerp(right, u);
            const center = exp(-100 * (u - 0.5) ** 2 - 26 * (v - 0.45) ** 2);
            positions.push(p.x, -0.04 * center + 0.004 * sin(60 * u) * sin(30 * v) * sin(PI * u), p.z);
            colors.push(1, 1, 1);
        });
        finishPart(3);
    }
    geometry.setIndex(indices);
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.computeVertexNormals();
    return geometry;
}

// Grain runs from the pale core towards the achenes on the rind.
function cutFlesh() {
    const size = 512;
    const data = new Uint8Array(size * size * 4);
    const smooth = THREE.MathUtils.smoothstep;
    let random = 73;
    for (let j = 0; j < size; j++) {
        const v = j / (size - 1);
        for (let i = 0; i < size; i++) {
            const x = 2 * i / (size - 1) - 1;
            random = random * 16807 % 2147483647;
            const grain = random / 2147483647 - 0.5;
            const r = abs(x + 0.025 * sin(v * 15) + 0.01 * sin(v * 67) + 0.025 * grain);
            const ray = v - r * (v - 0.23) * 0.24 + 0.004 * sin(x * 9 + v * 32) + 0.006 * grain;
            const fiber = (0.5 + 0.5 * sin(ray * 131 + sin(ray * 47) + x)) ** 6;
            const core = 0.34 + 0.21 * exp(-16 * v * v) - 0.24 * v + 0.023 * cos(17 * v);
            const pale = exp(-((r - core) ** 2) * 83) + 1.4 * exp(-13 * v * v - 5 * r * r);
            const pulp = 0.18 + 0.52 * pale + 0.25 * fiber + 0.065 * sin(ray * 381) + grain * 0.38;
            const rim = smooth(r, 0.76, 1) + smooth(abs(v - 0.5), 0.33, 0.5);
            const hollow = 1 - smooth(r + 1.85 * abs(v - 0.45) + 0.067 * sin(99 * v) + grain * 0.07, 0.08, 0.32);
            const light = THREE.MathUtils.clamp(pulp - 0.32 * rim - 0.34 * hollow, 0.02, 1);
            const k = 4 * (j * size + i);
            data[k] = Math.min(255, 217 + 38 * light - 40 * rim - 67 * hollow + 35 * grain);
            data[k + 1] = 16 + 216 * light;
            data[k + 2] = 12 + 202 * light;
            data[k + 3] = 255;
        }
    }
    const map = new THREE.DataTexture(data, size, size);
    map.colorSpace = THREE.SRGBColorSpace;
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return map;
}

export function buildStrawberryFruit(scene, surface) {
    const group = new THREE.Group();
    const wet = { envMap: scene.environment ?? null, metalness: 0, roughness: 0.4, clearcoat: 0.35,
        clearcoatRoughness: 0.2, envMapIntensity: 0.32, ior: 1.35 };
    const materials = [
        new THREE.MeshPhysicalMaterial({ ...wet, vertexColors: true }),
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52 }),
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.64, side: THREE.DoubleSide }),
    ];
    const map = cutFlesh();
    const flesh = new THREE.MeshPhysicalMaterial({ ...wet, transmission: 0.15, map, bumpMap: map, bumpScale: 0.014 });
    const slice = new THREE.Mesh(strawberryGeometry(true), [...materials, flesh]);
    const berries = new THREE.InstancedMesh(strawberryGeometry(false), materials, surface.fruit.length - 1);
    const center = surface.fruit[0];
    slice.rotation.set(0.135, -0.72, 0.19, "YXZ");
    slice.scale.setScalar(center.radius);
    slice.position.copy(center.position);
    slice.position.y += center.radius * 0.50;
    const transform = new THREE.Object3D();
    surface.fruit.slice(1).forEach(({ position, radius }, i) => {
        transform.rotation.set(-PI / 2 + 0.105 * cos(i * 7), i * 2.4, 0.09 * sin(i * 5), "YXZ");
        transform.scale.set(radius, radius * (0.98 + 0.035 * cos(i * 3)), radius * (0.86 + 0.06 * sin(i * 4)));
        transform.position.copy(position);
        transform.position.y += transform.scale.z * 0.69;
        transform.updateMatrix();
        berries.setMatrixAt(i, transform.matrix);
        berries.setColorAt(i, new THREE.Color(0.92 + 0.08 * sin(i * 4), 0.97 + 0.03 * cos(i * 3), 1));
    });
    slice.castShadow = slice.receiveShadow = berries.castShadow = berries.receiveShadow = true;
    slice.raycast = berries.raycast = () => null;
    group.add(slice, berries);
    group.dispose = () => {
        berries.dispose();
        slice.geometry.dispose();
        berries.geometry.dispose();
        slice.material.forEach(material => material.dispose());
        map.dispose();
    };
    return group;
}
