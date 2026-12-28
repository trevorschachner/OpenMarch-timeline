/**
 * What a drag on the field draws while Ripple is on (docs/timeline/ui.md UI-29), pure: a box from
 * where it began to where it is, or, once it comes round, a loop about some performers.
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

/** How long the line through `points` is */
const lengthOf = (points: readonly XY[]): number =>
    points.reduce(
        (sum, p, i) => (i === 0 ? 0 : sum + distance(points[i - 1]!, p)),
        0,
    );

/** The ground `points` go round, closed from the last to the first */
const areaOf = (points: readonly XY[]): number =>
    Math.abs(
        points.reduce((sum, p, i) => {
            const q = points[(i + 1) % points.length]!;
            return sum + p.x * q.y - q.x * p.y;
        }, 0),
    ) / 2;

/**
 * A box is drawn from corner to corner, at most round one corner of it (1.41 times as long). A line
 * this many times as long as the way from its start to its end has turned back: over half a circle.
 */
const ROUND = 1.75;
/**
 * Whether a drag through `points` draws a loop, not a box. `wobble` is how far a hand strays: out and
 * back again nearer to itself than that goes round nothing.
 */
export function isLoop(points: readonly XY[], wobble: number): boolean {
    const line = straightened(points, wobble);
    if (line.length < 3) return false;
    const length = lengthOf(line);
    return (
        length > ROUND * distance(line[0]!, line[line.length - 1]!) &&
        areaOf(line) > (wobble * length) / 4
    );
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
