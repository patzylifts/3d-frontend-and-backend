// src/components/admin/CakePreview3D.jsx
import { Suspense, useEffect, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { CakeScene, cakeRenderer, RealisticLighting } from "../cake/CakeStudio";
import LightingPresets from "../cake/LightingPresets";
import { CustomizationProvider, useCustomization } from "../../contexts/Customization";
import { cakeBaseId, preloadCakeAsset } from "../cake/cakeAssets";
import { ToppingDragProvider } from "../ToppingDragControls";

export default function CakePreview3D({ customization }) {
    return <CustomizationProvider initialState={customization} readOnly>
        <ToppingDragProvider><InteractiveCakePreview /></ToppingDragProvider>
    </CustomizationProvider>;
}

function InteractiveCakePreview() {
    const { form, designStyle, selectedTierIndex, selectedDecorations, singleCandle, numberCandle,
        chocolate, cherry, nuts, balls, sprinkles, cakeTexture, loadingDecorations } = useCustomization();
    useEffect(() => {
        const assets = new Set(["stand", cakeBaseId(form, selectedTierIndex, designStyle), ...selectedDecorations]);
        for (const [id, enabled] of Object.entries({ candle_single: singleCandle, candle_number: numberCandle,
            chocolate, cherry, nuts, balls, sprinkles })) if (enabled) assets.add(id);
        for (const id of assets) if (id !== "floral") preloadCakeAsset(id);
    }, [form, selectedTierIndex, designStyle, selectedDecorations, singleCandle, numberCandle, chocolate, cherry, nuts, balls, sprinkles]);
    const [isReady, setIsReady] = useState(false);
    const [lightingPreset, setLightingPreset] = useState("studio-neutral");
    const cakeGroupRef = useRef(null);
    const controlsRef = useRef(null);

    const loading = !isReady || cakeTexture.loading || loadingDecorations.length > 0;
    return (
        <div className="relative h-full w-full bg-[#FCF8EE]">
            {loading && (
                <div
                    role="status"
                    aria-live="polite"
                    className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-[#FCF8EE]/90"
                >
                    <span className="sr-only">Loading custom cake preview</span>
                    <div className="size-10 motion-safe:animate-spin rounded-full border-4 border-[#F3E5D0] border-l-[#C05A11]" />
                </div>
            )}
            <Canvas frameloop="demand" dpr={[1, 1.5]} {...cakeRenderer}>
                <RealisticLighting preset={lightingPreset} />
                <Suspense fallback={null}>
                    <CakeScene selectedTierIndex={selectedTierIndex} cakeGroupRef={cakeGroupRef}
                        controlsRef={controlsRef} onReady={setIsReady} readOnlyToppings />
                </Suspense>
                <OrbitControls
                    makeDefault ref={controlsRef}
                    enablePan={false}
                    minDistance={3}
                    maxDistance={12}
                    minPolarAngle={Math.PI / 6}
                    maxPolarAngle={Math.PI / 2}
                    target={[0, 1.2, 0]}
                />
            </Canvas>
            <LightingPresets preview value={lightingPreset} onChange={setLightingPreset} />
        </div>
    );
}
