import * as THREE from "three";

export const CAKE_TEXTURES = {
  buttercream: {
    label: "Combed Buttercream",
    baseColor: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Buttercream/BaseColor_Neutral.png",
    height: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Buttercream/Height.png",
    normal: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Buttercream/Normal.png",
    preview: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Buttercream/Preview.png",
    roughness: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Buttercream/Roughness.png",
  },
  cream: {
    label: "Cream",
    baseColor: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Cream/BaseColor.png",
    height: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Cream/Height.png",
    normal: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Cream/Normal.png",
    preview: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Cream/Preview.png",
    roughness: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Cream/Roughness.png",
  },
  drip: {
    label: "Drip",
    baseColor: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Drip/BaseColor_Neutral.png",
    height: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Drip/Height.png",
    normal: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Drip/Normal.png",
    preview: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Drip/Preview.png",
    roughness: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Drip/Roughness.png",
  },
  fondant: {
    label: "Fondant",
    baseColor: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Fondant/BaseColor_Neutral.png",
    height: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Fondant/Height.png",
    normal: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Fondant/Normal.png",
    preview: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Fondant/Preview.png",
    roughness: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Fondant/Roughness.png",
  },
};

const maps = {
    baseColor: "map", normal: "normalMap", roughness: "roughnessMap",
    height: "bumpMap",
};
const sets = new Map();
const images = new Map();

export function loadCakeMap(url, type) {
    if (!images.has(url)) {
        const request = new THREE.TextureLoader().loadAsync(url).then(texture => {
            texture.colorSpace = type === "baseColor" || type === "preview" ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            return texture;
        }).catch(error => {
            images.delete(url);
            throw error;
        });
        images.set(url, request);
    }
    return images.get(url);
}

export function loadCakeTexture(key, renderer) {
    if (!sets.has(key)) {
        const config = CAKE_TEXTURES[key];
        const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        const request = Promise.all(Object.entries(maps).map(async ([type, property]) => {
            if (!config[type]) return [property, null];
            const texture = await loadCakeMap(config[type], type);
            texture.wrapS = texture.wrapT = isFrosting(key) ? THREE.MirroredRepeatWrapping : THREE.RepeatWrapping;
            texture.repeat.setScalar(key === "fondant" ? 1.5 : 1);
            if (key === "cream") texture.offset.set(0.5, 0.5);
            texture.anisotropy = anisotropy;
            texture.channel = 0;
            return [property, texture];
        })).then(Object.fromEntries).catch(error => {
            sets.delete(key);
            throw error;
        });
        sets.set(key, request);
    }
    return sets.get(key);
}

const isFrosting = key => key === "cream" || key === "buttercream";

// Soften the shadows baked into the color maps before applying the studio lighting.
function softenFrosting(shader) {
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>",
        "#include <map_fragment>\n diffuseColor.rgb = mix(diffuse, diffuseColor.rgb, 0.55);");
}

function softenCream(shader) {
    softenFrosting(shader);
    // A dark roughness texel should still look like cream under the key light.
    shader.fragmentShader = shader.fragmentShader.replace("#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\n roughnessFactor = mix(roughness, roughnessFactor, 0.1);");
}

export function createCakeMaterials(texture, colors, envMap, underIcing = false) {
    const frosting = isFrosting(texture.applied);
    const cream = texture.applied === "cream";
    const Material = cream ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
    return colors.map(color => new Material({
        ...texture.maps,
        color,
        roughness: frosting ? 0.8 : 1, metalness: 0, envMapIntensity: 0.35, envMap,
        normalScale: new THREE.Vector2().setScalar(frosting ? 0.55 : 1),
        bumpScale: frosting ? 0.006 : 0.012,
        ...(frosting && { onBeforeCompile: softenFrosting }),
        ...(cream && {
            roughness: 0.56, clearcoat: 0.16, clearcoatRoughness: 0.48,
            sheen: 0.25, sheenColor: color, sheenRoughness: 0.7,
            normalScale: new THREE.Vector2(0.24, 0.24), bumpScale: 0.002,
            onBeforeCompile: softenCream,
        }),
        // The rectangular cake cap and icing are less than 0.0002 units apart.
        polygonOffset: underIcing, polygonOffsetFactor: 0.25, polygonOffsetUnits: 40,
    }));
}

// The GLBs pack several tiers into one primitive. Give each tier a material
// group and project the maps in cake units without changing any vertex positions.
export function prepareCakeUVs(mesh, parent, surface, finish) {
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const { position, uv } = geometry.attributes;
    const matrix = parent.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
    const levels = [...(surface.ledges.tiers ?? [surface])].reverse();
    const groups = levels.map(() => []);
    const triangle = new THREE.Triangle();
    const vertices = [triangle.a, triangle.b, triangle.c];
    const normal = new THREE.Vector3();
    const round = mesh.userData.cakeBaseShape === "round";
    const wraps = round && isFrosting(finish)
        ? levels.map(level => 2 * Math.max(1, Math.round(Math.PI * (level.maxX - level.minX) / 2))) : null;
    for (let i = 0; i < position.count; i += 3) {
        vertices.forEach((v, j) => v.fromBufferAttribute(position, i + j).applyMatrix4(matrix));
        const y = (triangle.a.y + triangle.b.y + triangle.c.y) / 3;
        const levelIndex = levels.findIndex(level => y <= level.topY + 0.005);
        const tier = levelIndex < 0 ? levels.length - 1 : levelIndex;
        groups[tier].push(i, i + 1, i + 2);
        if (!finish) continue;
        triangle.getNormal(normal);
        const cap = Math.abs(normal.y) > 0.7;
        if (wraps && !cap) {
            // Pair mirrored repeats around each tier and unwrap triangles crossing the back seam.
            const first = Math.atan2(triangle.a.x, triangle.a.z) / (2 * Math.PI);
            vertices.forEach(({ x, y, z }, j) => {
                const turn = Math.atan2(x, z) / (2 * Math.PI);
                uv.setXY(i + j, (turn + Math.round(first - turn)) * wraps[tier], y);
            });
            continue;
        }
        const side = Math.abs(normal.x) > Math.abs(normal.z);
        const circumference = 2 * Math.PI * Math.hypot(triangle.a.x, triangle.a.z);
        vertices.forEach(({ x, y, z }, j) => {
            if (cap) uv.setXY(i + j, x, -z);
            else if (round) uv.setXY(i + j, uv.getX(i + j) * circumference, y);
            else uv.setXY(i + j, side ? -z * Math.sign(normal.x) : x * Math.sign(normal.z), y);
        });
    }
    geometry.clearGroups();
    let start = 0;
    groups.forEach((indices, tier) => {
        if (indices.length) geometry.addGroup(start, indices.length, tier);
        start += indices.length;
    });
    geometry.setIndex(groups.flat());
    return geometry;
}
