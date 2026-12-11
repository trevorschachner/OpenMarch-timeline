/**
 * Turns one marcher's compiled Position segments into what the Horn/Equipment
 * channel plays over the show (ADR 0015 D-3; performer-behavior.md sections
 * 2.2 and 8.3): a hold, a transition from one hold to another, or a guard
 * move (a toss or spin) over the position underneath it.
 *
 * A hold is a horn state ("up", "carry", "trail") or a guard position by its
 * id ("rifle.present"): `HoldRef`.
 *
 * Timing, in the show's count clock (the number `c` is count c's click):
 *
 * - a lasting or momentary value holds from its click, and the value under a
 *   momentary one comes back on the click after it ends;
 * - a transition of L counts runs from the click of `count - L + 1` to the
 *   click of its count, as the compile gives it;
 * - a snap (a zero-length transition) is keyed in fixed time: it runs for
 *   {@link SNAP_SECONDS} before its click, at the tempo of the count before
 *   the click, and never longer than that count;
 * - a momentary move runs from its lead before its click (its release,
 *   which it records) to the end of its settle count (`moveSpan`), over the
 *   position underneath when it starts, which it holds when it ends. Any
 *   event starting inside a move wins from its own start and the move ends
 *   there: a lasting position the compile brings in where the move's cue
 *   ends cuts the move on that count. A move that would start before the
 *   event before it starts where that one does, partway into its row.
 *
 * The planner doesn't know the performer's piece: it plays every move and
 * position the cues name, and `equipmentSpans.ts` keeps those that fit the
 * piece in hand. There, too, a move cut by a position that is only another
 * name for the hold under it on that piece gets its full length back.
 * Values without an animation yet (battery positions, tosses with no move)
 * keep the hold underneath.
 *
 * What draws each event is a bake row the window names from it
 * (`hornRows.ts`): a hold row looping; for a transition, a row of the two
 * holds blended, played once over the event; for a move, a row sampled
 * from the move at its `work.length` and `work.airSeconds`, played once, a
 * count a count, phased from `work.release`. Pure: no three.js.
 */
import type { CueSegment, PerformerCarry } from "@openmarch/core";
import type { HoldFamily } from "../instruments/holds";
import { carryForSection } from "../instruments/catalog";
import { guardMoveOf, guardPositionOf, type HoldRef } from "../guard";
import { airBucket } from "../guard/arc";
import { airCounts, moveSpan, playedLength } from "../guard/sample";

/**
 * What a marcher carries, for the cues that fit them: their section's usual
 * equipment. The 3D window fits cues and picks the Horn/Equipment default by
 * it.
 */
export function sectionCueCarry(section: string): PerformerCarry {
    return performerCarryOf(carryForSection(section)?.family ?? null);
}

/** What a performer carrying `family` carries, as the cue compile groups it. */
export function performerCarryOf(family: HoldFamily | null): PerformerCarry {
    switch (family) {
        case null:
            return "none";
        case "snare":
        case "tenors":
        case "bass":
        case "cymbals":
            return "battery";
        case "flag":
        case "swingFlag":
        case "doubleSwingFlag":
            return "flag";
        case "rifle":
            return "rifle";
        case "sabre":
            return "sabre";
        default:
            return "winds";
    }
}

/** How long a snap takes, in seconds (glossary: "about 0.2 s"). */
export const SNAP_SECONDS = 0.2;

/**
 * The hold a library value plays: a horn state or a guard position. Null
 * for a move (`guardMoveOf`) or a value with no animation yet.
 */
export function hornHoldOf(value: string | null): HoldRef | null {
    switch (value) {
        case "builtin:horn.up":
            return "up";
        case "builtin:horn.down":
            return "carry";
        case "builtin:horn.trail":
            return "trail";
        default:
            return guardPositionOf(value);
    }
}

/** A guard move an event plays, as its bake row is named. */
export interface HornWork {
    /** The move's id: its cue value without "builtin:", e.g. "rifle.toss1". */
    move: string;
    /**
     * Count clock of the move's first click (its cue's count): its row is
     * phased from here, also when the event starts later (a clipped prep).
     */
    release: number;
    /** The counts it plays at: the cue's, or the move's minimum when that's longer. */
    length: number;
    /** A toss's seconds in the air, bucketed (`airBucket`); 0 for a spin. */
    airSeconds: number;
}

