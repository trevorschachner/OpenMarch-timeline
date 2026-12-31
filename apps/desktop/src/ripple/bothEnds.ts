/**
 * A ripple that goes from both ends of its line (docs/timeline/ui.md UI-29), pure: one end's groups
 * and the other's leave as far apart as each other, and the two meet somewhere along it. Where they
 * meet says how long one end waits for the other, so everyone still leaves on an even beat and the
 * counts work as they do from one end.
 */
import type { XY } from "./rippleLoop";

export interface BothEnds {
    /**
     * Where along the line they meet: 0 at its first group, 1 at its last. At ½ both ends set off
     * together; past it the last end waits for the first
     */
    readonly meet: number;
    /** Turned around: it starts where they'd meet and goes out to both ends */
    readonly outward?: boolean;
}

type Groups = readonly (readonly number[])[];

/** The least groups two ends can meet among */
export const LEAST_GROUPS = 3;

/**
 * How many groups the first end sends before the last sets off; negative, how many the last sends
 * before the first. Each end always sends one of its own.
 */
export const waitOf = ({ meet }: BothEnds, groups: number): number => {
    const most = groups - 2;
    const wait = Math.round((2 * meet - 1) * (groups - 1));
    return Math.min(most, Math.max(-most, wait));
};

/** `meet` for ends that wait `wait` groups for each other */
export const meetFor = (wait: number, groups: number): number =>
    (wait / (groups - 1) + 1) / 2;

/** The group they meet at, as an index: halfway between two when those leave together */
const meetIndex = (wait: number, groups: number): number =>
    (wait + groups - 1) / 2;

/** Who leaves together, in the order they leave, with `groups` along the line going from both ends */
export function fromBothEnds(
    groups: Groups,
    ends: BothEnds | undefined,
): Groups {
    const n = groups.length;
    if (!ends || n < LEAST_GROUPS) return groups;
    const wait = waitOf(ends, n);
    const steps: number[][] = [];
    groups.forEach((ids, i) => {
        const step = Math.min(
            Math.max(0, -wait) + i,
            Math.max(0, wait) + n - 1 - i,
        );
        steps[step] = [...(steps[step] ?? []), ...ids];
    });
    return ends.outward ? steps.reverse() : steps;
}

const keyOf = (ids: readonly number[]): string =>
    [...ids].sort((a, b) => a - b).join(",");

export const sameSteps = (a: Groups, b: Groups): boolean =>
    a.length === b.length && a.every((ids, i) => keyOf(ids) === keyOf(b[i]!));

/** The ends `groups` along the line go from when they leave in the order `order`; `null` when not so */
export function endsRead(groups: Groups, order: Groups): BothEnds | null {
    const n = groups.length;
    if (n < LEAST_GROUPS || order.length < 2 || order.length >= n) return null;
    const stepOf = (group: number) =>
        order.findIndex((ids) => ids.includes(groups[group]![0]!));
    const wait = stepOf(n - 1) - stepOf(0);
    const choices: BothEnds[] = [
        { meet: meetFor(wait, n) },
        { meet: meetFor(-wait, n), outward: true },
    ];
    return (
        choices.find((ends) => sameSteps(fromBothEnds(groups, ends), order)) ??
        null
    );
}

/** The two parts of a line that goes from both ends, each in the order it leaves */
export function partsOf(
    groups: Groups,
    ends: BothEnds,
): { readonly first: number[]; readonly last: number[] } {
    const at = meetIndex(waitOf(ends, groups.length), groups.length);
    const first = groups.slice(0, Math.floor(at) + 1).flat();
    const last = groups.slice(Math.ceil(at)).flat().reverse();
    return ends.outward
        ? { first: first.reverse(), last: last.reverse() }
        : { first, last };
}

const middle = (points: readonly XY[]): XY => ({
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
});

