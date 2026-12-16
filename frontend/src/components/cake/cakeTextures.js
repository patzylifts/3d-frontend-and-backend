import * as THREE from "three";

export const CAKE_TEXTURES = {
  buttercream: {
    label: "Buttercream",
    baseColor: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Buttercream/BaseColor_Neutral.png",
    height: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Buttercream/Height.png",
    normal: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Buttercream/Normal.png",
    preview: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Buttercream/Preview.png",
    roughness: "https://cdn.jsdelivr.net/gh/patzylifts/texture-assets@main/Buttercream/Roughness.png",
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
            texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
            texture.repeat.setScalar(key === "fondant" ? 1.5 : 1);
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

export function createCakeMaterials(texture, colors, envMap, underIcing = false) {
    return colors.map(color => new THREE.MeshStandardMaterial({
        ...texture.maps,
        color,
        roughness: 1, metalness: 0, bumpScale: 0.012, envMapIntensity: 0.35, envMap,
        // The rectangular cake cap and icing are less than 0.0002 units apart.
        polygonOffset: underIcing, polygonOffsetFactor: 0.25, polygonOffsetUnits: 40,
    }));
}

// The GLBs pack several tiers into one primitive. Give each tier a material
// group and project the maps in cake units without changing any vertex positions.
export function prepareCakeUVs(mesh, parent, surface, project = true) {
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const { position, uv } = geometry.attributes;
    const matrix = parent.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
    const levels = [...(surface.ledges.tiers ?? [surface])].reverse();
    const groups = levels.map(() => []);
    const triangle = new THREE.Triangle();
    const vertices = [triangle.a, triangle.b, triangle.c];
    const normal = new THREE.Vector3();
    const round = mesh.userData.cakeBaseShape === "round";
    for (let i = 0; i < position.count; i += 3) {
        vertices.forEach((v, j) => v.fromBufferAttribute(position, i + j).applyMatrix4(matrix));
        const y = (triangle.a.y + triangle.b.y + triangle.c.y) / 3;
        const tier = levels.findIndex(level => y <= level.topY + 0.005);
        groups[tier < 0 ? levels.length - 1 : tier].push(i, i + 1, i + 2);
        if (!project) continue;
        triangle.getNormal(normal);
        const cap = Math.abs(normal.y) > 0.7;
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
