import { useLayoutEffect } from "react";
import { useThree } from "@react-three/fiber";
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

export function RealisticLighting() {
    // Keep the reflection map alive when a tier suspends to load a new model.
    const { scene: studio, gl } = useThree();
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
    return (
        <>
            <color attach="background" args={["#FCF8EE"]} />
            <fog attach="fog" args={["#FCF8EE", 16, 28]} />
            <ambientLight intensity={0.27} />
            <hemisphereLight intensity={0.32} color="#fffaf2" groundColor="#c8956c" />
            <directionalLight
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
            <directionalLight position={[-3, 2, -6]} intensity={0.35} color="#e8f0ff" />
            <directionalLight position={[3, 2, -5]} intensity={0.4} color="#fff6eb" />
        </>
    );
}
