import { useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { ContactShadows } from "@react-three/drei";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import * as THREE from "three";
import CakeModel from "./CakeModel";

export const cakeRenderer = {
    camera: { fov: 40, position: [0, 4, 5] },
    shadows: { type: THREE.PCFShadowMap },
    gl: { toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 0.93, outputColorSpace: THREE.SRGBColorSpace },
};

export function CakeScene({ children, ...props }) {
    return <>
        <CakeModel {...props} />
        {children}
        <ContactShadows position={[0, -2.3, 0]} opacity={0.18} scale={6} blur={2.5} color="#5C4033" />
    </>;
}

function light(color, intensity, position) {
    return { color: new THREE.Color(color), intensity, position: position && new THREE.Vector3(...position) };
}

const lighting = {
    "studio-neutral": {
        center: "#FCF8EE", edge: "#FCF8EE", exposure: 1.05, environment: 0.4,
        ambient: light("#E5E5E5", 0.4),
        sky: light("#FFFFFF", 0.22), ground: "#E8E1D9",
        key: light("#F8F9FA", 1.2, [-4, 6, 5]),
        fill: light("#F1EFEA", 0.5, [4, 2, 2]),
        rim: light("#FFFFFF", 0.35, [0, 5, -4]),
    },
    "soft-daylight": {
        center: "#FFFEF8", edge: "#DCE7EF", exposure: 1.08, environment: 0.54,
        ambient: light("#F2F7FF", 0.26),
        sky: light("#E0EDFF", 0.65), ground: "#EADBC8",
        key: light("#FFFDF8", 1.4, [-5, 7, 3]),
        fill: light("#DBEDFF", 0.46, [4, 3, 2]),
        rim: light("#FFF8E8", 0.42, [2, 4, -5]),
    },
    "warm-ambient": {
        center: "#FFF1D9", edge: "#DDBB99", exposure: 1, environment: 0.34,
        ambient: light("#FFE9D3", 0.36),
        sky: light("#FFF1DF", 0.36), ground: "#F8D595",
        key: light("#F8D595", 1.32, [-5, 3, 4]),
        fill: light("#F59E0B", 0.38, [4, 2, 3]),
        rim: light("#FDE68A", 0.6, [3, 3, -4]),
    },
    dramatic: {
        center: "#595C62", edge: "#101114", exposure: 0.94, environment: 0.18,
        ambient: light("#D4D4D4", 0.12),
        sky: light("#E0EDFF", 0.13), ground: "#837D78",
        key: light("#FFF9EF", 1.5, [-6, 6, 2]),
        fill: light("#D6E3FF", 0.16, [4, 1, 3]),
        rim: light("#FFFFFF", 0.95, [3, 4, -5]),
    },
};

function blendLight(source, target, amount) {
    source.color.lerp(target.color, amount);
    source.intensity = THREE.MathUtils.lerp(source.intensity, target.intensity, amount);
    if (target.position) source.position.lerp(target.position, amount);
}

export function RealisticLighting({ preset }) {
    // Keep the reflection map alive when a tier suspends to load a new model.
    const { scene: studio, gl, invalidate, frameloop } = useThree();
    const ambient = useRef(null);
    const sky = useRef(null);
    const key = useRef(null);
    const fill = useRef(null);
    const rim = useRef(null);
    const backdrop = useRef(null);
    const remaining = useRef(0);
    const interactive = Boolean(preset);
    useLayoutEffect(() => {
        if (studio.environment) return;
        const room = new RoomEnvironment();
        // Keep the large front softbox off the compass axes and opposite the key.
        room.rotation.y = -1.1;
        const generator = new THREE.PMREMGenerator(gl);
        const environment = generator.fromScene(room, 0.12, 0.1, 100, { size: 64 });
        room.dispose();
        generator.dispose();
        const intensity = studio.environmentIntensity;
        studio.environment = environment.texture;
        studio.environmentIntensity = 0.4;
        return () => {
            studio.environment = null;
            studio.environmentIntensity = intensity;
            environment.dispose();
        };
    }, [gl, studio]);

    useLayoutEffect(() => {
        if (!interactive) return;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 256;
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.generateMipmaps = false;
        texture.minFilter = THREE.LinearFilter;
        const exposure = gl.toneMappingExposure;
        const background = studio.background;
        studio.background = texture;
        backdrop.current = { texture, context: canvas.getContext("2d"), edge: new THREE.Color(), first: true };
        return () => {
            studio.background = background;
            gl.toneMappingExposure = exposure;
            texture.dispose();
            backdrop.current = null;
        };
    }, [gl, studio, interactive]);

    useLayoutEffect(() => {
        if (!preset) return;
        remaining.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 0.3;
        invalidate();
    }, [preset, invalidate]);

    useFrame((_, delta) => {
        const background = backdrop.current;
        if (!background || remaining.current < 0) return;
        const target = lighting[preset];
        const time = remaining.current;
        const done = background.first || time <= delta;
        // Ease out from the current values, including during rapid preset changes.
        const amount = done ? 1 : 1 - (1 - delta / time) ** 3;
        remaining.current = done ? -1 : time - delta;
        if (!done && frameloop === "demand") invalidate();
        background.first = false;
        blendLight(ambient.current, target.ambient, amount);
        blendLight(sky.current, target.sky, amount);
        blendLight(key.current, target.key, amount);
        blendLight(fill.current, target.fill, amount);
        blendLight(rim.current, target.rim, amount);
        sky.current.groundColor.lerp(new THREE.Color(target.ground), amount);
        gl.toneMappingExposure = THREE.MathUtils.lerp(gl.toneMappingExposure, target.exposure, amount);
        studio.environmentIntensity = THREE.MathUtils.lerp(studio.environmentIntensity, target.environment, amount);

        const { context, texture, edge } = background;
        studio.fog.color.lerp(new THREE.Color(target.center), amount);
        edge.lerp(new THREE.Color(target.edge), amount);
        const gradient = context.createRadialGradient(128, 55, 0, 128, 55, 161);
        gradient.addColorStop(0, studio.fog.color.getStyle());
        gradient.addColorStop(1, edge.getStyle());
        context.fillStyle = gradient;
        context.fillRect(0, 0, 256, 256);
        texture.needsUpdate = true;
    });
    return (
        <>
            {!interactive && <color attach="background" args={["#FCF8EE"]} />}
            <fog attach="fog" args={["#FCF8EE", 16, 28]} />
            <ambientLight ref={ambient} intensity={0.27} />
            <hemisphereLight ref={sky} intensity={0.32} color="#fffaf2" groundColor="#c8956c" />
            <directionalLight
                ref={key}
                position={[5, 8, 4.25]}
                intensity={0.9}
                color="#FFF6EB"
                castShadow
                shadow-mapSize-width={2048}
                shadow-mapSize-height={2048}
                shadow-bias={-0.00015}
                shadow-normalBias={0.003}
                shadow-radius={3}
                shadow-camera-near={0.5}
                shadow-camera-far={30}
                shadow-camera-left={-3}
                shadow-camera-right={3}
                shadow-camera-top={3}
                shadow-camera-bottom={-3}
            />
            <directionalLight ref={fill} position={[-3, 2, -6]} intensity={0.35} color="#e8f0ff" />
            <directionalLight ref={rim} position={[3, 2, -5]} intensity={0.4} color="#fff6eb" />
        </>
    );
}
