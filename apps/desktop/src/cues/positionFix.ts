/**
 * Fixes for a Position cue the lane marks: one click, one undo step, each saying what it does.
 *
 * - **Start it later** (no time to prepare): the cue moves later by the counts its prep needs. Its
 *   length stays, so a toss's catch moves with it, and the fix says so.
 * - **Shorten what's before it** (no time to prepare): the spin or figure before it, for those
 *   performers, ends that many counts sooner. A toss before it is never shortened: that would
 *   move its catch.
 * - **Fewer turns** (no time to prepare, a numbered toss): thrown that many counts later and
 *   caught on the same count, by the highest lower number whose natural length fits the counts
 *   left. Offered on its own, never chosen for the designer.
 * - **Lengthen** (too short): to the shortest length that plays whole.
 *
 * A fix is for some of a cue's performers (`FixTarget`): those that share the mark. Performers
 * of the cue it isn't for keep the cue as it is; the fix's performers get a copy of it, changed.
 * Several targets at once (every marked step of a ripple) are one fix and one undo step.
 *
 * Every fix is checked against the planner the 3D View plays from (`planHorn`, through the lane's
 * own marks): the show is compiled as the fix would leave it, and a fix is offered only when the
 * mark is gone for every performer it is for, and no cue of theirs gains a mark it didn't have.
 * Pure, so the menu, the tests and any command read the same answers.
 */
import type { CueValue } from "@openmarch/core";
import type { DatabaseCue, NewCueArgs } from "@/db-functions/cues";
import { guardMoveOf } from "@/view3d/core/guard";
import { emptyPlan, withEquipmentSet, type EquipmentSet } from "./equipment";
import {
    minLengthOf,
    naturalLengthAt,
    prepShortfalls,
    rushedCues,
    shortCues,
    tossNumberOf,
    tossTurnsField,
    unpreparedCues,
    whoFits,
} from "./position";
import { rippleWave } from "./ripple";
import {
    compileShowCues,
    type ShowCueBeat,
    type ShowCueMarcher,
    type ShowCues,
} from "./showCues";

/** What a fix reads of the show: enough to compile it again as the fix would leave it */
export interface FixShow {
    readonly marchers: readonly ShowCueMarcher[];
    readonly beats: readonly ShowCueBeat[];
    readonly cues: readonly DatabaseCue[];
    readonly values?: readonly CueValue[];
    readonly propIds?: ReadonlySet<number>;
}

export type PositionFixKind =
    | "later"
    | "shortenBefore"
    | "fewerTurns"
    | "lengthen";

/** The fixes, in the order a menu offers them */
export const POSITION_FIX_KINDS: readonly PositionFixKind[] = [
    "later",
    "shortenBefore",
    "fewerTurns",
    "lengthen",
];

/** Which of a cue's performers a fix is for */
export interface FixTarget {
    readonly cueId: number;
    readonly marcherIds: readonly number[];
}

/** A mark a fix can clear: no time to prepare (not played, or thrown with no prep), or too short */
export type FixableMark = "prep" | "tooShort";

/** A fix, planned and checked: the one write that makes it, and what it changes */
export interface PositionFix {
    readonly kind: PositionFixKind;
    readonly targets: readonly FixTarget[];
    /** The one undo step that makes it */
    readonly edit: EquipmentSet;
    /**
     * later and fewer turns: the counts the cue starts later; shorten before: the counts the cue
     * before ends sooner; lengthen: the counts it is made longer by
     */
    readonly counts: number;
    /** The first target's cue as the fix leaves it: the count it starts on and ends on */
    readonly start: number;
    readonly end: number;
    /** Whether a toss's catch moves (only Start it later moves one) */
    readonly catchMoves: boolean;
    /** fewer turns: the number it was thrown as and the one it is thrown as now */
    readonly turns?: { readonly from: number; readonly to: number };
    /** lengthen: the length it had and the one it gets */
    readonly length?: { readonly from: number; readonly to: number };
    /** shorten before: the first cue shortened, and its length before and after */
    readonly before?: {
        readonly cueId: number;
        readonly value: string;
        readonly from: number;
        readonly to: number;
    };
}

/** The extra counts a fix tries past the first guess before it gives up */
const TRIES = 4;

const compile = (show: FixShow, cues: readonly DatabaseCue[]): ShowCues =>
    compileShowCues(show.marchers, show.beats, cues, show.values, show.propIds);

