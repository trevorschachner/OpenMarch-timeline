/**
 * The Ripple tool's box (docs/timeline/ui.md UI-29), pure: a box drawn over a form, and a side or
 * corner of it pulled across. The side is the marker, and performers go when it hits them. A corner
 * goes across on the slant. All in field units.
 */
import type { XY } from "./rippleLoop";

/** A box over the field, `left` < `right` and `top` < `bottom` */
export interface Box {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

export const BOX_SIDES = [
    "left",
    "right",
    "top",
    "bottom",
    "topLeft",
    "topRight",
    "bottomLeft",
    "bottomRight",
] as const;
export type BoxSide = (typeof BOX_SIDES)[number];

/** The box with corners `a` and `b` */
export const boxBetween = (a: XY, b: XY): Box => ({
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
});

/** The box round `points`, `pad` clear of them; `null` round nobody */
export function boxRound(points: readonly XY[], pad: number): Box | null {
    if (points.length === 0) return null;
    const x = points.map((p) => p.x);
    const y = points.map((p) => p.y);
    return {
        left: Math.min(...x) - pad,
        top: Math.min(...y) - pad,
        right: Math.max(...x) + pad,
        bottom: Math.max(...y) + pad,
    };
}

export const inBox = (box: Box, p: XY): boolean =>
    p.x >= box.left && p.x <= box.right && p.y >= box.top && p.y <= box.bottom;

/** `box` at least `least` across each way, about its middle: a drag straight along a line has no height */
export function atLeast(box: Box, least: number): Box {
    const x = Math.max(0, least - (box.right - box.left)) / 2;
    const y = Math.max(0, least - (box.bottom - box.top)) / 2;
    return {
        left: box.left - x,
        top: box.top - y,
        right: box.right + x,
        bottom: box.bottom + y,
    };
}

/** The side or corner of `box` within `reach` of `p`, a corner before the sides it joins */
export function sideAt(box: Box, p: XY, reach: number): BoxSide | null {
    if (
        !inBox(
            {
                left: box.left - reach,
                top: box.top - reach,
                right: box.right + reach,
                bottom: box.bottom + reach,
            },
            p,
        )
    )
        return null;
    /** The nearer of two facing sides, when `p` is near either */
    const near = <T extends string>(
        at: number,
        [low, lowSide]: readonly [number, T],
        [high, highSide]: readonly [number, T],
    ): T | null => {
        const toLow = Math.abs(at - low);
        const toHigh = Math.abs(at - high);
        if (Math.min(toLow, toHigh) > reach) return null;
        return toLow <= toHigh ? lowSide : highSide;
    };
    const across = near(
        p.x,
        [box.left, "left" as const],
        [box.right, "right" as const],
    );
    const down = near(
        p.y,
        [box.top, "top" as const],
        [box.bottom, "bottom" as const],
    );
    if (across && down)
        return `${down}${across === "left" ? "Left" : "Right"}` as BoxSide;
    return across ?? down;
}

/** How a side goes across its box: from `from`, along the unit direction `along`, for `length` */
export interface BoxSweep {
    readonly from: XY;
    readonly along: XY;
    readonly length: number;
}

/**
 * How `side` of `box` is pulled across. A corner's marker is the slant through the two corners
 * beside it, so it covers the box evenly however long it is.
 */
export function sweepFrom(box: Box, side: BoxSide): BoxSweep {
    const width = box.right - box.left;
    const height = box.bottom - box.top;
    const is = (name: string) => side.toLowerCase().includes(name);
    const x = is("left") ? 1 : is("right") ? -1 : 0;
    const y = is("top") ? 1 : is("bottom") ? -1 : 0;
    const dx = x * (y === 0 ? 1 : height);
    const dy = y * (x === 0 ? 1 : width);
    const size = Math.hypot(dx, dy) || 1;
    const along = { x: dx / size, y: dy / size };
    return {
        from: {
            x: x < 0 ? box.right : box.left,
            y: y < 0 ? box.bottom : box.top,
        },
        along,
        length: Math.abs(along.x) * width + Math.abs(along.y) * height,
    };
}

/** How far across the marker is when it hits `p` */
export const reachedAt = ({ from, along }: BoxSweep, p: XY): number =>
    (p.x - from.x) * along.x + (p.y - from.y) * along.y;

/** Where `p` is along the marker */
const besideAt = ({ from, along }: BoxSweep, p: XY): number =>
    (p.y - from.y) * along.x - (p.x - from.x) * along.y;

/** The marker, `at` across, as a line from one edge of `box` to the other; `null` outside it */
export function markerIn(
    box: Box,
    { from, along }: BoxSweep,
    at: number,
): readonly [XY, XY] | null {
    const on = { x: from.x + along.x * at, y: from.y + along.y * at };
    const way = { x: -along.y, y: along.x };
    let first = -Infinity;
    let last = Infinity;
    for (const [p, d, low, high] of [
        [on.x, way.x, box.left, box.right],
        [on.y, way.y, box.top, box.bottom],
    ] as const) {
        if (Math.abs(d) < 1e-9) {
            if (p < low - 1e-6 || p > high + 1e-6) return null;
            continue;
        }
        const [a, b] = [(low - p) / d, (high - p) / d];
        first = Math.max(first, Math.min(a, b));
        last = Math.min(last, Math.max(a, b));
    }
    if (first > last + 1e-6) return null;
    const end = (t: number) => ({ x: on.x + way.x * t, y: on.y + way.y * t });
    return [end(first), end(last)];
}

const apart = (a: XY, b: XY): number => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Who the marker hits together, in the order it does: performers within `level` of the first of a
 * step are level with it. Each step runs on from the nearer end of the one before, back and forth
 * across the form, so any number of them in a row are neighbors (`groupsOf`).
 */
export function sweepSteps(
    sweep: BoxSweep,
    at: ReadonlyMap<number, XY>,
    level: number,
): number[][] {
    const sorted = [...at]
        .map(([id, p]) => ({
            id,
            p,
            hit: reachedAt(sweep, p),
            beside: besideAt(sweep, p),
        }))
        .sort((a, b) => a.hit - b.hit || a.id - b.id);
    const steps: (typeof sorted)[] = [];
    for (const one of sorted) {
        const step = steps[steps.length - 1];
        if (step && one.hit - step[0]!.hit <= level) step.push(one);
        else steps.push([one]);
    }
    let last: XY | null = null;
    for (const step of steps) {
        step.sort((a, b) => a.beside - b.beside || a.id - b.id);
        if (
            last &&
            apart(step[step.length - 1]!.p, last) < apart(step[0]!.p, last)
        )
            step.reverse();
        last = step[step.length - 1]!.p;
    }
    return steps.map((step) => step.map((one) => one.id));
}

/** When a side pulled by hand hit each performer, for My hand */
export interface HandHits {
    /** When it hit them, in ms */
    readonly hits: ReadonlyMap<number, number>;
    /** How far across it was let go, and when */
    readonly at: number;
    readonly ended: number;
    readonly began: number;
}

/** Let go early, the marker is over the rest of the box within this many counts */
const REST_COUNTS = 16;

/**
 * The count each performer leaves on by the pace of the hand, from 0 for the first hit: the time
 * since then in whole counts of `count` ms. Let go before the far side, the marker goes on at the
 * pace it had.
 */
export function handCounts(
    sweep: BoxSweep,
    at: ReadonlyMap<number, XY>,
    { hits, at: letGo, began, ended }: HandHits,
    count: number,
): Map<number, number> {
    const first = Math.min(...hits.values(), ended);
    const rest = Math.max(0, sweep.length - letGo);
    const pace = Math.max(
        letGo / Math.max(1, ended - began),
        rest / (REST_COUNTS * count),
    );
    const out = new Map<number, number>();
    for (const [id, p] of at) {
        const when =
            hits.get(id) ??
            ended + (pace > 0 ? (reachedAt(sweep, p) - letGo) / pace : 0);
        out.set(id, Math.max(0, Math.round((when - first) / count)));
    }
    return out;
}

/** A ripple's groups as the marker passes them again: the beat each leaves, and how far across */
export interface MarkerStop {
    readonly beat: number;
    readonly at: number;
}

/**
 * Where the marker is as the ripple plays, one stop for each beat somebody leaves on. `null` when
 * they don't leave in the order it hits them, as once shuffled.
 */
export function markerStops(
    sweep: BoxSweep,
    at: ReadonlyMap<number, XY>,
    leaves: ReadonlyMap<number, number>,
    level: number,
): MarkerStop[] | null {
    const byBeat = new Map<number, number[]>();
    for (const [id, beat] of leaves) {
        const p = at.get(id);
        if (!p) return null;
        byBeat.set(beat, [...(byBeat.get(beat) ?? []), reachedAt(sweep, p)]);
    }
    const stops = [...byBeat]
        .sort(([a], [b]) => a - b)
        .map(([beat, hits]) => ({
            beat,
            at: hits.reduce((sum, hit) => sum + hit, 0) / hits.length,
            first: Math.min(...hits),
            last: Math.max(...hits),
        }));
    // A group winding into the next rank may start level with where the one before it ended
    const inOrder = stops.every(
        (stop, i) => i === 0 || stop.first >= stops[i - 1]!.last - level,
    );
    return inOrder && stops.length > 1
        ? stops.map(({ beat, at: across }) => ({ beat, at: across }))
        : null;
}

/** How far across the marker is at `beat`: in from the side over the count before the first goes */
export function markerAt(
    stops: readonly MarkerStop[],
    length: number,
    beat: number,
): number {
    const first = stops[0]!;
    const last = stops[stops.length - 1]!;
    const all = [
        { beat: first.beat - 1, at: 0 },
        ...stops,
        { beat: last.beat + 1, at: length },
    ];
    if (beat <= all[0]!.beat) return 0;
    const next = all.findIndex((stop) => beat <= stop.beat);
    if (next === -1) return length;
    const [a, b] = [all[next - 1]!, all[next]!];
    return a.at + ((b.at - a.at) * (beat - a.beat)) / (b.beat - a.beat);
}

/** Performers further apart than this many times the usual gap aren't neighbors */
const JOIN = 1.6;

/**
 * The lines that join each group on the field, between neighbors in it. None across the form, as
 * between performers a shuffle put together.
 */
export function groupLines(
    groups: readonly (readonly number[])[],
    at: ReadonlyMap<number, XY>,
): (readonly [XY, XY])[] {
    const all = groups.flat().flatMap((id) => at.get(id) ?? []);
    if (all.length < 2 || groups.every((ids) => ids.length < 2)) return [];
    const stands = [...at.values()];
    const nearest = all
        .map((p) =>
            Math.min(...stands.map((q) => (p === q ? Infinity : apart(p, q)))),
        )
        .sort((a, b) => a - b);
    const near = nearest[Math.floor(nearest.length / 2)]! * JOIN;
    return groups.flatMap((ids) => {
        const points = ids.flatMap((id) => at.get(id) ?? []);
        return points.flatMap((a, i) =>
            points
                .slice(i + 1)
                .filter((b) => apart(a, b) <= near)
                .map((b) => [a, b] as const),
        );
    });
}
