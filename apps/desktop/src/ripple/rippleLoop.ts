/**
 * The shape drawn by hand while Ripple is on (docs/timeline/ui.md UI-29), pure: its outline without the
 * hand's wobble, and who it goes round.
 */
export type XY = { readonly x: number; readonly y: number };

const distance = (a: XY, b: XY): number => Math.hypot(b.x - a.x, b.y - a.y);

/** How far `p` is from the line `from`→`to` */
function offLine(from: XY, to: XY, p: XY): number {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length2 = dx * dx + dy * dy;
    const along =
        length2 === 0
            ? 0
            : ((p.x - from.x) * dx + (p.y - from.y) * dy) / length2;
    const t = Math.min(1, Math.max(0, along));
    return Math.hypot(p.x - from.x - t * dx, p.y - from.y - t * dy);
}

/**
 * The line with the hand's wobble taken out: only the points it needs to stay within `tolerance`
 * of what was drawn.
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
        const off = offLine(first, last, points[i]!);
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

/** Who the loop `points` goes round */
export const loopedBy = (
    points: readonly XY[],
    at: ReadonlyMap<number, XY>,
): number[] => [...at].filter(([, p]) => inside(points, p)).map(([id]) => id);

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
