import * as THREE from "three";
import { heartCap } from "../../utils/heartCap.js";

const { sin, cos, PI } = Math;
const up = new THREE.Vector3(0, 1, 0);
const forward = new THREE.Vector3(0, 0, 1);
const roseColors = ["#E8A6B8", "#9E5B74", "#F5ECE0"];

// Sweep separate, overlapping petals into one reusable bloom. Local +Z faces out.
function sheets(count, columns, rows, sample) {
    const vertices = [], colors = [], indices = [];
    for (let i = 0; i < count; i++) {
        for (let j = 0; j <= rows; j++) {
            for (let k = 0; k <= columns; k++) {
                const [x, y, z, light] = sample(i, k * 2 / columns - 1, j / rows);
                const v = vertices.length / 3;
                vertices.push(x, y, z);
                colors.push(light, light ** 1.45, light ** 1.7);
                if (k && j) indices.push(v - columns - 2, v - 1, v, v - columns - 2, v, v - columns - 1);
            }
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

function gardenRose() {
    return sheets(34, 16, 9, (i, u, t) => {
        const f = i / 33;
        const turn = i * 2.4 + (1.82 - 1.15 * Math.sqrt(f)) * u + 0.27 * t;
        const lip = (1 - u ** 2) * (1 + 0.09 * sin(8 * u + i));
        const roll = t ** 6 * lip;
        const r = (0.05 + 0.81 * f) * (0.12 + 0.88 * sin(t * 1.74))
            + (0.016 + 0.13 * f) * roll + 0.037 * u * t + 0.012 * sin(3 * turn + t);
        const z = t * (1.18 - 0.56 * f ** 2 + 0.07 * sin(i * 9) - (0.12 + 0.23 * f) * u ** 2)
            + 0.026 * roll * sin(9 * u + i) - 0.06 * f * t ** 12;
        const light = 0.36 + 0.72 * t ** 2 + 0.23 * f + 0.15 * roll;
        return [r * cos(turn), r * sin(turn), z, light];
    });
}

function batches() {
    const group = new THREE.Group();
    const boxes = [];
    const builders = [];
    function batch(geometry, settings) {
        const transforms = [];
        const material = new THREE.MeshPhysicalMaterial({
            side: THREE.DoubleSide, metalness: 0, roughness: 0.68, envMapIntensity: 0.35,
            vertexColors: !!geometry.attributes.color, ...settings,
        });
        const add = (point, direction, spin, x, y, z, color, restY) => {
            const rotation = new THREE.Quaternion().setFromUnitVectors(forward, direction)
                .multiply(new THREE.Quaternion().setFromAxisAngle(forward, spin));
            const matrix = new THREE.Matrix4().compose(point, rotation, new THREE.Vector3(x, y, z));
            // Measure each transformed part independently so empty gaps stay usable.
            const box = new THREE.Box3();
            const p = new THREE.Vector3();
            const positions = geometry.attributes.position;
            for (let i = 0; i < positions.count; i++) {
                box.expandByPoint(p.fromBufferAttribute(positions, i).applyMatrix4(matrix));
            }
            if (restY !== undefined) {
                const lift = restY - box.min.y;
                matrix.elements[13] += lift;
                box.translate(new THREE.Vector3(0, lift, 0));
            }
            transforms.push({ matrix, color, box });
        };
        builders.push(() => {
            const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
            group.add(mesh);
            mesh.raycast = () => null;
            mesh.castShadow = mesh.receiveShadow = true;
            transforms.forEach(({ matrix, color, box }, i) => {
                boxes.push(box);
                mesh.setMatrixAt(i, matrix);
                mesh.setColorAt(i, new THREE.Color(color));
            });
        });
        return add;
    }
    const rose = batch(gardenRose(), { roughness: 0.77, sheen: 0.25, sheenColor: "#FFE6DE", sheenRoughness: 0.8 });
    const leaf = batch(sheets(1, 6, 9, (_, u, t) => {
        const width = Math.sqrt(1 - (2 * t - 1) ** 2);
        return [u * width, t, width * (0.22 * u ** 2 - 0.1 * Math.abs(u)) + 0.18 * t ** 3, u === 0 ? 1.25 : 0.7 + 0.3 * t];
    }), { sheen: 0.12, sheenColor: "#BCCDA4" });
    const blossom = batch(sheets(7, 4, 3, (i, u, t) => {
        const a = i * 2.4 + u * 0.7, r = (1 - u * u * 0.28) * t * (i < 3 ? 0.64 : 1);
        return [r * sin(a), r * cos(a), t * (i < 3 ? 1 : 0.5) + u * u * 0.2, 0.6 + 0.5 * t];
    }), { roughness: 0.8 });
    const twig = batch(new THREE.CylinderGeometry(0.65, 1, 1, 5).rotateX(PI / 2).translate(0, 0, 0.5));
    function stem(a, b, radius) {
        const delta = b.clone().sub(a);
        const len = delta.length();
        twig(a, delta.normalize(), 0, radius, radius, len, "#52623C");
    }
    return { group, boxes, rose, leaf, blossom, stem, builders };
}

function heartFlowers(surface, side, anchor, parts, piped) {
    const { rose, leaf, stem, blossom } = parts;
    const { columns, step } = heartCap(surface);
    const width = surface.maxX - surface.minX;
    const r = width * 0.068;
    for (const lobe of ["Left", "Right"]) {
        const primary = lobe === side;
        const sign = lobe === "Left" ? -1 : 1;
        const rim = columns[Math.round((width / step) * (sign < 0 ? 0.21 : 0.75))];
        const blooms = primary
            ? [[-0.84, -0.65, 0.98, 1], [0.82, -0.86, 1, 2], [-0.68, 0.92, 1.14, 0], [0.98, 0.75, 0.97, 2]]
            : [[-0.8, 0.22, 1.04, 0], [0.8, -0.19, 0.93, 1]];
        for (const [u, v, scale, tone] of blooms) {
            const x = rim.x - sign * u * r;
            // On a piped cake, seat the outer row on the braid itself. The
            // inner pair rests on the exposed cake, just ahead of the braid.
            const edge = columns[Math.round((x - surface.minX) / step)];
            const z = piped
                ? edge.back + (primary && v > 0 ? 2.4 : 0.82) * r
                : rim.back + ((primary ? 2.48 : 1.93) + v) * r;
            const base = anchor(surface, x, z, true);
            if (!base) continue;
            // The braid is raised above the inner pair. Let the outer petals
            // overlap that step so the four blooms still read as one cluster.
            const size = r * scale * (piped ? 1.2 : 1);
            const face = new THREE.Vector3(-sign * u * 0.1, 1, 0.32 + 0.1 * v).normalize();
            rose(base, face, u * 3, size, size * 0.97, size, roseColors[tone], base.y);
            // Keep short sprays on the exposed side of each bloom.
            const outward = Math.atan2(piped && v < 0 ? 0.65 : v, -sign * u);
            for (let i = -2; i <= 2; i++) {
                const a = outward + i * 0.59;
                const dir = new THREE.Vector3(cos(a), 0, sin(a));
                const root = base.clone().addScaledVector(up, 0.05 * size);
                const reach = piped && (!primary || v < 0) && dir.z < 0 ? size * 0.76 : size;
                const tip = root.clone().addScaledVector(dir, reach * 0.96).addScaledVector(up, size * 0.33);
                stem(root, tip, size * 0.016);
                if (Math.abs(i) === 1) leaf(root.clone().lerp(tip, 0.59), up, -a - PI / 2,
                    size * 0.22, size * 0.62, size * 0.4, "#40593C");
                for (let j = -2; j <= 2; j++) {
                    const turn = a + j * 0.093;
                    const end = root.clone().addScaledVector(new THREE.Vector3(cos(turn), 0, sin(turn)),
                        reach * (1.11 + 0.13 * sin(11 * a + j * 5))).addScaledVector(up, size * (0.46 + 0.2 * cos(j * 2 + a)));
                    stem(tip, end, size * 0.009);
                    const b = size * (0.095 + 0.024 * cos(a + j));
                    blossom(end, face, turn, b, b, b, "#FFFDF4");
                }
            }
        }
    }
}

function finishFloral({ group, boxes, builders }) {
    group.name = "Floral";
    for (const build of builders) build();
    group.dispose = () => group.children.forEach(mesh => {
        mesh.dispose();
        mesh.geometry.dispose();
        mesh.material.dispose();
    });
    return { group, boxes };
}

export function buildFloral(surface, parent, side, style) {
    const parts = batches();
    const { rose, leaf, blossom, stem } = parts;
    const sign = side === "Left" ? -1 : 1;
    const wafer = style === "wafer_paper";
    const caps = surface.ledges.tiers || [surface];
    const bodies = surface.meshes.filter(m => m.userData.cakeBaseShape);
    const heart = bodies.some(m => m.userData.cakeBaseShape === "heart");
    const inverse = parent.matrixWorld.clone().invert();
    const bounds = new THREE.Box3();
    for (const mesh of bodies) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        bounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(inverse.clone().multiply(mesh.matrixWorld)));
    }
    const middle = bounds.getCenter(new THREE.Vector3());
    const unit = Math.min(surface.maxX - surface.minX, surface.maxZ - surface.minZ) / 2;
    const floor = bounds.min.y;
    const ray = new THREE.Raycaster();
    const coating = [...surface.meshes];
    if (heart && style === "coquette") {
        parent.getObjectByName("icing_heart")?.traverseVisible(mesh => {
            if (mesh.isMesh) coating.push(mesh);
        });
    }
    // Intersect the actual wall, including the two lobes and the rounded rectangular corners.
    function anchor(cap, x, y, above) {
        const p = new THREE.Vector3(x, y, bounds.max.z + 1);
        const axis = above ? up : forward;
        if (above) p.set(x, cap.topY + 1, y);
        const direction = axis.clone().negate().transformDirection(parent.matrixWorld);
        for (let i = 0; i < 10; i++) {
            ray.set(parent.localToWorld(p.clone()), direction);
            const hit = ray.intersectObjects(coating, false)[0];
            if (hit) return parent.worldToLocal(hit.point);
            p.x = THREE.MathUtils.lerp(p.x, middle.x, 0.1);
        }
        return null;
    }

    let serial = 0;
    function cluster(base, normal, r, tone, spin, sprays = 3, restY) {
        if (!base) return;
        const index = serial++;
        const tangent = new THREE.Vector3().crossVectors(up, normal).normalize();
        if (!tangent.lengthSq()) tangent.set(1, 0, 0);
        const vertical = new THREE.Vector3().crossVectors(normal, tangent);
        const face = normal.clone().addScaledVector(vertical, normal.y ? -0.95 : 0.38)
            .addScaledVector(tangent, sin(index * 4) * 0.19 - 0.53 * normal.x).normalize();
        const point = base.clone().addScaledVector(normal, r * 0.025);
        rose(point, face, spin, r, r * (0.94 + 0.06 * cos(index)), r, roseColors[tone], restY);
        const foot = base.y - floor;
        for (let j = 0; j < sprays; j++) {
            const a = spin + j * 2 * PI / sprays + 0.15 * sin(index + j);
            const dir = tangent.clone().multiplyScalar(cos(a)).addScaledVector(vertical, sin(a));
            if (dir.y * r * 1.65 < -foot) dir.y *= -1;
            const origin = point.clone().addScaledVector(normal, 0.19 * r);
            const tip = origin.clone().addScaledVector(dir, r * (1.35 + 0.18 * sin(17 * a)))
                .addScaledVector(normal, r * 0.21);
            stem(origin, tip, r * 0.018);
            const turn = Math.atan2(-dir.x * tangent.x - dir.z * tangent.z, dir.dot(vertical));
            if (j % 2 === 0) leaf(origin.clone().lerp(tip, 0.46), normal, turn, r * 0.28, r * 0.84, r * 0.45, "#5A6E52");
            for (let k = 0; k < 7; k++) {
                const branch = origin.clone().lerp(tip, 0.55 + k * 0.07);
                const offset = (k % 2 ? 1 : -1) * r * (0.16 + 0.19 * sin(k * 7 + a) ** 2);
                const end = branch.clone().addScaledVector(dir, 0.31 * r)
                    .addScaledVector(tangent, -sin(a) * offset).addScaledVector(vertical, cos(a) * offset)
                    .addScaledVector(normal, r * (0.1 + 0.18 * cos(k * 2.1)));
                end.y = Math.max(floor + 0.09 * r, end.y);
                stem(branch, end, r * 0.009);
                if (k % 2) leaf(branch, normal, turn + 0.6, r * 0.057, r * 0.43, r * 0.2, "#4A5D43");
                const size = r * (0.086 + 0.044 * sin(a * 4 + k) ** 2);
                blossom(end, face, a + k, size, size, size, "#FAF8F2");
            }
        }
    }

    if (heart) {
        heartFlowers(surface, side, anchor, parts, style === "coquette");
        const { group, boxes } = finishFloral(parts);
        const lobes = [new THREE.Box3(), new THREE.Box3()];
        for (const box of boxes) lobes[box.max.x < middle.x ? 0 : 1].union(box);
        return { group, boxes: lobes };
    }
    const crown = unit * 0.43;
    for (const [x, z, size, shade] of [[0.41, 0.4, 1, 0], [0.81, 0.14, 0.73, 2], [0.05, 0, 0.68, 1], [0.48, -0.22, 0.8, 2]]) {
        const dx = wafer ? 0.33 + x * 0.7 : x;
        const dz = wafer ? z * 0.7 - 0.24 : z;
        const p = anchor(surface, middle.x + sign * dx * unit, middle.z + unit * dz, true);
        if (p && (wafer || style === "coquette")) {
            // Stand the crown above the fan or piped border on short leafy stems.
            const root = p.clone();
            p.y += crown * (wafer ? 0.99 : 0.52) * size;
            stem(root, p, crown * 0.06);
            for (const turn of [-0.7, 0, 0.7]) {
                leaf(root, forward, turn, crown * 0.23, crown * 0.94, crown * 0.75, "#5A6E52");
            }
        }
        cluster(p, up, crown * size, shade, sign * x * 6, 4);
    }
    caps.forEach((cap, i) => {
        const bottom = caps[i + 1]?.topY ?? floor;
        const height = cap.topY - bottom;
        const wall = caps[i + 1]?.upperWall || { minX: bounds.min.x, maxX: bounds.max.x };
        const radius = (wall.maxX - wall.minX) / 2;
        const count = Math.max(2, Math.round(height / (unit * 0.76)));
        const step = height / count;
        for (let j = 0; j < count; j++) {
            const phase = (i * 2 + j) * 2.1;
            const size = step * (0.61 + 0.12 * sin(phase + 1));
            const y = bottom + step * (count - j - 0.47);
            const fraction = (wafer ? 0.82 : 0.66) + 0.085 * sin(phase);
            const p = anchor(cap, middle.x + sign * radius * fraction, y, false);
            if (!p) continue;
            const normal = surface.round ? p.clone().sub(middle).setY(0).normalize() : forward.clone();
            cluster(p, normal, size, [1, 2, 0, 1, 0, 2][(2 * i + j) % 6], phase + 0.5, 5,
                j === count - 1 ? bottom : undefined);
        }
        if (i === caps.length - 1) {
            for (const [x, size, tone] of [[0.36, 0.42, 1], [0.88, 0.37, 0]]) {
                const p = anchor(cap, middle.x + sign * radius * (wafer && x < 0.5 ? 0.65 : x), floor + step * size, false);
                if (p) cluster(p, surface.round ? p.clone().sub(middle).setY(0).normalize() : forward, size * step, tone, x * 5, 3, floor);
            }
        }
    });
    return finishFloral(parts);
}
