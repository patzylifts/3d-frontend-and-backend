import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

const { sin, cos, PI } = Math;
const ignorePointer = () => null;

// Work in cake-group space, including the scale and rotation of multi-tier models.
function measureTiers(surface, group) {
    const inverse = group.matrixWorld.clone().invert();
    const body = new THREE.Box3();
    for (const mesh of surface.meshes) {
        if (!mesh.userData.cakeBaseShape) continue;
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        body.union(mesh.geometry.boundingBox.clone().applyMatrix4(inverse.clone().multiply(mesh.matrixWorld)));
    }
    const caps = surface.ledges.tiers ?? [surface];
    return caps.map((cap, i) => {
        // A rectangular cap stops short of the wall at its rounded lip.
        const wall = caps[i + 1]?.upperWall ?? {
            minX: body.min.x, maxX: body.max.x, minZ: body.min.z, maxZ: body.max.z,
        };
        return {
            x: (wall.minX + wall.maxX) / 2, z: (wall.minZ + wall.maxZ) / 2,
            radius: (wall.maxZ - wall.minZ) / 2, width: wall.maxX - wall.minX,
            top: cap.topY, bottom: caps[i + 1]?.topY ?? body.min.y,
        };
    });
}

// The valleys tuck into each ledge. The higher ridges take a wider turn over it.
function cascade(tiers) {
    const rows = [];
    let length = 0;
    for (const [i, wall] of tiers.entries()) {
        const { radius, top, bottom } = wall;
        const next = tiers[i + 1];
        const height = top - bottom;
        const bend = next ? (next.radius - radius) * 1.4 : 0;
        const steps = next ? 72 : 56;
        for (let j = i ? 1 : 0; j <= steps; j++) {
            const t = j / steps;
            const turn = bend ? Math.max(0, 1 - (1 - t) * height / bend) : 0;
            const u = turn ** 3 * (4 - 3 * turn);
            const lerp = key => turn ? wall[key] + u * (next[key] - wall[key]) : wall[key];
            rows.push({
                x: lerp("x"), z: lerp("z"), r: lerp("radius"), y: top - t * height,
                tuck: bend * ((1 - turn) - (1 - turn) ** 3),
                shelf: turn > 0 ? next : null, wall, length: length + t * Math.sqrt(height),
            });
        }
        length += Math.sqrt(height);
    }
    return rows;
}

// Each strip turns back under the next sheet. Shade recessed folds with warm occlusion.
const fold = [[0, 0, 0.48], [0.34, 0.44, 0.72], [0.79, 0.88, 0.94],
    [1.01, 0.99, 1], [1.15, 1, 1], [1.18, 0.95, 0.94], [1, 0, 0.48]];