/** The mark the lane puts on cue `cueId` for `marcherId`, of the kinds a fix clears */
function fixableMark(
    compiled: ShowCues["compiled"],
    cueId: number,
    marcherId: number,
): FixableMark | null {
    if (prepShortfalls(compiled, marcherId).has(cueId)) return "prep";
    if (shortCues(compiled, marcherId).has(cueId)) return "tooShort";
    return null;
}

/** Every mark of `marcherId`'s, as `cueId:kind` (the cue's id mapped back by `origin`) */
function marksOf(
    compiled: ShowCues["compiled"],
    marcherId: number,
    origin: ReadonlyMap<number, number> = new Map(),
): Set<string> {
    const out = new Set<string>();
    const add = (map: ReadonlyMap<number, number>, kind: string) => {
        for (const id of map.keys()) out.add(`${origin.get(id) ?? id}:${kind}`);
    };
    add(unpreparedCues(compiled, marcherId), "notPlayed");
    add(rushedCues(compiled, marcherId), "rushed");
    add(shortCues(compiled, marcherId), "tooShort");
    return out;
}

/**
 * The performers of Position cue `cueId` with a mark a fix can clear, by the mark. Those it
 * doesn't fit (wrong equipment) are left out: no fix here gives them the equipment.
 */
export function markedPerformers(
    shown: Pick<ShowCues, "compiled" | "countOfBeat">,
    cue: DatabaseCue,
): Record<FixableMark, number[]> {
    const out: Record<FixableMark, number[]> = { prep: [], tooShort: [] };
    const count = shown.countOfBeat.get(cue.beatId);
    if (count === undefined || cue.type !== "position") return out;
    const fits = new Set(
        whoFits({
            compiled: shown.compiled,
            valueId: cue.value,
            marcherIds: cue.marcherIds,
            count,
        }),
    );
    for (const id of cue.marcherIds) {
        if (!fits.has(id)) continue;
        const mark = fixableMark(shown.compiled, cue.id, id);
        if (mark) out[mark].push(id);
    }
    return out;
}

/** What a fix asks of one cue for some of its performers */
interface CueChangeFor {
    readonly cue: DatabaseCue;
    readonly ids: ReadonlySet<number>;
    readonly beatId?: number;
    readonly length?: number;
    readonly settings?: Record<string, unknown>;
}

/**
 * The one write that makes `changes`: a change for all of a cue's performers changes the cue; for
 * some of them, they leave it (renamed for who is left) and get a changed copy of their own.
 * `origin` maps each cue id the write leaves (a copy's −1, −2..., as `withNewCues` numbers them)
 * back to the cue it came from.
 */
function writeOf(
    changes: readonly CueChangeFor[],
    labelFor: (ids: readonly number[]) => string | null,
): {
    edit: EquipmentSet;
    origin: Map<number, number>;
    idOf: Map<number, number>;
} {
    const edit = emptyPlan();
    const origin = new Map<number, number>();
    /** Each changed cue's id after the write, for its fix's performers */
    const idOf = new Map<number, number>();
    for (const { cue, ids, beatId, length, settings } of changes) {
        const change = {
            ...(beatId !== undefined && { beatId }),
            ...(length !== undefined && { length }),
            ...(settings !== undefined && { settings }),
        };
        const rest = cue.marcherIds.filter((id) => !ids.has(id));
        if (rest.length === 0) {
            edit.modifiedCues.push({ id: cue.id, ...change });
            idOf.set(cue.id, cue.id);
            continue;
        }
        const mine = cue.marcherIds.filter((id) => ids.has(id));
        edit.modifiedCues.push({
            id: cue.id,
            marcherIds: rest,
            label: labelFor(rest),
        });
        const copy: NewCueArgs = {
            type: cue.type,
            beatId: cue.beatId,
            value: cue.value,
            settings: { ...(cue.settings ?? {}) },
            marcherIds: mine,
            label: labelFor(mine),
            length: cue.length,
            transition: cue.transition,
            ...(cue.notes !== null && { notes: cue.notes }),
            ...change,
        };
        edit.newCues.push(copy);
        const id = -edit.newCues.length;
        origin.set(id, cue.id);
        idOf.set(cue.id, id);
    }
    return { edit, origin, idOf };
}

/** `cues` as `edit` leaves them, its new cues numbered −1, −2... */
export function withNewCues(
    cues: readonly DatabaseCue[],
    edit: EquipmentSet,
): DatabaseCue[] {
    return [
        ...withEquipmentSet(cues, edit),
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
                notes: n.notes ?? null,
                createdAt: "",
                updatedAt: "",
                marcherIds: [...n.marcherIds],
            }),
        ),
    ];
}