export interface HornEvent {
    /** Count clock where this event starts. */
    from: number;
    /**
     * A transition's end (its click), or a move's (its settle's end, or
     * where a later event cuts it); equal to `from` for a hold.
     */
    to: number;
    /** The hold, a transition's target, or the position under a move. */
    state: HoldRef;
    /** A transition's start hold, or the position under a move; null for a hold. */
    fromState: HoldRef | null;
    /** A move playing from `from` to `to`; `state` is the position underneath it. */
    work?: HornWork;
}

export interface HornPlanOptions {
    /** The hold before any cue: the look's (the window's preview setting). */
    defaultState: HoldRef;
    /** Seconds per count of count index `k` (the count clock's tempo). */
    secondsPerCount: (k: number) => number;
    snapSeconds?: number;
}

/**
 * The channel's events in order, each running until the next one's `from`.
 * A transition or move that would start before the event before it (a
 * cut-short pile-up) starts where that one does; an event starting inside
 * a move ends the move there.
 */
export function planHornChannel(
    segments: readonly CueSegment[],
    {
        defaultState,
        secondsPerCount,
        snapSeconds = SNAP_SECONDS,
    }: HornPlanOptions,
): HornEvent[] {
    const out: HornEvent[] = [
        { from: 0, to: 0, state: defaultState, fromState: null },
    ];
    /** Whether the last event is the hold a move settles into, at the move's end. */
    let settling = false;
    /** Appends `e`; an event starting where the last one does replaces it. */
    const push = (e: HornEvent) => {
        // an event inside a move's settle comes before the hold it ends in
        if (settling && e.from < out[out.length - 1].from) out.pop();
        settling = false;
        const last = out[out.length - 1];
        const from = Math.max(e.from, last.from);
        if (from === last.from) out.pop();
        else if (last.work && from < last.to) last.to = from;
        out.push({ ...e, from, to: Math.max(e.to, from) });
    };
    const hold = (at: number, state: HoldRef) =>
        push({ from: at, to: at, state, fromState: null });
    /** The hold segment `seg`'s value plays; null keeps the hold underneath. */
    const targetOf = (seg: CueSegment) =>
        seg.kind === "default" ? defaultState : hornHoldOf(seg.value);
    let current = defaultState;
    for (const seg of segments) {
        const move = seg.kind === "momentary" ? guardMoveOf(seg.value) : null;
        if (move) {
            if (!(seg.to > seg.from)) continue;
            const { lead, total } = moveSpan(move, seg.to - seg.from);
            const length = playedLength(move, seg.to - seg.from);
            const from = seg.from - lead;
            const airSeconds = move.air
                ? airBucket(airCounts(move, length) * secondsPerCount(seg.from))
                : 0;
            push({
                from,
                to: from + total,
                state: current,
                fromState: current,
                work: { move: move.id, release: seg.from, length, airSeconds },
            });
            // a value the compile brings in where the cue ends cuts the move there
            hold(from + total, current);
            settling = true;
            continue;
        }
        // The default is the look's hold: the first event, and what comes
        // back after a momentary value. A value with no animation yet keeps
        // the hold underneath.
        const target = targetOf(seg);
        if (target === null || target === current) continue;
        if (seg.kind !== "transition") {
            hold(seg.from, target);
        } else {
            let from = seg.from;
            if (seg.snap || !(seg.to > seg.from)) {
                const k = Math.max(Math.ceil(seg.to) - 1, 0);
                from = seg.to - Math.min(snapSeconds / secondsPerCount(k), 1);
            }
            push({ from, to: seg.to, state: target, fromState: current });
            hold(seg.to, target);
        }
        current = target;
    }
    return out;
}

/**
 * The event playing at count clock `c`: the last one starting at or
 * before it. `hint`, the last answer, makes a forward scan cheap.
 */
export function hornEventAt(
    events: readonly HornEvent[],
    c: number,
    hint = 0,
): number {
    let i =
        hint >= 0 && hint < events.length && events[hint].from <= c ? hint : 0;
    while (i + 1 < events.length && events[i + 1].from <= c) i++;
    return i;
}
