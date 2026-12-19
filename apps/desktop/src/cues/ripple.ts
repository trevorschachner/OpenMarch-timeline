/**
 * Ripple: one Position cue (a toss, a spin, a carve, a position change) passed through its
 * performers one step after another, the wave a guard or a drum line plays down a form. The cue is
 * replaced by one cue per step, each `gap` counts after the one before, as one undo step.
 *
 * - **Steps**: the order the performers go in, from where they stand on the cue's count (left to
 *   right as the audience sees it, front to back, from the center out...) or by drill number.
 *   Performers level with each other in that order (one file of a block, left to right) go on one
 *   step; groups of N put N of those together.
 * - **Starts**: every cue sits on a beat (stored cues name beat ids), so each step starts on a
 *   whole count and a toss is caught on a beat. A step that would start after the show's last
 *   count can't be placed: the ripple waits for a smaller gap or bigger groups, and never drops a
 *   performer.
 * - **Trouble**: a step that runs past the show's end, or over another Position cue of its
 *   performers, is said before it is made. The lane marks what doesn't play once it is made.
 *
 * Pure, so the popover, the command and their tests read the same answers.
 */
import { currentCueValueId } from "@openmarch/core";
import type { DatabaseCue, NewCueArgs } from "@/db-functions/cues";
import { turnCounts } from "./cueEdges";
import { emptyPlan, type EquipmentSet } from "./equipment";
import { rushedCues, shortCues, unpreparedCues, whoFits } from "./position";
import type { CompiledCues } from "@openmarch/core";

/** The orders a ripple can go in */
export type RippleOrder =
    | "leftToRight"
    | "rightToLeft"
    | "frontToBack"
    | "backToFront"
    | "centerOut"
    | "outsideIn"
    | "drillNumber"
    | "reverseDrillNumber"
    | "alternating";

export const RIPPLE_ORDERS: readonly RippleOrder[] = [
    "leftToRight",
    "rightToLeft",
    "frontToBack",
    "backToFront",
    "centerOut",
    "outsideIn",
    "drillNumber",
    "reverseDrillNumber",
    "alternating",
];

/** A performer as a ripple orders them: where they stand, in field units, and their drill number */
export interface RippleMarcher {
    readonly id: number;
    /** Toward side 2 (the audience's right) */
    readonly x: number;
    /** Toward the audience (the front sideline) */
    readonly y: number;
    readonly prefix: string;
    readonly order: number;
}

const byDrill = (a: RippleMarcher, b: RippleMarcher) =>
    a.prefix.localeCompare(b.prefix, undefined, { numeric: true }) ||
    a.order - b.order ||
    a.id - b.id;

/**
 * `marchers` in runs of those whose `key` is within `together` of the run's first, in `key` order
 * (each run in drill order): who is level with whom.
 */
function levelRuns(
    marchers: readonly RippleMarcher[],
    key: (m: RippleMarcher) => number,
    together: number,
): RippleMarcher[][] {
    const sorted = [...marchers].sort(
        (a, b) => key(a) - key(b) || byDrill(a, b),
    );
    const runs: RippleMarcher[][] = [];
    for (const m of sorted) {
        const run = runs[runs.length - 1];
        if (run && key(m) - key(run[0]!) <= together) run.push(m);
        else runs.push([m]);
    }
    return runs.map((run) => run.sort(byDrill));
}

/** `items` in chunks of `size` (the last may be shorter) */
function chunks<T>(items: readonly T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < items.length; i += size)
        out.push(items.slice(i, i + size));
    return out;
}

/**
 * The steps of a ripple through `marchers`, first to last, each the ids that go together:
 *
 * - left to right, right to left, front to back and back to front go along that line; those
 *   within `together` of each other along it are level and go on one step;
 * - from the center out goes by distance from the middle of the form, those as far out as each
 *   other together, so a line ripples out both ways at once; from the outside in is the reverse;
 * - by drill number (and reversed) goes one performer at a time;
 * - alternating is every other step left to right together, then the rest: two steps.
 *
 * `groupSize` puts that many steps together (2: pairs). Every performer is in exactly one step.
 */
