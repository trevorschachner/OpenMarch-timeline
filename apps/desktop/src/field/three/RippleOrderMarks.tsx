import { useCallback, useSyncExternalStore } from "react";
import { useRippleStore } from "@/cues/rippleStore";
import type { FieldMarchers } from "./fieldMarchers";
import { fieldToElement, useFieldViewStore } from "./fieldView";
import { ringReach } from "./selectionRing";

/** The badge's radius and its gap from the dot's ring, in screen pixels */
const BADGE_R = 8;
const BADGE_GAP = 2;

/**
 * The Ripple popover's order on the 2D field: each performer's step number in a small badge at
 * the lower right of their dot, clear of the drill number above it, while the popover is open
 * (`rippleStore`). Drawn inside `<svg data-testid="fieldOverlay">`, like the agent highlight.
 */
export function RippleOrderMarks({ marchers }: { marchers: FieldMarchers }) {
    const steps = useRippleStore((s) => s.steps);
    const view = useFieldViewStore();
    const subscribe = useCallback(
        (listener: () => void) => marchers.subscribe(listener),
        [marchers],
    );
    useSyncExternalStore(subscribe, () => marchers.version);
    if (!steps || steps.size === 0) return null;
    const reach = ringReach(view.zoom) * view.zoom + BADGE_GAP + BADGE_R;
    const offset = reach * Math.SQRT1_2;
    const marks: { id: number; x: number; y: number; step: number }[] = [];
    for (let i = 0; i < marchers.ids.length; i++) {
        const id = marchers.ids[i]!;
        const step = steps.get(id);
        if (step === undefined || marchers.hidden[i]) continue;
        const at = fieldToElement(
            view,
            marchers.positions[i * 2]!,
            marchers.positions[i * 2 + 1]!,
        );
        marks.push({ id, x: at.x + offset, y: at.y + offset, step });
    }
    return (
        <g data-testid="rippleOrderMarks" pointerEvents="none">
            {marks.map((m) => (
                <g
                    key={m.id}
                    data-testid="rippleOrderMark"
                    data-marcher-id={m.id}
                    data-step={m.step}
                >
                    <circle
                        cx={m.x}
                        cy={m.y}
                        r={BADGE_R}
                        fill="var(--color-accent)"
                    />
                    <text
                        x={m.x}
                        y={m.y}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="var(--color-text-invert)"
                        fontSize={m.step > 9 ? 8 : 10}
                        fontWeight={600}
                    >
                        {m.step}
                    </text>
                </g>
            ))}
        </g>
    );
}