/**
 * Whether the show as `edit` leaves it clears every target's mark: compiled again, each target's
 * cue (`idOf`) has no mark for its performers and still fits them, and no performer the write
 * touches has a mark on any cue that they didn't have before.
 */
function clears(
    show: FixShow,
    before: ShowCues,
    targets: readonly FixTarget[],
    write: ReturnType<typeof writeOf>,
): boolean {
    const cues = withNewCues(show.cues, write.edit);
    const after = compile(show, cues);
    for (const target of targets) {
        const id = write.idOf.get(target.cueId) ?? target.cueId;
        const cue = cues.find((c) => c.id === id);
        const count = cue && after.countOfBeat.get(cue.beatId);
        if (!cue || count === undefined) return false;
        const fits = whoFits({
            compiled: after.compiled,
            valueId: cue.value,
            marcherIds: target.marcherIds,
            count,
        });
        if (fits.length !== target.marcherIds.length) return false;
        for (const m of target.marcherIds)
            if (
                fixableMark(after.compiled, id, m) !== null ||
                unpreparedCues(after.compiled, m).has(id) ||
                rushedCues(after.compiled, m).has(id)
            )
                return false;
    }
    const touched = new Set(
        [...write.edit.modifiedCues, ...write.edit.newCues].flatMap((c) => {
            const id = "id" in c ? c.id : undefined;
            const was =
                id === undefined
                    ? undefined
                    : show.cues.find((x) => x.id === id);
            return [...(c.marcherIds ?? []), ...(was?.marcherIds ?? [])];
        }),
    );
    for (const m of touched) {
        const was = marksOf(before.compiled, m);
        for (const mark of marksOf(after.compiled, m, write.origin))
            if (!was.has(mark)) return false;
    }
    return true;
}

/** Whether any Position or Equipment cue of `ids` other than `exceptId` starts in counts (from, to) */
function busy(
    show: FixShow,
    before: ShowCues,
    ids: ReadonlySet<number>,
    [from, to]: [number, number],
    exceptId: number,
): boolean {
    return show.cues.some((c) => {
        if (c.id === exceptId) return false;
        if (c.type !== "position" && c.type !== "equipment") return false;
        if (!c.marcherIds.some((id) => ids.has(id))) return false;
        const at = before.countOfBeat.get(c.beatId);
        return at !== undefined && at > from && at < to;
    });
}

/** The whole counts of prep a target is short of, the most any of its performers is */
function prepCounts(before: ShowCues, target: FixTarget): number {
    let most = 0;
    for (const m of target.marcherIds) {
        const short = prepShortfalls(before.compiled, m).get(target.cueId);
        if (short)
            most = Math.max(most, Math.ceil(short.needs - short.has - 1e-9));
    }
    return Math.max(1, most);
}

/**
 * The momentary Position cue right before cue `cue` for `marcherId` that takes its prep: one
 * that ends within `needs` counts before its start. Null when it is a toss (its catch would move),
 * or there is none.
 */
function cueBefore(
    show: FixShow,
    before: ShowCues,
    cue: DatabaseCue,
    marcherId: number,
): DatabaseCue | null {
    const start = before.countOfBeat.get(cue.beatId);
    if (start === undefined) return null;
    const segment = before.compiled
        .segments(marcherId, "position")
        .findLast(
            (s) =>
                s.kind === "momentary" &&
                s.cueId !== null &&
                s.cueId !== cue.id &&
                s.from < start,
        );
    if (!segment || segment.to < start - 2) return null;
    const found = show.cues.find((c) => c.id === segment.cueId);
    if (!found || found.length === null) return null;
    return guardMoveOf(found.value)?.kind === "toss" ? null : found;
}

/** What planning one try of a fix reads */
interface FixTry {
    readonly show: FixShow;
    readonly before: ShowCues;
    /** Counts past the first guess this try adds */
    readonly extra: number;
}

/** One try's change to a target's own cue, and what it says about it; null when it can't */
type TargetChange = {
    readonly change: CueChangeFor;
    readonly counts: number;
    readonly turns?: PositionFix["turns"];
    readonly length?: PositionFix["length"];
} | null;

/** Start it later: by the counts its prep needs, its length kept, where nothing is in the way */
function laterChange(
    { show, before, extra }: FixTry,
    t: FixTarget,
    cue: DatabaseCue,
): TargetChange {
    const start = before.countOfBeat.get(cue.beatId)!;
    const k = prepCounts(before, t) + extra;
    const at = start + k;
    const end = at + cue.length!;
    const ids = new Set(t.marcherIds);
    if (end > before.beatIds.length) return null;
    if (busy(show, before, ids, [start, end], cue.id)) return null;
    return { change: { cue, ids, beatId: before.beatIds[at]! }, counts: k };
}

