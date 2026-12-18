import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import draco3d from "draco3d";
import { Box3, BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Raycaster, Vector3 } from "three";
import { buildSurfaceScatter } from "../src/utils/scatterPlacement.js";
import { buildStrawberryFruit, createCreamSurface } from "../src/components/cake/strawberryCream.js";
import { readSurface } from "../src/utils/toppingDragController.js";

// Decode the shipped assets without changing the application's Draco loader.
const draco = await draco3d.createDecoderModule({});
function loadAsset(id) {
    const file = readFileSync(new URL(`../public/models/customizer/${id}.glb`, import.meta.url));
    const length = file.readUInt32LE(12);
    const json = JSON.parse(file.toString("utf8", 20, 20 + length));
    const binary = file.subarray(28 + length);
    const decoder = new draco.Decoder();
    const meshes = json.meshes.map((mesh) => mesh.primitives.map((primitive) => {
        const extension = primitive.extensions.KHR_draco_mesh_compression;
        const view = json.bufferViews[extension.bufferView];
        const data = binary.subarray(view.byteOffset || 0, (view.byteOffset || 0) + view.byteLength);
        const buffer = new draco.DecoderBuffer();
        buffer.Init(data, data.length);
        const decoded = new draco.Mesh();
        assert.ok(decoder.DecodeBufferToMesh(buffer, decoded).ok());
        const geometry = new BufferGeometry();
        for (const [semantic, attributeId] of Object.entries(extension.attributes)) {
            const attribute = decoder.GetAttributeByUniqueId(decoded, attributeId);
            const values = new draco.DracoFloat32Array();
            decoder.GetAttributeFloatForAllPoints(decoded, attribute, values);
            const array = Float32Array.from({ length: values.size() }, (_, i) => values.GetValue(i));
            geometry.setAttribute({ POSITION: "position", NORMAL: "normal", TEXCOORD_0: "uv" }[semantic],
                new Float32BufferAttribute(array, attribute.num_components()));
            draco.destroy(values);
        }
        const face = new draco.DracoInt32Array();
        const indices = [];
        for (let i = 0; i < decoded.num_faces(); i++) {
            decoder.GetFaceFromMesh(decoded, i, face);
            indices.push(face.GetValue(0), face.GetValue(1), face.GetValue(2));
        }
        geometry.setIndex(indices);
        draco.destroy(face);
        draco.destroy(decoded);
        draco.destroy(buffer);
        return new Mesh(geometry, new MeshStandardMaterial());
    }));
    const nodes = json.nodes.map((node) => {
        const group = new Group();
        group.name = node.name;
        if (node.translation) group.position.fromArray(node.translation);
        if (node.rotation) group.quaternion.fromArray(node.rotation);
        if (node.scale) group.scale.fromArray(node.scale);
        if (node.mesh !== undefined) group.add(...meshes[node.mesh]);
        return group;
    });
    json.nodes.forEach((node, i) => node.children?.forEach((child) => nodes[i].add(nodes[child])));
    const scene = new Group();
    scene.add(...json.scenes[json.scene || 0].nodes.map((i) => nodes[i]));
    draco.destroy(decoder);
    return scene;
}

