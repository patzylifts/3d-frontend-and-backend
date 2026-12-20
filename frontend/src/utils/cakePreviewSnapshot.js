const SNAPSHOT_PATTERN = /^data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

export function captureCakePreview({ gl, scene, camera }) {
    if (gl.getContext().isContextLost()) throw new Error("The cake preview is still loading. Please try again.");
    // Read immediately after rendering so WebGL does not need a persistent
    // drawing buffer and the snapshot uses the exact visible scene and camera.
    const tools = [];
    scene?.traverse?.(object => {
        if (object.isTransformControls && object.visible) tools.push(object);
    });
    let image;
    try {
        for (const tool of tools) tool.visible = false;
        gl.render(scene, camera);
        const canvas = gl.domElement;
        const scale = Math.min(1, 640 / Math.max(canvas.width, canvas.height));
        if (scale < 1) {
            const small = document.createElement("canvas");
            small.width = Math.round(canvas.width * scale);
            small.height = Math.round(canvas.height * scale);
            small.getContext("2d").drawImage(canvas, 0, 0, small.width, small.height);
            image = small.toDataURL("image/webp", 0.82);
        } else image = canvas.toDataURL("image/webp", 0.82);
    } finally {
        for (const tool of tools) tool.visible = true;
    }
    if (!SNAPSHOT_PATTERN.test(image)) throw new Error("The cake preview could not be captured. Please try again.");
    return image;
}

export function getCakePreviewImage(customization) {
    const image = customization?.topping_layout?._preview?.image;
    return typeof image === "string" && SNAPSHOT_PATTERN.test(image) ? image : null;
}
