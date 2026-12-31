/**
 * Several lines rippling at once (docs/timeline/ui.md UI-29), pure: performers with a gap between them
 * are separate lines, and each ripples from its own first to its own last, all setting off together. A
 * shorter line is done sooner. Nothing of it is stored: it's read back from who leaves together.
 */
import { groupsOf } from "@/timeline/moveRipple";
import { apart } from "./rippleBox";
import {
    alongCurve,
    fromBothEnds,
    LEAST_GROUPS,
    sameSteps,
    type BothEnds,
} from "./bothEnds";
import type { XY } from "./rippleLoop";

type Groups = readonly (readonly number[])[];

/** Performers further apart than this many times the way to their neighbor stand in other lines */
const GAP = 1.6;

/**
 * The separate lines performers `at` stand in, each in the order they stand along it where it is a
 * line. `null` when they stand in one, or mostly alone.
 */
export function linesOf(
    at: ReadonlyMap<number, XY>,
): (readonly number[])[] | null {
    const all = [...at].map(([id, p]) => ({ id, p }));
    const near = all.map(({ p }, i) =>
        Math.min(...all.map((o, j) => (i === j ? Infinity : apart(p, o.p)))),
    );
    const left = new Set(all.keys());
    const lines: number[][] = [];
    for (const first of all.keys()) {
        if (!left.delete(first)) continue;
        const line = [first];
        // Grows as it goes through it
        for (const i of line)
            for (const j of [...left])
                if (
                    apart(all[i]!.p, all[j]!.p) <=
                    Math.min(near[i]!, near[j]!) * GAP
                ) {
                    left.delete(j);
                    line.push(j);
                }
        const order = alongCurve(line.map((i) => all[i]!.p));
        lines.push(
            (order?.map((i) => line[i]!) ?? line).map((i) => all[i]!.id),
        );
    }
    const several = lines.filter((ids) => ids.length > 1);
    return several.length > 1 && lines.length - several.length < several.length
        ? lines
        : null;
}

/** Who leaves together with all of `lines` going at once: the first of each, then the second of each */
export const atOnceIn = (lines: readonly Groups[]): number[][] =>
    Array.from({ length: Math.max(0, ...lines.map((l) => l.length)) }, (_, i) =>
        lines.flatMap((line) => line[i] ?? []),
    );

/** `steps` with only those in `line`, and nobody's turn left empty */
const within = (steps: Groups, line: readonly number[]): number[][] => {
    const own = new Set(line);
    return steps
        .map((ids) => ids.filter((id) => own.has(id)))
        .filter((ids) => ids.length > 0);
};

/**
 * Each of `lines` in the order `steps` has its own performers go. A line that would go all at once, as
 * a rank does when the front of a block is pulled, goes along itself instead.
 */
export const eachIn = (
    lines: readonly (readonly number[])[],
    steps: Groups,
): Groups[] =>
    lines.map((line) => {
        const own = within(steps, line);
        return own.length === 1 ? line.map((id) => [id]) : own;
    });

/** How `lines` go in the order `order`; `null` when they don't all go at once, each along itself */
export function linesRead(
    lines: readonly (readonly number[])[],
    order: Groups,
): {
    readonly lines: readonly Groups[];
    readonly together: number | null;
    readonly ends?: BothEnds;
} | null {
    const own = lines.map((line) => within(order, line));
    if (!own.some((line) => line.length > 1)) return null;
    if (!sameSteps(atOnceIn(own), order)) return null;
    // By how many at a time, and from which ends, those along each line would leave so
    const most = Math.max(...own.flat().map((ids) => ids.length));
    const sizes = new Set([1, most, Math.ceil(most / 2)]);
    const from: (BothEnds | undefined)[] = [
        undefined,
        { meet: 0.5 },
        { meet: 0.5, outward: true },
    ];
    for (const ends of from)
        for (const size of sizes) {
            const along = lines.map((line, i) =>
                [line, [...line].reverse()]
                    .map((ids) => ids.map((id) => [id]))
                    .find((steps) =>
                        sameSteps(
                            fromBothEnds(groupsOf(steps, size), ends),
                            own[i]!,
                        ),
                    ),
            );
            if (
                along.every((line) => line !== undefined) &&
                (!ends ||
                    along.some((l) => groupsOf(l, size).length >= LEAST_GROUPS))
            )
                return {
                    lines: along,
                    together: size === 1 ? null : size,
                    ...(ends ? { ends } : {}),
                };
        }
    return { lines: own, together: null };
}

/** Where a line that goes at once with others sets off, in field units */
export interface LineStart {
    /** Beside the first to leave, off the end of the line */
    readonly at: XY;
    /** The way the line goes from there, a unit long */
    readonly along: XY;
}

const middleOf = (ids: readonly number[], at: ReadonlyMap<number, XY>) => {
    const stand = ids.flatMap((id) => at.get(id) ?? []);
    const { length } = stand;
    return length === 0
        ? null
        : {
              x: stand.reduce((sum, p) => sum + p.x, 0) / length,
              y: stand.reduce((sum, p) => sum + p.y, 0) / length,
          };
};

/** The start of each of `lines`, `off` clear of its first performer; `null` for a line of one turn */
export const lineStarts = (
    lines: readonly Groups[],
    at: ReadonlyMap<number, XY>,
    off: number,
): (LineStart | null)[] =>
    lines.map((line) => {
        const [from, to] = [line[0], line[1]].map((ids) =>
            middleOf(ids ?? [], at),
        );
        if (!from || !to) return null;
        const size = apart(from, to);
        if (size < 1e-9) return null;
        const along = { x: (to.x - from.x) / size, y: (to.y - from.y) / size };
        return {
            at: { x: from.x - along.x * off, y: from.y - along.y * off },
            along,
        };
    });
