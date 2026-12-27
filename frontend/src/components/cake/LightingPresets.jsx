import { useEffect, useRef } from "react";
import { Aperture, Check, ChevronDown, Spotlight, Sun, Sunset } from "lucide-react";

const presets = [
    ["studio-neutral", "Studio Neutral", Aperture],
    ["soft-daylight", "Soft Daylight", Sun],
    ["warm-ambient", "Warm Ambient", Sunset],
    ["dramatic", "Dramatic", Spotlight],
];

export default function LightingPresets({ value, onChange, preview = false }) {
    const panel = useRef(null);
    const header = useRef(null);
    const placement = preview
        ? "top-3 right-3 max-h-[calc(100%-1.5rem)]"
        : "right-4 top-[60px] lg:top-16 max-h-[calc(100%-4rem)] [@media(max-height:420px)]:right-20";

    useEffect(() => {
        function closeOnOutsidePress(event) {
            const card = panel.current;
            if (card?.open && !card.contains(event.target)) card.open = false;
        }

        document.addEventListener("pointerdown", closeOnOutsidePress, true);
        return () => document.removeEventListener("pointerdown", closeOnOutsidePress, true);
    }, []);

    function close() {
        panel.current.open = false;
        header.current.focus({ preventScroll: true });
    }

    return (
        <details ref={panel} onKeyDown={event => {
            if (event.key === "Escape" && event.currentTarget.open) {
                event.preventDefault();
                close();
            }
        }} className={`group absolute ${placement} z-40 overflow-y-auto overscroll-contain rounded-2xl border border-[#E6DEC9] bg-[#FBF9F5] text-[#543426] shadow-md open:w-48 lg:open:w-44`}>
            <summary ref={header} className="flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center gap-2 rounded-xl px-3 text-[13px] font-bold hover:bg-[#F6EEE3] focus-visible:outline-offset-[-3px] focus-visible:outline-[#95532C] [&::-webkit-details-marker]:hidden">
                <Sun size={17} aria-hidden="true" className="text-[#995D32]" />
                <span className="sr-only group-open:not-sr-only">Lighting Presets</span>
                <ChevronDown size={14} aria-hidden="true" className="ml-auto hidden rotate-180 group-open:block" />
            </summary>
            <div role="group" aria-label="Lighting presets" className="grid gap-1 px-2.5 pb-1.5 lg:gap-1.5 lg:pb-2.5">
                {presets.map(([id, label, Icon]) => (
                    <button key={id} type="button" aria-pressed={value === id}
                        onClick={() => {
                            onChange(id);
                            close();
                        }}
                        className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg border border-[#DFD2C0] px-2 text-left text-xs font-medium hover:bg-[#F6EEE3] focus-visible:outline-[#95532C] aria-pressed:border-[#995D32] aria-pressed:bg-[#F4E8DB] aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-[#995D32] motion-safe:transition-colors [@media(pointer:fine)]:min-h-9">
                        <Icon size={15} aria-hidden="true" className="shrink-0 text-[#92572E]" />
                        {label}
                        {value === id && <Check size={14} strokeWidth={2.5} aria-hidden="true" className="ml-auto text-[#87451E]" />}
                    </button>
                ))}
            </div>
        </details>
    );
}