const nuts = loadAsset("nuts");
const sprinkles = loadAsset("sprinkles");
const strawberry = loadAsset("strawberry_cream");
for (const shape of ["round", "rectangle", "heart"]) {
    for (const count of shape === "heart" ? [1] : [1, 2, 3, 4]) {
      for (const drip of shape === "heart" ? [false] : [false, true]) {
        test(`shipped ${shape} ${count}-tier ${drip ? "drip" : "plain"} scatter follows every exposed cap`, () => {
            const cake = loadAsset(shape === "heart" ? "heart" : `tier${count}`);
            cake.traverse((mesh) => {
                if (!mesh.isMesh) return;
                const name = mesh.parent.name.toLowerCase();
                const icing = name.startsWith(`icing_${shape}`);
                mesh.visible = shape === "heart" ? name === "heart" : name.startsWith(shape) || (drip && icing);
                if (mesh.visible) mesh.userData[icing ? "cakeDrip" : "cakeBaseShape"] = icing ? true : shape;
            });
            const group = new Group();
            group.position.set(2, -0.8, -1);
            group.rotation.y = 0.7;
            group.add(cake);
            if (count > 1) { cake.position.y = -0.95; cake.scale.setScalar(0.9); cake.rotation.y = Math.PI; }
            const surface = readSurface(cake, group, shape === "round", count);
            const tiers = surface.ledges.tiers || [surface];
            assert.equal(tiers.length, count);
            const top = createCreamSurface(surface);
            const fruit = buildStrawberryFruit(strawberry, top);
            const cap = new Box3().setFromObject(top.cream);
            assert.ok(cap.min.y > surface.topY - 0.1 && cap.max.y > surface.topY);
            for (const edge of ["min", "max"]) {
                assert.ok(Math.abs(cap[edge].x - surface[edge + "X"]) < 0.02);
                assert.ok(Math.abs(cap[edge].z - surface[edge + "Z"]) < 0.02);
            }
            assert.ok(fruit.children[1].count >= 6);
            for (const piece of fruit.children) {
                assert.ok(piece.geometry.attributes.uv.count > 0);
                piece.geometry.computeBoundingBox();
                assert.ok(piece.geometry.boundingBox.min.y < 0 && piece.geometry.boundingBox.max.y > 0);
            }
            fruit.dispose();
            top.cream.geometry.dispose();
            top.cream.material.dispose();
            const scatter = buildSurfaceScatter(sprinkles, surface, "sprinkles", group);
            const originalMaterials = new Set();
            sprinkles.traverse((mesh) => { if (mesh.isMesh) originalMaterials.add(mesh.material); });
            assert.deepEqual(new Set(scatter.children.map((mesh) => mesh.material)), originalMaterials,
                "retain the full original sprinkle palette");
            const cluster = buildSurfaceScatter(nuts, surface, "nuts", group);
            group.add(scatter, cluster);
            const bounds = new Box3().setFromObject(cluster, true);
            assert.ok(!bounds.isEmpty());
            // Check vertices in cake coordinates independently using Three's raycaster.
            const levels = new Set();
            const ray = new Raycaster();
            for (const object of [scatter, cluster]) {
                for (const mesh of object.children) {
                    const positions = mesh.geometry.attributes.position;
                    assert.ok(positions.count > 0);
                    const step = Math.max(3, Math.ceil(positions.count / 300) * 3);
                    for (let i = 0; i < positions.count; i += step) {
                        const point = new Vector3().fromBufferAttribute(positions, i);
                        ray.set(group.localToWorld(new Vector3(point.x, surface.topY + 1, point.z)),
                            new Vector3(0, -1, 0).transformDirection(group.matrixWorld));
                        const hit = ray.intersectObjects(surface.meshes, false)[0];
                        assert.ok(hit, "each scatter vertex must be above cake");
                        const topY = group.worldToLocal(hit.point).y;
                        assert.ok(point.y >= topY - 0.002, `scatter must not sink: ${object === cluster ? "nuts" : "sprinkles"} ${point.toArray()} surface ${topY}`);
                        assert.ok(point.y - topY < (object === cluster ? 0.2 : 0.08), "scatter must not float");
                        const tier = tiers.reduce((a, b) => Math.abs(a.topY - topY) < Math.abs(b.topY - topY) ? a : b);
                        if (object === scatter) levels.add(tier);
                        else assert.equal(tier, surface, "nuts belong on the highest cap");
                    }
                }
            }
            assert.equal(levels.size, count, "sprinkles must cover every tier");
            // Resizing recomputes the surface and placements instead of using saved contacts.
            cake.scale.multiplyScalar(1.25);
            const resized = readSurface(cake, group, shape === "round", count);
            const resizedCluster = buildSurfaceScatter(nuts, resized, "nuts", group);
            assert.ok(resizedCluster.children.length > 0);
            assert.notDeepEqual(resizedCluster.children[0].geometry.attributes.position.array,
                cluster.children[0].geometry.attributes.position.array);
        });
      }
    }
}