export function rippleSteps({
    marchers,
    order,
    groupSize = 1,
    together = 0,
}: {
    marchers: readonly RippleMarcher[];
    order: RippleOrder;
    groupSize?: number;
    /** How far apart, in field units, two performers still count as level */
    together?: number;
}): number[][] {
    if (marchers.length === 0) return [];
    const size = Math.max(1, Math.floor(groupSize));
    const cx = marchers.reduce((s, m) => s + m.x, 0) / marchers.length;
    const cy = marchers.reduce((s, m) => s + m.y, 0) / marchers.length;
    const out = (m: RippleMarcher) => Math.hypot(m.x - cx, m.y - cy);
    let runs: RippleMarcher[][];
    switch (order) {
        case "leftToRight":
        case "alternating":
            runs = levelRuns(marchers, (m) => m.x, together);
            break;
        case "rightToLeft":
            runs = levelRuns(marchers, (m) => -m.x, together);
            break;
        case "frontToBack":
            runs = levelRuns(marchers, (m) => -m.y, together);
            break;
        case "backToFront":
            runs = levelRuns(marchers, (m) => m.y, together);
            break;
        case "centerOut":
            runs = levelRuns(marchers, out, together);
            break;
        case "outsideIn":
            runs = levelRuns(marchers, (m) => -out(m), together);
            break;
        case "drillNumber":
            runs = [...marchers].sort(byDrill).map((m) => [m]);
            break;
        case "reverseDrillNumber":
            runs = [...marchers]
                .sort(byDrill)
                .reverse()
                .map((m) => [m]);
            break;
    }
    const steps = chunks(runs, size).map((group) =>
        group.flat().map((m) => m.id),
    );
    if (order !== "alternating") return steps;
    const first = steps.filter((_, i) => i % 2 === 0).flat();
    const rest = steps.filter((_, i) => i % 2 === 1).flat();
    return rest.length > 0 ? [first, rest] : [first];
}

/** Why one step of a ripple won't play as it should */
export type RippleTrouble =
    /** It would start after the show's last count: it can't be placed */
    | { readonly kind: "afterEnd" }
    /** It runs past the show's last count */
    | { readonly kind: "pastEnd" }
    /** It runs over another Position cue of these performers */
    | {
          readonly kind: "overlap";
          readonly cueId: number;
          readonly marcherIds: readonly number[];
      };

/** One step of a ripple, as it would be placed */
export interface RipplePlacement {
    readonly step: number;
    readonly marcherIds: readonly number[];
    /** The count it starts on */
    readonly count: number;
    /** The beat that count is, or null past the show's last count */
    readonly beatId: number | null;
    readonly length: number | null;
    readonly trouble: readonly RippleTrouble[];
}

export interface RipplePlan {
    readonly placements: readonly RipplePlacement[];
    /** The one undo step that makes it, or null when a step can't be placed or nothing changes */
    readonly edit: EquipmentSet | null;
}

const sameJson = (a: unknown, b: unknown) =>
    JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

/** Whether `a` and `b` set the same thing the same way: value, number, length and change */
const doesSame = (a: DatabaseCue, b: DatabaseCue) =>
    a.type === b.type &&
    currentCueValueId(a.value) === currentCueValueId(b.value) &&
    sameJson(a.settings, b.settings) &&
    a.length === b.length &&
    a.transition === b.transition;

/** The longest gap, in counts, between the steps of a ripple found again */
export const RIPPLE_GAP_MAX = 8;

/**
 * The cues of the ripple Position cue `cueId` is a step of: it and the cues that do the same
 * (`doesSame`) for other performers, on counts an even gap apart (at most `RIPPLE_GAP_MAX`), in
 * one unbroken run through its count. A ripple made before is found again this way, so it can be
 * rippled again in another order or at another gap. Just the cue when it is in no such run.
 */