/** Where each of `groups` stands, those of nobody drawn left out */
export const middlesOf = (groups: Groups, at: ReadonlyMap<number, XY>): XY[] =>
    groups.flatMap((ids) => {
        const stand = ids.flatMap((id) => at.get(id) ?? []);
        return stand.length > 0 ? [middle(stand)] : [];
    });

/** A place along the line where the two ends can meet */
export interface MeetingSpot {
    /** How long the last end waits for the first there (`waitOf`) */
    readonly wait: number;
    readonly at: XY;
    /** The way the line runs there, a unit long */
    readonly along: XY;
    /** Who they meet at: the group there, or the two it's between */
    readonly who: readonly XY[];
}

/** Every place `groups` along the line can meet, from its first end to its last */
export function meetingSpots(
    groups: Groups,
    at: ReadonlyMap<number, XY>,
): MeetingSpot[] {
    const n = groups.length;
    const middles = middlesOf(groups, at);
    if (n < LEAST_GROUPS || middles.length < n) return [];
    return Array.from({ length: 2 * n - 3 }, (_, i) => {
        const wait = i - (n - 2);
        const index = meetIndex(wait, n);
        const [before, after] = [Math.floor(index), Math.ceil(index)];
        const [from, to] =
            before === after
                ? [middles[before - 1]!, middles[after + 1]!]
                : [middles[before]!, middles[after]!];
        const size = Math.hypot(to.x - from.x, to.y - from.y);
        return {
            wait,
            at: middle([middles[before]!, middles[after]!]),
            along:
                size > 1e-9
                    ? { x: (to.x - from.x) / size, y: (to.y - from.y) / size }
                    : { x: 1, y: 0 },
            who: [...groups[before]!, ...groups[after]!].flatMap(
                (id) => at.get(id) ?? [],
            ),
        };
    });
}

/** A leg this many times the usual one isn't along the line they stand in */
const LONGEST_LEG = 2.5;

/**
 * The order of performers who stand along a curve of any shape, a spiral, a loop or a figure bent back
 * by itself too, as indexes into `stand`: joined up by the shortest legs there are, they make one line
 * from end to end. `null` when they don't, as in a block.
 */
export function alongCurve(stand: readonly XY[]): number[] | null {
    const n = stand.length;
    if (n < 3) return null;
    const legs: [number, number, number][] = [];
    /** How near each is to those joined so far, and to whom */
    const near = stand.map(() => ({ away: Infinity, to: 0 }));
    const joined = new Set<number>([0]);
    /** Has everyone else know how near `from`, just joined, is to them */
    const join = (from: number) =>
        stand.forEach((p, i) => {
            const { x, y } = stand[from]!;
            const away = Math.hypot(p.x - x, p.y - y);
            if (!joined.has(i) && away < near[i]!.away)
                near[i] = { away, to: from };
        });
    join(0);
    while (joined.size < n) {
        const left = near.flatMap((_, i) => (joined.has(i) ? [] : [i]));
        const next = left.reduce((best, i) =>
            near[i]!.away < near[best]!.away ? i : best,
        );
        legs.push([next, near[next]!.to, near[next]!.away]);
        joined.add(next);
        join(next);
    }
    const usual = legs.map(([, , away]) => away).sort((a, b) => a - b);
    const typical = usual[Math.floor(usual.length / 2)]!;
    if (!(typical > 0) || usual[usual.length - 1]! > typical * LONGEST_LEG)
        return null;
    const beside = stand.map((): number[] => []);
    for (const [a, b] of legs) {
        beside[a]!.push(b);
        beside[b]!.push(a);
    }
    const ends = beside.flatMap((to, i) => (to.length === 1 ? [i] : []));
    if (ends.length !== 2) return null;
    // From its left end, as a line is read
    const [a, b] = [ends[0]!, ends[1]!];
    const order = [stand[a]!.x <= stand[b]!.x ? a : b];
    while (order.length < n) {
        const last = order[order.length - 1]!;
        order.push(beside[last]!.find((i) => i !== order[order.length - 2])!);
    }
    return order;
}
