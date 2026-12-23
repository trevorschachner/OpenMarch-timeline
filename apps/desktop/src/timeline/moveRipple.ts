import { SHOW_START_BEAT } from "./timeMap";

/**
 * Ripples: a move whose performers leave one after another. Nothing about a ripple is stored but
 * the counts each performer leaves and arrives on (its rows walk their whole path in their own
 * counts, spec R-5′), so everything here is read back from those: who goes when, how far apart
 * they leave, and how long each moves. Pure.
 *
 * Beats are moments, the starts of counts. Counts are said as they are taught: a performer leaving
 * with the page leaves on 1, and one moving 4 counts arrives on 5.
 */

/** How a ripple's performers follow each other */
export interface RippleTiming {
    /** The beat the first one leaves on */
    readonly start: number;
    /** Counts between one leaving and the next; 0 sends everyone together */
    readonly gap: number;
    /** Counts each one moves */
    readonly counts: number;
}

/** What a new ripple starts with: one count apart, four counts each */
export const DEFAULT_RIPPLE = { gap: 1, counts: 4 } as const;

export const MAX_RIPPLE_GAP = 16;
export const MAX_RIPPLE_COUNTS = 64;

/** The counts one performer moves over, `[start, end)` */
export interface RippleWindow {
    readonly start: number;
    readonly end: number;
}

/** The moment a page's first count starts, for the page box `box` (beat 0 has no length) */
export const firstCount = (box: { readonly start: number }): number =>
    Math.max(box.start, SHOW_START_BEAT);

/** The count of the page `box` the moment `beat` starts, as it is taught: 1 with the page */
export const taughtCount = (
    beat: number,
    box: { readonly start: number },
): number => beat - firstCount(box) + 1;

/**
 * The count of the page it falls in that the moment `beat` starts, among the page boxes `boxes` in
 * show order: a performer leaving with page 3 leaves on 1, and one before it on the last counts of
 * page 2. Past the last page the counts go on.
 */
export const countOn = (
    beat: number,
    boxes: readonly RippleWindow[],
): number => {
    const box =
        boxes.find((b) => beat >= firstCount(b) && beat < b.end) ??
        boxes[boxes.length - 1];
    return box ? taughtCount(beat, box) : beat;
};

/** Each performer's counts; those in one step of `order` go together. */
export function rippleWindows(
    order: readonly (readonly number[])[],
    { start, gap, counts }: RippleTiming,
): Map<number, RippleWindow> {
    const out = new Map<number, RippleWindow>();
    order.forEach((step, i) => {
        const leave = start + i * gap;
        for (const id of step)
            out.set(id, { start: leave, end: leave + counts });
    });
    return out;
}

/** A ripple as its rows tell it */
export interface ReadRipple {
    /** Who leaves together, in the order they leave */
    readonly order: readonly (readonly number[])[];
    /** The beat each performer leaves on */
    readonly leaves: ReadonlyMap<number, number>;
    readonly start: number;
    readonly end: number;
    /** Counts apart, or `null` where they differ */
    readonly gap: number | null;
    /** Counts each one moves, or `null` where they differ */
    readonly counts: number | null;
}

/** Reads a ripple back from its performers' counts; `null` with nobody in it. */
export function readRipple(
    rows: readonly (RippleWindow & { readonly marcherId: number })[],
): ReadRipple | null {
    if (rows.length === 0) return null;
    const steps = new Map<number, number[]>();
    for (const row of [...rows].sort(
        (a, b) => a.start - b.start || a.marcherId - b.marcherId,
    ))
        steps.set(row.start, [...(steps.get(row.start) ?? []), row.marcherId]);
    const starts = [...steps.keys()];
    const same = (values: readonly number[]): number | null =>
        values.every((v) => v === values[0]) ? values[0]! : null;
    return {
        order: [...steps.values()],
        leaves: new Map(rows.map((r) => [r.marcherId, r.start])),
        start: starts[0]!,
        end: Math.max(...rows.map((r) => r.end)),
        gap:
            starts.length === 1
                ? 0
                : same(starts.slice(1).map((s, i) => s - starts[i]!)),
        counts: same(rows.map((r) => r.end - r.start)),
    };
}

/** One of a performer's rows, as `ripplePages` reads it */
export interface PagedRow extends RippleWindow {
    readonly id: number;
    /** It is in a ripple */
    readonly whole: boolean;
}

const overlapOf = (a: RippleWindow, b: RippleWindow): number =>
    Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));

/**
 * The page each of one performer's ripples is on, as an index into `boxes`, by row id. A ripple
 * may start before its page and run far past it, so what it covers doesn't say: a page the
 * performer has the page's own move on isn't a ripple's, and the ripples take the rest in order,
 * each a page it runs over, sharing as many counts with them as they can.
 */
export function ripplePages(
    rows: readonly PagedRow[],
    boxes: readonly RippleWindow[],
): Map<number, number> {
    const taken = new Set(
        rows.filter((r) => !r.whole).map((r) => `${r.start}:${r.end}`),
    );
    const free = boxes.flatMap((box, index) =>
        taken.has(`${box.start}:${box.end}`) ? [] : [{ box, index }],
    );
    const ripples = rows
        .filter((r) => r.whole)
        .sort((a, b) => a.start - b.start || a.id - b.id);
    interface Best {
        readonly placed: number;
        readonly shared: number;
        readonly pages: readonly (readonly [number, number])[];
    }
    const none: Best = { placed: 0, shared: 0, pages: [] };
    const better = (a: Best, b: Best) =>
        a.placed - b.placed || a.shared - b.shared;
    // best[j]: the ripples so far on the first j free pages
    let best: Best[] = Array.from({ length: free.length + 1 }, () => none);
    for (const ripple of ripples) {
        const before = best;
        const next: Best[] = [before[0]!];
        free.forEach(({ box, index }, j) => {
            let pick = before[j + 1]!;
            if (better(next[j]!, pick) > 0) pick = next[j]!;
            const shared = overlapOf(ripple, box);
            if (shared > 0) {
                const last = before[j]!;
                const here: Best = {
                    placed: last.placed + 1,
                    shared: last.shared + shared,
                    pages: [...last.pages, [ripple.id, index]],
                };
                if (better(here, pick) > 0) pick = here;
            }
            next.push(pick);
        });
        best = next;
    }
    return new Map(best[free.length]!.pages);
}