function buildWaferPaper(surface, group) {
    const tiers = measureTiers(surface, group);
    const rows = cascade(tiers);
    const unit = tiers.at(-1).width / 2;
    const top = tiers[0];
    const height = top.top - top.bottom;
    const total = rows.at(-1).length;
    const turns = 0.88 + (tiers.length - 1) * 0.57;
    const strips = 12;
    const positions = [], colors = [], indices = [], pearls = [];
    const vertex = new THREE.Vector3();

    function project(row, u, depth, y = row.y) {
        const r = row.r + depth;
        const angle = u / row.r;
        return vertex.set(row.x + (surface.round ? r * sin(angle) : u),
            y, row.z + (surface.round ? r * cos(angle) : r));
    }

    for (const row of rows) {
        const t = row.length / total;
        const phase = 0.27 + turns * 2 * PI * t + 0.35 * sin(t * 1.8 * PI);
        row.wave = sin(phase);
        row.center = unit * (0.21 + 0.12 * t) * row.wave;
        row.width = unit * (0.44 + 0.12 * t + 0.045 * cos(2 * phase + 0.4));
    }

    for (let i = 0; i < strips; i++) {
        const side = (i + 0.5) / strips * 2 - 1;
        const crest = height * (0.63 - 0.23 * side ** 2 + 0.085 * sin(i * 2.6));
        const first = positions.length / 3;
        // Continue each pleat above the rim with its own curved, scalloped edge.
        for (let j = -22; j < rows.length; j++) {
            const row = rows[Math.max(0, j)];
            const fan = Math.max(0, -j / 22);
            const t = row.length / total;
            const phase = i * 2.32 + t * 19 - fan * 2;
            const pitch = row.width / strips;
            const rise = unit * (0.034 + 0.008 * cos(phase) + 0.024 * (1 - side ** 2));
            for (const [k, ridge, shade] of fold) {
                const s = (i + k) / strips - 0.5;
                const flutter = sin(phase + k * 2.32);
                const u = row.center + s * row.width + pitch * 0.23 * flutter
                    + row.width * (fan * (s * 0.84 - 0.57 + 0.06 * sin(i + fan * 3)) + fan ** 2 * 0.27)
                    + pitch * fan * (k - 0.5) * 2.4;
                const depth = unit * 0.005 + ridge * rise * (1 + 0.15 * flutter)
                    + fan * height * (0.06 + 0.18 * sin(i * 1.8 + fan + k * 0.8));
                const y = row.y - row.tuck * (1 - ridge)
                    + fan * (crest + height * 0.065 * sin(3 * k + i) * fan ** 3);
                project(row, u, depth, y).toArray(positions, positions.length);
                colors.push(shade, shade ** 1.34, shade ** 1.99);
                const v = positions.length / 3 - 1;
                const prev = v - fold.length;
                if (prev >= first && k !== 0) indices.push(prev - 1, v - 1, v, prev - 1, v, prev);
            }
        }
    }

    // Stable clusters nest in the concave sides of the wave and spread out at the board.
    let seed = 79;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const floor = tiers.at(-1).bottom;
    for (const row of rows) {
        const { shelf, wall } = row;
        const onShelf = shelf && row.r > wall.radius + unit * 0.018;
        if (onShelf && shelf.radius - row.r < unit * 0.037) continue;
        for (const side of [-1, 1]) {
            const bend = Math.max(0, -side * row.wave);
            const pool = Math.max(0, 1 - (row.y - floor) / (unit * 0.15));
            const spread = 0.04 + 0.1 * bend + 0.22 * pool;
            for (let j = 0; j < 4 + bend * 8 + pool * 32; j++) {
                const r = unit * (0.006 + 0.022 * random() ** 2.5);
                const u = row.center + side * (row.width / 2 + r + unit * spread * random() ** 1.8);
                const y = onShelf ? shelf.top + r : Math.max(wall.bottom + r, row.y + unit * (random() - 0.5) * 0.026);
                const point = project(row, u, r + (onShelf ? 0 : wall.radius - row.r), y);
                let crowded = false;
                for (let i = pearls.length - 1; i >= 0; i--) {
                    const p = pearls[i];
                    if (p.center.y - y > unit * 0.09) break;
                    if (p.center.distanceToSquared(point) < (p.radius + r) ** 2 * 0.91) {
                        crowded = true;
                        break;
                    }
                }
                if (crowded) continue;
                pearls.push(new THREE.Sphere(point.clone(), r));
            }
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return { geometry, pearls };
}

export default function WaferPaper({ surface, cakeGroupRef }) {
    const beads = useRef();
    const { geometry, pearls } = useMemo(() => buildWaferPaper(surface, cakeGroupRef.current), [surface, cakeGroupRef]);
    useEffect(() => () => geometry.dispose(), [geometry]);
    useLayoutEffect(() => {
        const matrix = new THREE.Matrix4();
        pearls.forEach(({ center, radius }, index) => {
            beads.current.setMatrixAt(index, matrix.makeScale(radius, radius, radius).setPosition(center));
        });
        beads.current.instanceMatrix.needsUpdate = true;
        beads.current.computeBoundingSphere();
    }, [pearls]);

    return <group name="Wafer Paper">
        <mesh geometry={geometry} raycast={ignorePointer} castShadow receiveShadow>
            <meshPhysicalMaterial color="#F7F1E3" vertexColors side={THREE.DoubleSide}
                roughness={0.72} metalness={0} sheen={0.25} sheenColor="#FFF8EF"
                sheenRoughness={0.8} envMapIntensity={0.35} />
        </mesh>
        <instancedMesh ref={beads} args={[null, null, pearls.length]} raycast={ignorePointer} castShadow receiveShadow>
            <sphereGeometry args={[1, 10, 8]} />
            <meshPhysicalMaterial color="#FAF6EE" metalness={0.18} roughness={0.24}
                clearcoat={0.45} clearcoatRoughness={0.22} envMapIntensity={0.55} />
        </instancedMesh>
    </group>;
}
