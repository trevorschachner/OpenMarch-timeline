/**
 * The safe frame: a picture shape (16:9 or 2.39:1) drawn over the 3D View,
 * with everything outside it shaded, so a shot can be judged as a video of
 * that shape would show it. The editor's Cinematics workspace chooses it, and
 * the button here steps through the shapes too.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslate } from "@tolgee/react";
import { FrameCornersIcon } from "@phosphor-icons/react";
import {
    VIEW3D_SAFE_FRAMES,
    type View3dSafeFrame,
} from "@/view3d/sync/protocol";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { ToggleButton } from "./Panel";

/** Each shape's width over its height. */
export const SAFE_FRAME_ASPECT: Record<
    Exclude<View3dSafeFrame, "off">,
    number
> = {
    "16:9": 16 / 9,
    "2.39:1": 2.39,
};

/** The next safe frame, in the order the button steps through. */
export const nextSafeFrame = (frame: View3dSafeFrame): View3dSafeFrame =>
    VIEW3D_SAFE_FRAMES[
        (VIEW3D_SAFE_FRAMES.indexOf(frame) + 1) % VIEW3D_SAFE_FRAMES.length
    ]!;

/**
 * The largest box of `aspect` that fits a view, centered: its size as a share
 * of the view's width and height.
 */
export function safeFrameBox(
    aspect: number,
    viewWidth: number,
    viewHeight: number,
): { width: number; height: number } {
    if (!(viewWidth > 0) || !(viewHeight > 0)) return { width: 1, height: 1 };
    const viewAspect = viewWidth / viewHeight;
    return viewAspect > aspect
        ? { width: aspect / viewAspect, height: 1 }
        : { width: 1, height: viewAspect / aspect };
}

/** The frame itself, under the overlay's controls. Draws nothing when off. */
export function SafeFrame() {
    const frame = useView3dSyncStore((s) => s.safeFrame);
    const ref = useRef<HTMLDivElement>(null);
    // The view's size, in CSS px
    const [size, setSize] = useState({ width: 0, height: 0 });
    const shown = frame !== "off";
    useEffect(() => {
        const element = ref.current;
        if (!shown || !element) return;
        const measure = () =>
            setSize({
                width: element.clientWidth,
                height: element.clientHeight,
            });
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [shown]);
    if (frame === "off") return null;
    const box = safeFrameBox(SAFE_FRAME_ASPECT[frame], size.width, size.height);
    return (
        <div
            ref={ref}
            aria-hidden="true"
            data-testid="view3d-safe-frame"
            data-frame={frame}
            className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center overflow-hidden"
        >
            <div
                className="relative border border-white/70 shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]"
                style={{
                    width: `${box.width * 100}%`,
                    height: `${box.height * 100}%`,
                }}
            >
                <span className="text-sub absolute m-6 rounded-full bg-black/50 px-6 py-2 text-white/80">
                    {frame}
                </span>
            </div>
        </div>
    );
}

/** Steps the safe frame: off, 16:9, 2.39:1. */
export function SafeFrameButton() {
    const { t } = useTranslate();
    const frame = useView3dSyncStore((s) => s.safeFrame);
    const setFrame = useView3dSyncStore((s) => s.setSafeFrame);
    const label = t("view3d.overlay.safeFrame", {
        frame: frame === "off" ? t("view3d.overlay.safeFrameOff") : frame,
    });
    return (
        <ToggleButton
            pressed={frame !== "off"}
            onClick={() => setFrame(nextSafeFrame(frame))}
            icon={<FrameCornersIcon size={16} />}
            label={label}
            tooltip={label}
            tooltipSide="left"
            iconOnly
            testId="view3d-safe-frame-button"
        />
    );
}