/** Fewer turns: thrown that much later, caught on the same count, by the highest lower number that fits */
function fewerTurnsChange(
    { show, before, extra }: FixTry,
    t: FixTarget,
    cue: DatabaseCue,
): TargetChange {
    const start = before.countOfBeat.get(cue.beatId)!;
    const k = prepCounts(before, t) + extra;
    const left = cue.length! - k;
    const field = tossTurnsField(cue.value);
    const now = tossNumberOf(cue);
    if (!field || now === null || left < Math.max(1, minLengthOf(cue.value)))
        return null;
    const ids = new Set(t.marcherIds);
    // another cue inside the toss cuts it short: thrown later, it would land on that cue
    if (busy(show, before, ids, [start, start + cue.length!], cue.id))
        return null;
    const beatId = before.beatIds[start + k];
    if (beatId === undefined) return null;
    const fits = (n: number) => {
        const natural = naturalLengthAt(
            { ...before, cues: show.cues, beats: show.beats },
            {
                beatId,
                marcherId: t.marcherIds[0]!,
                valueId: cue.value,
                turns: n,
                withoutCueId: cue.id,
            },
        );
        return natural !== null && natural <= left;
    };
    let pick = now - 1;
    while (pick >= (field.min ?? 1) && !fits(pick)) pick--;
    if (pick < (field.min ?? 1)) return null;
    return {
        change: {
            cue,
            ids,
            beatId,
            length: left,
            settings: { ...(cue.settings ?? {}), turns: pick },
        },
        counts: k,
        turns: { from: now, to: pick },
    };
}

/** Lengthen: to the whole counts it needs, where nothing is in the way */
function lengthenChange(
    { show, before, extra }: FixTry,
    t: FixTarget,
    cue: DatabaseCue,
): TargetChange {
    const start = before.countOfBeat.get(cue.beatId)!;
    const from = cue.length!;
    const needs = Math.max(
        ...t.marcherIds.map(
            (m) => shortCues(before.compiled, m).get(cue.id) ?? 0,
        ),
    );
    const to = Math.max(needs, from + 1) + extra;
    const ids = new Set(t.marcherIds);
    if (start + to > before.beatIds.length) return null;
    if (busy(show, before, ids, [start, start + to], cue.id)) return null;
    return {
        change: { cue, ids, length: to },
        counts: to - from,
        length: { from, to },
    };
}

/**
 * Shorten what's before it: the spin or figure before each target's cue, for its performers,
 * ends by the counts their prep needs, the most any of them needs where several share it. Null
 * when one has none to shorten, or would be left shorter than it can be.
 */
function shortenBeforeChanges(
    { show, before, extra }: FixTry,
    targets: readonly FixTarget[],
): {
    changes: CueChangeFor[];
    counts: number;
    first: PositionFix["before"];
} | null {
    const cutCues = new Map<
        number,
        { cue: DatabaseCue; ids: Set<number>; by: number }
    >();
    let counts = 0;
    for (const t of targets) {
        const cue = show.cues.find((c) => c.id === t.cueId)!;
        const k = prepCounts(before, t) + extra;
        counts ||= k;
        for (const m of t.marcherIds) {
            const prev = cueBefore(show, before, cue, m);
            if (!prev) return null;
            const entry = cutCues.get(prev.id) ?? {
                cue: prev,
                ids: new Set<number>(),
                by: 0,
            };
            entry.ids.add(m);
            entry.by = Math.max(entry.by, k);
            cutCues.set(prev.id, entry);
        }
    }
    const changes: CueChangeFor[] = [];
    let first: PositionFix["before"];
    for (const { cue, ids, by } of cutCues.values()) {
        const to = cue.length! - by;
        if (to < Math.max(1, minLengthOf(cue.value))) return null;
        first ??= { cueId: cue.id, value: cue.value, from: cue.length!, to };
        changes.push({ cue, ids, length: to });
    }
    return { changes, counts, first };
}

const TARGET_CHANGES = {
    later: laterChange,
    fewerTurns: fewerTurnsChange,
    lengthen: lengthenChange,
} as const;

