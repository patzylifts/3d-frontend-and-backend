import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import CustomCakeDetails from "../CustomCakeDetails";

export default function OrderItemDetailsModal({ item, onClose }) {
    const dialogRef = useRef(null);
    const titleId = useId();

    useEffect(() => {
        if (!item) return;
        const dialog = dialogRef.current;
        const previousFocus = document.activeElement;
        const previousOverflow = document.body.style.overflow;
        dialog.showModal();
        document.body.style.overflow = "hidden";
        return () => {
            dialog.close();
            document.body.style.overflow = previousOverflow;
            if (previousFocus?.isConnected) previousFocus.focus();
        };
    }, [item]);

    if (!item) return null;

    const details = item.customization || {};
    return (
        <dialog
            ref={dialogRef}
            aria-labelledby={titleId}
            aria-modal="true"
            onCancel={(event) => { event.preventDefault(); onClose(); }}
            onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
            className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-[660px] overflow-y-auto rounded-2xl border-0 bg-white p-0 shadow-2xl backdrop:bg-black/50"
        >
            <div className="relative p-5 sm:p-6">
                <button
                    type="button"
                    autoFocus
                    onClick={onClose}
                    aria-label="Close item details"
                    className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-stone-100 text-stone-500 transition hover:bg-stone-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#C05A11]"
                >
                    <X aria-hidden="true" className="h-5 w-5" />
                </button>

                <h2 id={titleId} className="break-words pr-9 text-2xl font-bold leading-tight text-[#844414]">
                    {item.product_name || "Custom Cake"}
                </h2>
                <p className="mt-2 text-xl font-medium text-[#d67b27]">₱{Number(item.price || 0).toFixed(2)}</p>

                <CustomCakeDetails design={details} quantity={item.quantity} />
            </div>
        </dialog>
    );
}