export function rippleWave(
    cues: readonly DatabaseCue[],
    cueId: number,
    countOf: (beatId: number) => number | undefined,
): DatabaseCue[] {
    const cue = cues.find((c) => c.id === cueId);
    if (!cue) return [];
    const at = countOf(cue.beatId);
    if (at === undefined) return [cue];
    const alike = cues.filter(
        (c) =>
            c.id !== cue.id &&
            doesSame(c, cue) &&
            countOf(c.beatId) !== undefined &&
            !c.marcherIds.some((id) => cue.marcherIds.includes(id)),
    );
    const onCount = (n: number) => alike.filter((c) => countOf(c.beatId) === n);
    // The gap: to the nearest step either side
    let gap: number | null = null;
    for (let g = 1; g <= RIPPLE_GAP_MAX && gap === null; g++)
        if (onCount(at - g).length > 0 || onCount(at + g).length > 0) gap = g;
    if (gap === null) return [cue];
    const out = [cue];
    const taken = new Set(cue.marcherIds);
    const take = (n: number): boolean => {
        const here = onCount(n).filter(
            (c) => !c.marcherIds.some((id) => taken.has(id)),
        );
        if (here.length === 0) return false;
        for (const c of here) {
            out.push(c);
            c.marcherIds.forEach((id) => taken.add(id));
        }
        return true;
    };
    for (let n = at - gap; take(n); n -= gap);
    for (let n = at + gap; take(n); n += gap);
    return out.sort(
        (a, b) => countOf(a.beatId)! - countOf(b.beatId)! || a.id - b.id,
    );
}

/** The counts `[from, to)` a Position cue takes up for its performers */
function spanOf(
    cue: Pick<DatabaseCue, "length" | "transition">,
    count: number,
): [number, number] {
    const lead = turnCounts(cue.transition);
    return [count - lead, count + (cue.length ?? 1)];
}

/** The cues of `others` that run over the counts `[from, to)` for any of `ids` */
function overlapsOf(
    [from, to]: [number, number],
    ids: readonly number[],
    others: readonly DatabaseCue[],
    countOf: (beatId: number) => number | undefined,
): RippleTrouble[] {
    return others.flatMap((other): RippleTrouble[] => {
        const who = other.marcherIds.filter((id) => ids.includes(id));
        const at = countOf(other.beatId);
        if (who.length === 0 || at === undefined) return [];
        const [a, b] = spanOf(other, at);
        return a < to && from < b
            ? [{ kind: "overlap", cueId: other.id, marcherIds: who }]
            : [];
    });
}

/**
 * The ripple of `source` (a cue, or the cues of a ripple, `rippleWave`) through `steps`: the first
 * step on the count of the first cue, each next one `gap` counts later, each a copy of the first
 * cue (what it sets, its number, its change) for that step's performers. `lengthAt` is a cue's
 * length on another beat (a toss at its natural length keeps it at the tempo there); by default
 * the length stays. The source cues go and the steps' cues are made, as one undo step.
 */
