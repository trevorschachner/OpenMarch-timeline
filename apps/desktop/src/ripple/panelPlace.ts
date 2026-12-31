/**
 * Where a panel of the Ripple bar's opens (docs/timeline/ui.md UI-29): next to the bar, off the
 * performers it changes. The bar can be on any side of them, so no one side always works.
 */
import { overlaps, type Rect } from "@/components/canvas/fieldLayers";

/** Between the panel and the bar or the performers, and from the window's edge */
export const PANEL_GAP = 8;

export interface PanelPlace {
    readonly left: number;
    readonly top: number;
    /** The edge that stays where it is when the panel gets taller or shorter */
    readonly holds: "top" | "bottom";
}

/**
 * The first place that covers the fewest of `them`, tried from the nearest to the bar: under it, over
 * it, beside it, then beside, under or over `them`. All in the window's px.
 */
export function panelPlace({
    button,
    bar,
    panel,
    window: { width, height },
    them,
}: {
    /** The button that opens it */
    button: Rect;
    bar: Rect;
    panel: { readonly width: number; readonly height: number };
    window: { readonly width: number; readonly height: number };
    /** A box round each performer */
    them: readonly Rect[];
}): PanelPlace {
    const w = panel.width;
    const h = Math.min(panel.height, height - 2 * PANEL_GAP);
    const acrossTo = (left: number) =>
        Math.max(PANEL_GAP, Math.min(left, width - PANEL_GAP - w));
    const downTo = (top: number) =>
        Math.max(PANEL_GAP, Math.min(top, height - PANEL_GAP - h));

    const middle = acrossTo(button.left + button.width / 2 - w / 2);
    const under = (r: Rect): PanelPlace => ({
        left: middle,
        top: r.top + r.height + PANEL_GAP,
        holds: "top",
    });
    const over = (r: Rect): PanelPlace => ({
        left: middle,
        top: r.top - PANEL_GAP - h,
        holds: "bottom",
    });
    const beside = (r: Rect): PanelPlace[] =>
        [r.left + r.width + PANEL_GAP, r.left - PANEL_GAP - w].flatMap(
            (left): PanelPlace[] => [
                // Its foot level with the bar's, or its top
                {
                    left,
                    top: downTo(bar.top + bar.height - h),
                    holds: "bottom",
                },
                { left, top: downTo(bar.top), holds: "top" },
            ],
        );
    const form = around(them);
    const places = [
        under(bar),
        over(bar),
        ...beside(bar),
        ...(form ? [...beside(form), under(form), over(form)] : []),
    ].filter(({ left, top }) => {
        const at = { left, top, width: w, height: h };
        return (
            left >= PANEL_GAP &&
            top >= PANEL_GAP &&
            left + w <= width - PANEL_GAP &&
            top + h <= height - PANEL_GAP &&
            !overlaps(at, bar)
        );
    });

    let best: PanelPlace | null = null;
    let least = Infinity;
    for (const place of places) {
        const at = { left: place.left, top: place.top, width: w, height: h };
        const covered =
            them.filter((r) => overlaps(at, r)).length +
            // Between two that cover nobody, the one off their form too
            (form && overlaps(at, form) ? 0.5 : 0);
        if (covered >= least) continue;
        best = place;
        least = covered;
    }
    // No room anywhere off the bar, as in a very small window
    return (
        best ?? {
            left: middle,
            top: downTo(bar.top + bar.height + PANEL_GAP),
            holds: "top",
        }
    );
}

function around(rects: readonly Rect[]): Rect | null {
    if (rects.length === 0) return null;
    const left = Math.min(...rects.map((r) => r.left));
    const top = Math.min(...rects.map((r) => r.top));
    return {
        left,
        top,
        width: Math.max(...rects.map((r) => r.left + r.width)) - left,
        height: Math.max(...rects.map((r) => r.top + r.height)) - top,
    };
}
