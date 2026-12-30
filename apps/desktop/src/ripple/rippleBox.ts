/**
 * The Ripple tool's box (docs/timeline/ui.md UI-29), pure: a box drawn over a form, at any angle, and
 * a side or corner of it pulled across. The side is the marker, and performers go when it hits them.
 * A corner goes across on the slant. Round a shape drawn by hand the marker is the shape's own near
 * edge, so a V or an arc goes across as drawn. All in field units.
 */
import type { XY } from "./rippleLoop";

/** A box over the field, `left` < `right` and `top` < `bottom` */
export interface Box {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    /** How far the box is turned, in radians clockwise: its sides are measured along axes turned as much */
    readonly turn?: number;
}

/** `p` turned `by` radians clockwise about the field's origin */
const turned = (p: XY, by: number): XY =>
    by === 0
        ? p
        : {
              x: p.x * Math.cos(by) - p.y * Math.sin(by),
              y: p.x * Math.sin(by) + p.y * Math.cos(by),
          };

/** `p` along the box's own axes */
const toBox = (box: Box, p: XY): XY => turned(p, -(box.turn ?? 0));

/** A point along the box's own axes, on the field */
export const fromBox = (box: Box, p: XY): XY => turned(p, box.turn ?? 0);

export const middleOf = (box: Box): XY =>
    fromBox(box, {
        x: (box.left + box.right) / 2,
        y: (box.top + box.bottom) / 2,
    });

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

/** The box turned `turn` round `points`, `pad` clear of them; `null` round nobody */
export function boxRound(
    points: readonly XY[],
    pad: number,
    turn = 0,
): Box | null {
    if (points.length === 0) return null;
    const along = points.map((p) => turned(p, -turn));
    const x = along.map((p) => p.x);
    const y = along.map((p) => p.y);
    return {
        ...(turn === 0 ? {} : { turn }),
        left: Math.min(...x) - pad,
        top: Math.min(...y) - pad,
        right: Math.max(...x) + pad,
        bottom: Math.max(...y) + pad,
    };
}

export function inBox(box: Box, on: XY): boolean {
    const p = toBox(box, on);
    return (
        p.x >= box.left &&
        p.x <= box.right &&
        p.y >= box.top &&
        p.y <= box.bottom
    );
}

/** `box` at least `least` across each way, about its middle: a drag straight along a line has no height */
export function atLeast(box: Box, least: number): Box {
    const x = Math.max(0, least - (box.right - box.left)) / 2;
    const y = Math.max(0, least - (box.bottom - box.top)) / 2;
    return {
        ...box,
        left: box.left - x,
        top: box.top - y,
        right: box.right + x,
        bottom: box.bottom + y,
    };
}

/** `box` with `by` more on every side */
export function padded(box: Box, by: number): Box {
    return {
        ...box,
        left: box.left - by,
        top: box.top - by,
        right: box.right + by,
        bottom: box.bottom + by,
    };
}

/** `box`, stretched as far as it takes to have all of `points` in it */
export function boxTaking(box: Box, points: readonly XY[]): Box {
    const on = points.map((p) => toBox(box, p));
    const x = on.map((p) => p.x);
    const y = on.map((p) => p.y);
    return {
        ...box,
        left: Math.min(box.left, ...x),
        top: Math.min(box.top, ...y),
        right: Math.max(box.right, ...x),
        bottom: Math.max(box.bottom, ...y),
    };
}