export function planRipple({
    cues,
    source,
    steps,
    gap,
    countOf,
    beatIds,
    lengthAt,
    labelFor,
}: {
    cues: readonly DatabaseCue[];
    source: readonly DatabaseCue[];
    steps: readonly (readonly number[])[];
    /** Counts between one step's start and the next: whole, at least 1 */
    gap: number;
    countOf: (beatId: number) => number | undefined;
    /** The compile's counts in order: count `c` is `beatIds[c]` */
    beatIds: readonly number[];
    lengthAt?: (beatId: number, marcherIds: readonly number[]) => number | null;
    labelFor: (marcherIds: readonly number[]) => string | null;
}): RipplePlan {
    const first = source[0];
    const base = first ? countOf(first.beatId) : undefined;
    if (!first || base === undefined || steps.length === 0)
        return { placements: [], edit: null };
    const step = Math.max(1, Math.round(gap));
    const showEnd = beatIds.length;
    const gone = new Set(source.map((c) => c.id));
    const others = cues.filter((c) => c.type === "position" && !gone.has(c.id));
    const placements = steps.map((ids, i): RipplePlacement => {
        const count = base + i * step;
        const beatId = count < showEnd ? beatIds[count]! : null;
        const length =
            beatId !== null && lengthAt && first.length !== null
                ? (lengthAt(beatId, ids) ?? first.length)
                : first.length;
        const trouble: RippleTrouble[] = [];
        if (beatId === null) trouble.push({ kind: "afterEnd" });
        else if (count + (length ?? 1) > showEnd)
            trouble.push({ kind: "pastEnd" });
        trouble.push(
            ...overlapsOf(
                spanOf({ ...first, length }, count),
                ids,
                others,
                countOf,
            ),
        );
        return {
            step: i,
            marcherIds: [...ids],
            count,
            beatId,
            length,
            trouble,
        };
    });
    if (placements.some((p) => p.beatId === null))
        return { placements, edit: null };
    const plan = emptyPlan();
    plan.deletedCueIds.push(...gone);
    plan.newCues.push(
        ...placements.map(
            (p): NewCueArgs => ({
                type: "position",
                beatId: p.beatId!,
                value: first.value,
                settings: { ...(first.settings ?? {}) },
                marcherIds: [...p.marcherIds],
                label: labelFor(p.marcherIds),
                ...(p.length !== null && { length: p.length }),
                ...(first.transition !== null && {
                    transition: first.transition,
                }),
            }),
        ),
    );
    return { placements, edit: plan };
}

/**
 * The cues a ripple leaves, as a compile reads them: `cues` without the plan's deleted ones and
 * with its new ones under ids below every stored one (−1, −2...: step 0 is −1). For a compile of
 * the show as the ripple would leave it, so the lane's own marks can be said before it is made.
 */
export function cuesAfterRipple(
    cues: readonly DatabaseCue[],
    edit: EquipmentSet,
): DatabaseCue[] {
    const gone = new Set(edit.deletedCueIds);
    return [
        ...cues.filter((c) => !gone.has(c.id)),
        ...edit.newCues.map(
            (n, i): DatabaseCue => ({
                id: -1 - i,
                type: n.type,
                beatId: n.beatId,
                value: n.value,
                settings: n.settings ?? {},
                length: n.length ?? null,
                transition: n.transition ?? null,
                label: n.label ?? null,
                notes: null,
                createdAt: "",
                updatedAt: "",
                marcherIds: [...n.marcherIds],
            }),
        ),
    ];
}

/** What the lane would mark on a ripple's step once it is made: the lane's own marks */
export interface RippleMarks {
    /** Its performers holding something else on its count: the move does nothing for them */
    readonly wrongEquipment: readonly number[];
    /** Its performers whose spin or figure plays for less than one whole loop */
    readonly tooShort: readonly number[];
    /** Its performers whose move the 3D View leaves out, with no room to prepare */
    readonly notPlayed: readonly number[];
    /** Its performers whose toss the 3D View throws with no time to prepare */
    readonly rushed: readonly number[];
}

/**
 * The lane's marks on each of a ripple's steps (`placements`, in order), read from `compiled`: the
 * show compiled with `cuesAfterRipple`'s cues, where step `i` is cue `−1 − i`.
 */
export function rippleMarks(
    compiled: CompiledCues,
    placements: readonly RipplePlacement[],
    value: string,
): RippleMarks[] {
    return placements.map((p, i) => {
        const id = -1 - i;
        const fits = new Set(
            whoFits({
                compiled,
                valueId: value,
                marcherIds: p.marcherIds,
                count: p.count,
            }),
        );
        return {
            wrongEquipment: p.marcherIds.filter((m) => !fits.has(m)),
            tooShort: p.marcherIds.filter(
                (m) => fits.has(m) && shortCues(compiled, m).has(id),
            ),
            notPlayed: p.marcherIds.filter(
                (m) => fits.has(m) && unpreparedCues(compiled, m).has(id),
            ),
            rushed: p.marcherIds.filter(
                (m) => fits.has(m) && rushedCues(compiled, m).has(id),
            ),
        };
    });
}
