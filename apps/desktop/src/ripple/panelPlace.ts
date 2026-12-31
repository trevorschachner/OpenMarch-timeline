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

/** All in the window's px */
export interface PanelRoom {
    /** The button that opens it */
    readonly button: Rect;
    readonly bar: Rect;
    readonly panel: { readonly width: number; readonly height: number };
    readonly window: { readonly width: number; readonly height: number };
    /** A box round each performer */
    readonly them: readonly Rect[];
}

/**
 * The first place that covers the fewest of `them`, tried from the nearest to the bar: under it, over
 * it, beside it, then beside, under or over `them`.
 */
export function panelPlace(room: PanelRoom): PanelPlace {
    const { bar, panel, window, them } = room;
    const width = panel.width;
    const height = Math.min(panel.height, window.height - 2 * PANEL_GAP);
    const form = around(them);
    let best: PanelPlace | null = null;
    let least = Infinity;
    for (const place of placesFor(room, height, form)) {
        const at = { left: place.left, top: place.top, width, height };
        const inWindow =
            at.left >= PANEL_GAP &&
            at.top >= PANEL_GAP &&
            at.left + width <= window.width - PANEL_GAP &&
            at.top + height <= window.height - PANEL_GAP;
        if (!inWindow || overlaps(at, bar)) continue;
        const covered =
            them.filter((r) => overlaps(at, r)).length +
            // Between two that cover nobody, the one off their form too
            (form && overlaps(at, form) ? 0.5 : 0);
        if (covered >= least) continue;
        best = place;
        least = covered;
    }
    // No room anywhere off the bar, as in a very small window
    return best ?? placeUnder(bar, room, height, true);
}

/** Between `least` and `most`, or at `least` when there's no room between them */
const within = (value: number, least: number, most: number) =>
    Math.max(least, Math.min(value, most));

/** Under `r`, in the middle of the button; `inWindow`: over it where there's no room */
function placeUnder(
    r: Rect,
    { button, panel, window }: PanelRoom,
    height: number,
    inWindow = false,
): PanelPlace {
    const top = r.top + r.height + PANEL_GAP;
    return {
        left: within(
            button.left + button.width / 2 - panel.width / 2,
            PANEL_GAP,
            window.width - PANEL_GAP - panel.width,
        ),
        top: inWindow
            ? within(top, PANEL_GAP, window.height - PANEL_GAP - height)
            : top,
        holds: "top",
    };
}

/** Everywhere to try, the nearest to the bar first, in the window or not */
function placesFor(
    room: PanelRoom,
    height: number,
    form: Rect | null,
): PanelPlace[] {
    const { bar, panel, window } = room;
    const foot = bar.top + bar.height;
    const under = (r: Rect) => placeUnder(r, room, height);
    const over = (r: Rect): PanelPlace => ({
        left: under(r).left,
        top: r.top - PANEL_GAP - height,
        holds: "bottom",
    });
    const beside = (r: Rect): PanelPlace[] =>
        [
            r.left + r.width + PANEL_GAP,
            r.left - PANEL_GAP - panel.width,
        ].flatMap((left) =>
            (
                [
                    // Its foot level with the bar's, or its top
                    [foot - height, "bottom"],
                    [bar.top, "top"],
                    // Clear of a bar that reaches past `r`
                    [bar.top - PANEL_GAP - height, "bottom"],
                    [foot + PANEL_GAP, "top"],
                ] as const
            ).map(([top, holds]) => ({
                left,
                top: within(top, PANEL_GAP, window.height - PANEL_GAP - height),
                holds,
            })),
        );
    return [
        under(bar),
        over(bar),
        ...beside(bar),
        ...(form ? [...beside(form), under(form), over(form)] : []),
    ];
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