/** The side or corner of `box` within `reach` of `p`, a corner before the sides it joins */
export function sideAt(box: Box, on: XY, reach: number): BoxSide | null {
    if (
        !inBox(
            {
                ...box,
                left: box.left - reach,
                top: box.top - reach,
                right: box.right + reach,
                bottom: box.bottom + reach,
            },
            on,
        )
    )
        return null;
    const p = toBox(box, on);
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

/** The knob that turns `box`: its stem's foot on the back side, and itself `away` from it */
export const knobOf = (
    box: Box,
    away: number,
): { readonly stem: XY; readonly at: XY } => {
    const x = (box.left + box.right) / 2;
    return {
        stem: fromBox(box, { x, y: box.top }),
        at: fromBox(box, { x, y: box.top - away }),
    };
};

/** How a side goes across its box: from `from`, along the unit direction `along`, for `length` */
export interface BoxSweep {
    readonly from: XY;
    readonly along: XY;
    readonly length: number;
    /** The shape drawn by hand whose near edge goes across; without one the side does, straight */
    readonly outline?: readonly XY[];
}

/**
 * How `side` of `box` is pulled across. A corner's marker is the slant through the two corners
 * beside it, so it covers the box evenly however long it is. Of a shape drawn by hand (`outline`) its
 * own edge on that side goes across.
 */
export function sweepFrom(
    box: Box,
    side: BoxSide,
    outline?: readonly XY[],
): BoxSweep {
    const width = box.right - box.left;
    const height = box.bottom - box.top;
    const is = (name: string) => side.toLowerCase().includes(name);
    const x = is("left") ? 1 : is("right") ? -1 : 0;
    const y = is("top") ? 1 : is("bottom") ? -1 : 0;
    const dx = x * (y === 0 ? 1 : height);
    const dy = y * (x === 0 ? 1 : width);
    const size = Math.hypot(dx, dy) || 1;
    const way = { x: dx / size, y: dy / size };
    const straight = {
        from: fromBox(box, {
            x: x < 0 ? box.right : box.left,
            y: y < 0 ? box.bottom : box.top,
        }),
        along: fromBox(box, way),
        length: Math.abs(way.x) * width + Math.abs(way.y) * height,
    };
    if (!outline) return straight;
    const across = edgeOf(straight, outline).map(({ near, far }) => far - near);
    return { ...straight, outline, length: Math.max(0, ...across) };
}

/** How far `p` is from the side a sweep starts at, the way it goes */
export const acrossAt = (
    { from, along }: Pick<BoxSweep, "from" | "along">,
    p: XY,
): number => (p.x - from.x) * along.x + (p.y - from.y) * along.y;

/** Where a line along the sweep, `beside` its start, first goes into `outline` and last leaves it */
function edgeAt(
    sweep: Pick<BoxSweep, "from" | "along">,
    outline: readonly XY[],
    beside: number,
): { readonly near: number; readonly far: number } | null {
    let near = Infinity;
    let far = -Infinity;
    outline.forEach((a, i) => {
        const b = outline[(i + 1) % outline.length]!;
        const [p, q] = [besideAt(sweep, a), besideAt(sweep, b)];
        if (beside < Math.min(p, q) || beside > Math.max(p, q)) return;
        const [u, v] = [acrossAt(sweep, a), acrossAt(sweep, b)];
        const ends =
            Math.abs(q - p) < 1e-9
                ? [u, v]
                : [u + ((v - u) * (beside - p)) / (q - p)];
        near = Math.min(near, ...ends);
        far = Math.max(far, ...ends);
    });
    return near <= far ? { near, far } : null;
}

/** How finely the edge of a shape drawn by hand is followed: this many places along it */
const EDGE_STOPS = 64;

/** The near and far edge of `outline` for a sweep, from one end of the marker to the other */
function edgeOf(
    sweep: Pick<BoxSweep, "from" | "along">,
    outline: readonly XY[],
): { readonly beside: number; readonly near: number; readonly far: number }[] {
    const corners = outline.map((p) => besideAt(sweep, p));
    const [low, high] = [Math.min(...corners), Math.max(...corners)];
    const places = Array.from(
        { length: EDGE_STOPS + 1 },
        (_, i) => low + ((high - low) * i) / EDGE_STOPS,
    );
    return [...new Set([...places, ...corners])]
        .sort((a, b) => a - b)
        .flatMap((beside) => {
            const edge = edgeAt(sweep, outline, beside);
            return edge ? [{ beside, ...edge }] : [];
        });
}

/** How far across the marker is when it hits `p` */
export function reachedAt(sweep: BoxSweep, p: XY): number {
    const across = acrossAt(sweep, p);
    if (!sweep.outline) return across;
    // Beyond the ends of the shape its edge goes on straight
    return (
        across - (edgeAt(sweep, sweep.outline, besideAt(sweep, p))?.near ?? 0)
    );
}

/** Where `p` is along the marker */
function besideAt(
    { from, along }: Pick<BoxSweep, "from" | "along">,
    p: XY,
): number {
    return (p.y - from.y) * along.x - (p.x - from.x) * along.y;
}

/**
 * The marker, `at` across, as lines on the field: from one edge of `box` to the other, or as much of
 * a hand-drawn shape's near edge as is still inside it
 */
export function markerIn(
    box: Box,
    sweep: BoxSweep,
    at: number,
): (readonly XY[])[] {
    const { from, along, outline } = sweep;
    const on = (across: number, beside: number): XY => ({
        x: from.x + along.x * across - along.y * beside,
        y: from.y + along.y * across + along.x * beside,
    });
    if (outline) {
        const lines: XY[][] = [[]];
        for (const { beside, near, far } of edgeOf(sweep, outline)) {
            if (near + at <= far + 1e-6)
                lines[lines.length - 1]!.push(on(near + at, beside));
            else if (lines[lines.length - 1]!.length > 0) lines.push([]);
        }
        return lines.filter((line) => line.length > 1);
    }
    const start = toBox(box, on(at, 0));
    const way = turned({ x: -along.y, y: along.x }, -(box.turn ?? 0));
    let first = -Infinity;
    let last = Infinity;
    for (const [p, d, low, high] of [
        [start.x, way.x, box.left, box.right],
        [start.y, way.y, box.top, box.bottom],
    ] as const) {
        if (Math.abs(d) < 1e-9) {
            if (p < low - 1e-6 || p > high + 1e-6) return [];
            continue;
        }
        const [a, b] = [(low - p) / d, (high - p) / d];
        first = Math.max(first, Math.min(a, b));
        last = Math.min(last, Math.max(a, b));
    }
    return first > last + 1e-6 ? [] : [[on(at, first), on(at, last)]];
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

/** When a side pulled by hand hit each performer, for My speed */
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

/** How far apart neighbors stand at most, for performers `own` in the form `at` */
function neighborsWithin(
    own: ReadonlyMap<number, XY>,
    at: ReadonlyMap<number, XY>,
): number {
    const stands = [...at.values()];
    const nearest = [...own.values()]
        .map((p) =>
            Math.min(...stands.map((q) => (p === q ? Infinity : apart(p, q)))),
        )
        .sort((a, b) => a - b);
    return (nearest[Math.floor(nearest.length / 2)] ?? 0) * JOIN;
}

/** `at` for just `ids` */
const standing = (
    ids: readonly number[],
    at: ReadonlyMap<number, XY>,
): Map<number, XY> =>
    new Map(
        ids.flatMap((id) => {
            const p = at.get(id);
            return p ? [[id, p] as const] : [];
        }),
    );

/**
 * The lines that join each group on the field, between neighbors in it. None across the form, as
 * between performers a shuffle put together.
 */
export function groupLines(
    groups: readonly (readonly number[])[],
    at: ReadonlyMap<number, XY>,
): (readonly [XY, XY])[] {
    if (groups.every((ids) => ids.length < 2)) return [];
    const near = neighborsWithin(standing(groups.flat(), at), at);
    return groups.flatMap((ids) => {
        const points = [...standing(ids, at).values()];
        return points.flatMap((a, i) =>
            points
                .slice(i + 1)
                .filter((b) => apart(a, b) <= near)
                .map((b) => [a, b] as const),
        );
    });
}

/** Whether `order` mostly goes from neighbor to neighbor, so a line through it can be followed */
export function runsThrough(
    order: readonly number[],
    at: ReadonlyMap<number, XY>,
): boolean {
    const own = standing(order, at);
    const points = [...own.values()];
    const near = neighborsWithin(own, own);
    const jumps = points.filter(
        (p, i) => i > 0 && apart(p, points[i - 1]!) > near,
    );
    return points.length > 1 && jumps.length <= (points.length - 1) / 3;
}