/** One try of fix `kind` for every target: its changes and what it says, or null */
function tryFix(
    at: FixTry,
    kind: PositionFixKind,
    targets: readonly FixTarget[],
):
    | (Omit<
          PositionFix,
          "kind" | "targets" | "edit" | "start" | "end" | "catchMoves"
      > & {
          changes: CueChangeFor[];
      })
    | null {
    if (kind === "shortenBefore") {
        const made = shortenBeforeChanges(at, targets);
        return (
            made && {
                changes: made.changes,
                counts: made.counts,
                ...(made.first && { before: made.first }),
            }
        );
    }
    const changes: CueChangeFor[] = [];
    let said: NonNullable<TargetChange> | null = null;
    for (const t of targets) {
        const cue = at.show.cues.find((c) => c.id === t.cueId)!;
        const made = TARGET_CHANGES[kind](at, t, cue);
        if (!made) return null;
        said ??= made;
        changes.push(made.change);
    }
    return (
        said && {
            changes,
            counts: said.counts,
            ...(said.turns && { turns: said.turns }),
            ...(said.length && { length: said.length }),
        }
    );
}

/**
 * Plans fix `kind` for `targets` and checks it against the planner (the header has the rules).
 * Null when it doesn't apply to every target, has no room, or wouldn't clear the marks.
 * `before` is the show compiled as it is, when the caller has it.
 */
export function planPositionFix({
    show,
    kind,
    targets,
    labelFor,
    before = compile(show, show.cues),
}: {
    show: FixShow;
    kind: PositionFixKind;
    targets: readonly FixTarget[];
    labelFor: (ids: readonly number[]) => string | null;
    before?: ShowCues;
}): PositionFix | null {
    const live = targets.filter((t) => t.marcherIds.length > 0);
    const wanted: FixableMark = kind === "lengthen" ? "tooShort" : "prep";
    // every target is a placed cue with a length, marked so for all its performers
    const marked = (t: FixTarget) => {
        const cue = show.cues.find((c) => c.id === t.cueId);
        return (
            cue !== undefined &&
            cue.length !== null &&
            before.countOfBeat.has(cue.beatId) &&
            t.marcherIds.every(
                (m) => fixableMark(before.compiled, cue.id, m) === wanted,
            )
        );
    };
    if (live.length === 0 || !live.every(marked)) return null;
    for (let extra = 0; extra < TRIES; extra++) {
        const made = tryFix({ show, before, extra }, kind, live);
        if (!made) return null;
        const { changes, ...said } = made;
        const write = writeOf(changes, labelFor);
        if (!clears(show, before, live, write)) continue;
        const cue = show.cues.find((c) => c.id === live[0]!.cueId)!;
        const own = changes.find((c) => c.cue.id === cue.id);
        const was = before.countOfBeat.get(cue.beatId)!;
        const start =
            own?.beatId !== undefined
                ? before.countOfBeat.get(own.beatId)!
                : was;
        return {
            ...said,
            kind,
            targets: live,
            edit: write.edit,
            start,
            // a lower number is caught where it was
            end:
                kind === "fewerTurns"
                    ? was + cue.length!
                    : start + (own?.length ?? cue.length!),
            catchMoves:
                kind === "later" && guardMoveOf(cue.value)?.kind === "toss",
        };
    }
    return null;
}

/** Every fix that applies to `targets`, in the menu's order (`POSITION_FIX_KINDS`) */
export function positionFixes(
    args: Omit<Parameters<typeof planPositionFix>[0], "kind">,
): PositionFix[] {
    const before = args.before ?? compile(args.show, args.show.cues);
    return POSITION_FIX_KINDS.flatMap((kind) => {
        const fix = planPositionFix({ ...args, before, kind });
        return fix ? [fix] : [];
    });
}

/**
 * The marked steps of the ripple Position cue `cueId` is a step of (`rippleWave`): each step's
 * cue with its performers that have `mark`. Empty when it is no step of a ripple, or fewer than
 * two of its steps have that mark (one is the cue's own fix).
 */
export function markedRippleSteps(
    show: Pick<FixShow, "cues">,
    before: Pick<ShowCues, "compiled" | "countOfBeat">,
    cueId: number,
    mark: FixableMark,
): FixTarget[] {
    const wave = rippleWave(show.cues, cueId, (id) =>
        before.countOfBeat.get(id),
    );
    if (wave.length < 2) return [];
    const steps = wave.flatMap((cue): FixTarget[] => {
        const ids = markedPerformers(before, cue)[mark];
        return ids.length > 0 ? [{ cueId: cue.id, marcherIds: ids }] : [];
    });
    return steps.length > 1 ? steps : [];
}
