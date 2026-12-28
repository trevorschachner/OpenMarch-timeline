/**
 * The Ripple tool's swipe (docs/timeline/ui.md UI-29), pure: who leaves when, read off the line
 * drawn across the performers. Each one leaves where the swipe came nearest to them, so a straight
 * swipe across a block sends it off rank by rank, and one along an arc follows the arc. A short
 * flick is enough: past its ends the swipe goes on straight.
 */
export type XY = { readonly x: number; readonly y: number };

const distance = (a: XY, b: XY): number => Math.hypot(b.x - a.x, b.y - a.y);

/** The point of `from`→`to` nearest to `p`: how far along it is (0 to 1), and how far off `p` is */
const nearestOn = (from: XY, to: XY, p: XY): { t: number; off: number } => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length2 = dx * dx + dy * dy;
    const along =
        length2 === 0
            ? 0
            : ((p.x - from.x) * dx + (p.y - from.y) * dy) / length2;
    const t = Math.min(1, Math.max(0, along));
    return { t, off: Math.hypot(p.x - from.x - t * dx, p.y - from.y - t * dy) };
};

/**
 * The swipe with the hand's wobble taken out: only the points it needs to stay within `tolerance`
 * of what was drawn, so a roughly straight swipe is straight.
 */
export function straightened(
    points: readonly XY[],
    tolerance: number,
): readonly XY[] {
    if (points.length < 3) return points;
    const first = points[0]!;
    const last = points[points.length - 1]!;
    let at = 0;
    let most = tolerance;
    for (let i = 1; i < points.length - 1; i++) {
        const { off } = nearestOn(first, last, points[i]!);
        if (off > most) {
            most = off;
            at = i;
        }
    }
    if (at === 0) return [first, last];
    return [
        ...straightened(points.slice(0, at + 1), tolerance).slice(0, -1),
        ...straightened(points.slice(at), tolerance),
    ];
}

/** How long the line through `points` is */
export const swipeLength = (points: readonly XY[]): number =>
    points.reduce(
        (sum, p, i) => (i === 0 ? 0 : sum + distance(points[i - 1]!, p)),
        0,
    );

/**
 * How far along the swipe `p` is: where the swipe comes nearest to it. Before its start is below
 * 0, and past its end more than its length, along the way it was going there.
 */
export function alongSwipe(swipe: readonly XY[], p: XY): number {
    let best = { along: 0, off: Infinity, segment: 0, t: 0 };
    let before = 0;
    for (let i = 1; i < swipe.length; i++) {
        const from = swipe[i - 1]!;
        const to = swipe[i]!;
        const length = distance(from, to);
        const { t, off } = nearestOn(from, to, p);
        if (off < best.off)
            best = { along: before + t * length, off, segment: i, t };
        before += length;
    }
    const { segment, t, along } = best;
    if (segment === 0) return 0;
    const from = swipe[segment - 1]!;
    const to = swipe[segment]!;
    const length = distance(from, to);
    if (length === 0) return along;
    const beyond =
        ((p.x - from.x) * (to.x - from.x) + (p.y - from.y) * (to.y - from.y)) /
        length;
    if (segment === 1 && t === 0) return Math.min(0, beyond);
    if (segment === swipe.length - 1 && t === 1)
        return along + Math.max(0, beyond - length);
    return along;
}

/** One group that leaves together, and how far along the swipe it is */
export interface SwipeStep {
    readonly ids: readonly number[];
    readonly along: number;
}

/**
 * Who leaves together, in the order the swipe reaches them: performers within `level` of the first
 * of a step are level with it, and go when it does.
 */
export function swipeSteps(
    swipe: readonly XY[],
    at: ReadonlyMap<number, XY>,
    level: number,
): SwipeStep[] {
    const sorted = [...at]
        .map(([id, p]) => ({ id, along: alongSwipe(swipe, p) }))
        .sort((a, b) => a.along - b.along || a.id - b.id);
    const steps: { ids: number[]; along: number }[] = [];
    for (const { id, along } of sorted) {
        const step = steps[steps.length - 1];
        if (step && along - step.along <= level) step.ids.push(id);
        else steps.push({ ids: [id], along });
    }
    return steps;
}

