/** Where the handle for the place both ends of a ripple meet goes (docs/timeline/ui.md UI-29), pure */
import type { MeetingSpot } from "./bothEnds";
import { fromBox, toBox, type Box } from "./rippleBox";
import type { XY } from "./rippleLoop";

/** The handle, and the line from it across those they meet at, in field units */
export interface MeetingHandle {
    readonly at: XY;
    readonly from: XY;
}

const LEVEL = 0.05;

const dot = (a: XY, b: XY): number => a.x * b.x + a.y * b.y;

/** How far from `p`, inside `box`, the way `to` goes to its edge; both along the box's axes */
const toEdge = (box: Box, p: XY, to: XY): number =>
    Math.max(
        0,
        Math.min(
            Math.abs(to.x) < 1e-9
                ? Infinity
                : ((to.x > 0 ? box.right : box.left) - p.x) / to.x,
            Math.abs(to.y) < 1e-9
                ? Infinity
                : ((to.y > 0 ? box.bottom : box.top) - p.y) / to.y,
        ),
    );

/**
 * The handle for `spot`, straight out from the line there and `clear` of everything: outside `box`, on
 * the side away from its knob; with no box, outside the curve the performers `around` stand in.
 */
export function handleAt(
    spot: MeetingSpot,
    box: Box | null,
    around: XY,
    clear: number,
): MeetingHandle {
    const across = { x: -spot.along.y, y: spot.along.x };
    if (box) {
        const p = toBox(box, spot.at);
        const n = toBox(box, across);
        const down = Math.abs(n.y) > LEVEL ? n.y > 0 : n.x > 0;
        const out = down ? n : { x: -n.x, y: -n.y };
        const back = { x: -out.x, y: -out.y };
        const on = (way: XY, far: number) =>
            fromBox(box, { x: p.x + way.x * far, y: p.y + way.y * far });
        return {
            at: on(out, toEdge(box, p, out) + clear),
            from: on(back, toEdge(box, p, back)),
        };
    }
    const outward = dot(across, {
        x: spot.at.x - around.x,
        y: spot.at.y - around.y,
    });
    const out =
        Math.abs(outward) > clear * LEVEL
            ? outward > 0
            : Math.abs(across.y) > LEVEL
              ? across.y > 0
              : across.x > 0;
    const way = out ? across : { x: -across.x, y: -across.y };
    const reach = Math.max(
        0,
        ...spot.who.map((p) =>
            dot({ x: p.x - spot.at.x, y: p.y - spot.at.y }, way),
        ),
    );
    const far = reach + clear;
    return {
        at: { x: spot.at.x + way.x * far, y: spot.at.y + way.y * far },
        from: spot.at,
    };
}
