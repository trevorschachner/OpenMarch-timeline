import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import { prefersReducedMotion } from "@/components/timeline/reducedMotion";
import type { FieldMarchers } from "@/field/three/fieldMarchers";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { DEFAULT_RIPPLE } from "@/timeline/moveRipple";
import { editingPositionAt } from "@/timeline/timelineIsolationPlan";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { useRippleStore } from "./rippleStore";
import type { XY } from "./rippleLoop";

/** Where each performer the side has hit is by `now`, on the way they go */
function goneBy(now: number): Map<number, XY> | null {
    const { drag, target } = useRippleStore.getState();
    const { resolver } = useTimelineResolverStore.getState();
    if (drag?.kind !== "pull" || !target || !resolver) return null;
    const counts = target.ripple?.counts ?? DEFAULT_RIPPLE.counts;
    const out = new Map<number, XY>();
    for (const [id, hit] of drag.hits) {
        const window = target.windows.get(id);
        if (!window) continue;
        const done = Math.min(1, (now - hit) / (counts * drag.countMs));
        const beat = window.start + (window.end - window.start) * done;
        try {
            const [x, y] = editingPositionAt(resolver, id, beat);
            out.set(id, { x, y });
        } catch {
            // Not in the show at this beat
        }
    }
    return out;
}

/**
 * Performers set off as the side pulled across them hits them (UI-29), and stand where they were
 * again once it's let go, for the ripple to play. Drawn only: nothing is saved here. With reduced
 * motion they stay put, and so they do where the field isn't showing where they leave from.
 */
export function RippleMarchers({ marchers }: { marchers: FieldMarchers }) {
    const invalidate = useThree((s) => s.invalidate);
    const pulling = useRippleStore((s) => s.drag?.kind === "pull");
    const held = useTimelineSelectionStore((s) => s.fieldHold !== null);
    const going = pulling && held && !prefersReducedMotion();
    useEffect(() => {
        if (!going) return;
        let frame = 0;
        const tick = () => {
            const gone = goneBy(performance.now());
            if (gone) marchers.setOverrides(gone);
            invalidate();
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => {
            cancelAnimationFrame(frame);
            marchers.setOverrides(null);
            invalidate();
        };
    }, [going, marchers, invalidate]);
    return null;
}