/** The performers the swipe passes within `reach` of: who a swipe with nobody selected takes */
export function swipedOver(
    swipe: readonly XY[],
    at: ReadonlyMap<number, XY>,
    reach: number,
): Map<number, XY> {
    const out = new Map<number, XY>();
    for (const [id, p] of at)
        for (let i = 1; i < swipe.length; i++)
            if (nearestOn(swipe[i - 1]!, swipe[i]!, p).off <= reach) {
                out.set(id, p);
                break;
            }
    return out;
}

/** Whether `p` is inside the loop `points` closes */
function inside(points: readonly XY[], p: XY): boolean {
    const above = (q: XY): boolean => q.y > p.y;
    let odd = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const a = points[i]!;
        const b = points[j]!;
        if (
            above(a) !== above(b) &&
            p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
        )
            odd = !odd;
    }
    return odd;
}

/** The gap a loop may leave between its ends, as a part of its length */
const LOOP_GAP = 0.25;
/** Fewer than this don't make a ring to swipe round */
const RING = 4;
/** How near a swipe goes to performers, on average, as a part of its reach */
const ALONG = 0.6;

/** How far `p` is from the line `points` draw */
const offLine = (points: readonly XY[], p: XY): number => {
    let best = Infinity;
    for (let i = 1; i < points.length; i++)
        best = Math.min(best, nearestOn(points[i - 1]!, points[i]!, p).off);
    return best;
};

/** Whether the loop `points` runs through all of `ring`, one after another the whole way round */
function goesAlong(
    points: readonly XY[],
    ring: readonly XY[],
    reach: number,
): boolean {
    if (ring.length < RING) return false;
    const offs = ring.map((p) => offLine(points, p));
    if (offs.some((off) => off > reach)) return false;
    if (offs.reduce((a, b) => a + b, 0) / offs.length > reach * ALONG)
        return false;
    const length =
        swipeLength(points) + distance(points[points.length - 1]!, points[0]!);
    const stops = ring.map((p) => alongSwipe(points, p)).sort((a, b) => a - b);
    const longest = stops.reduce(
        (most, at, i) =>
            Math.max(most, at - (stops[i - 1] ?? stops.at(-1)! - length)),
        0,
    );
    // Beside only one side of the loop, or two, there is a long way with nobody
    return longest <= (2 * length) / ring.length;
}

/**
 * Who a drag circles, or `null` for a swipe. It circles when it comes back to about where it began
 * with someone inside. A swipe round a ring of performers, or down one rank and back up the next,
 * does that too, so one that runs through everyone it could be about the whole way round is a
 * swipe: those selected (`about`), or whoever is inside or passed.
 */
export function circledBy(
    points: readonly XY[],
    at: ReadonlyMap<number, XY>,
    reach: number,
    about: readonly number[] = [],
): number[] | null {
    const first = points[0];
    const last = points[points.length - 1];
    if (!first || !last || points.length < 3) return null;
    if (distance(first, last) > swipeLength(points) * LOOP_GAP) return null;
    const ids = [...at].filter(([, p]) => inside(points, p)).map(([id]) => id);
    if (ids.length === 0) return null;
    const passed = swipedOver(points, at, reach);
    for (const ring of [about, [...new Set([...ids, ...passed.keys()])]])
        if (
            goesAlong(
                points,
                ring.flatMap((id) => at.get(id) ?? []),
                reach,
            )
        )
            return null;
    return ids;
}

/** The performer nearest to `p`, no further than `reach` from it */
export function nearestTo(
    p: XY,
    at: ReadonlyMap<number, XY>,
    reach: number,
): number | null {
    let best: { id: number; off: number } | null = null;
    for (const [id, q] of at) {
        const off = distance(p, q);
        if (off <= reach && (!best || off < best.off)) best = { id, off };
    }
    return best?.id ?? null;
}
