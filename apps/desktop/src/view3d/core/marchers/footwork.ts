/**
 * Which foot each count steps off on, and when the steps of a walk that
 * leaves or arrives partway through a count fall (docs/3d/technique.md,
 * "Step-off foot" and "Between the counts").
 *
 * Everyone steps off on the foot the band is on at that count: the show's
 * step-off foot on a set's odd counts, the other on its even ones. A ripple
 * quicker than one count at a time has no such foot, so everyone in it steps
 * off on the show's, and takes whole steps from the moment they leave.
 */
import type { Foot } from "./planner";

/** One performer's walk in its own counts, on the count clock. */
export interface OwnWalk {
    readonly start: number;
    readonly end: number;
}

/** Count clocks closer than this are the same moment: far less than a tick of 1/480. */
const SAME = 1e-4;
/**
 * The shortest stand between two moves the feet close for, in counts. With
 * less, they walk on, one step taking up the difference.
 */
const LEAST_STAND = 0.75;

const other = (foot: Foot): Foot => (foot === "left" ? "right" : "left");

const nearest = (c: number): number => {
    const whole = Math.round(c);
    return Math.abs(c - whole) <= SAME ? whole : c;
};

/**
 * The foot a move steps off on, per count 0..K-1. `setStarts` are the counts
 * the sets start on (a set's count 1), ascending; before the first, the
 * counts go from the show's start.
 */
export function stepOffFeet(
    K: number,
    setStarts: readonly number[],
    stepOffFoot: Foot,
): Foot[] {
    const feet: Foot[] = [];
    let start = 0;
    let next = 0;
    for (let k = 0; k < K; k++) {
        while (next < setStarts.length && setStarts[next]! <= k)
            start = setStarts[next++]!;
        feet.push((k - start) % 2 === 0 ? stepOffFoot : other(stepOffFoot));
    }
    return feet;
}

/** Whether a walk leaves or arrives partway through a count. */
export const betweenCounts = (w: OwnWalk): boolean =>
    !Number.isInteger(nearest(w.start)) || !Number.isInteger(nearest(w.end));

/** `feet` with every count of `walks` stepping off on `foot`. */
export function withFoot(
    feet: readonly Foot[],
    walks: readonly OwnWalk[],
    foot: Foot,
): Foot[] {
    const out = [...feet];
    for (const w of walks)
        for (
            let k = Math.max(Math.floor(nearest(w.start)), 0);
            k < Math.min(Math.ceil(nearest(w.end)), out.length);
            k++
        )
            out[k] = foot;
    return out;
}

/** Step boundaries off the counts: step i runs over t[i]..t[i+1]. */
export interface StepTimes {
    readonly t: readonly number[];
    /** Steps per count, equal for every even step of a walk. */
    readonly rate: readonly number[];
}

/**
 * The steps of a performer over K counts when some of their walks leave or
 * arrive partway through one: a step a count as everyone's, and in each of
 * `walks` even steps from the moment it leaves to the moment it arrives, as
 * near a count each as fits.
 *
 * @param walks - the walks between the counts, ascending, not overlapping
 * @param moving - whether the performer travels on a whole count outside them
 * @param marksTime - whether they mark time through it when they don't
 */
export function stepTimes(
    K: number,
    walks: readonly OwnWalk[],
    moving: (count: number) => boolean,
    marksTime: (count: number) => boolean,
): StepTimes {
    const t = [0];
    const rate: number[] = [];
    /** Whether the last step travels; standing when the show starts */
    let travels = false;
    const stepTo = (end: number, isTravel: boolean, r?: number) => {
        rate.push(r ?? 1 / (end - t[t.length - 1]!));
        t.push(end);
        travels = isTravel;
    };

    /** From where the last step ended to `to`: the counts outside the walks */
    const fill = (to: number, walkNext: boolean) => {
        const at = t[t.length - 1]!;
        const up = Math.ceil(at);
        if (up > at && up + 1 <= to) {
            // back onto the counts after arriving between them
            const left = up - at;
            if (moving(up)) {
                if (left < LEAST_STAND) stepTo(up + 1, true);
                else stepTo(up, false);
            } else if (marksTime(up) && left < 0.5) stepTo(up + 1, false);
            else {
                // the close takes its whole count, wherever they arrive
                stepTo(at + 1, false, 1);
                stepTo(up + 1, false);
            }
        } else if (up > at && up <= to && (up < to || !walkNext))
            stepTo(up, false);
        let c = t[t.length - 1]!;
        while (Number.isInteger(c) && c + 1 <= to) {
            stepTo(c + 1, moving(c), 1);
            c++;
        }
        const left = to - c;
        if (left <= SAME) return;
        // too short to stand between two moves: the walk's first step takes it
        if (walkNext && travels && left < LEAST_STAND) return;
        const back = t[t.length - 2];
        if (
            !travels &&
            left < 0.5 &&
            back !== undefined &&
            marksTime(Math.floor(back))
        ) {
            t.pop();
            rate.pop();
        }
        stepTo(to, false);
    };

    for (const walk of walks) {
        const start = Math.max(nearest(walk.start), t[t.length - 1]!);
        const end = Math.min(nearest(walk.end), K);
        if (end - start <= SAME) continue;
        fill(start, true);
        const n = Math.max(Math.round(end - start), 1);
        const each = (end - start) / n;
        const pace = Math.abs(each - 1) <= SAME ? 1 : 1 / each;
        for (let i = 1; i <= n; i++) {
            const to = i === n ? end : start + i * each;
            // the first step may start early, where the last move ended
            const late = i === 1 && start - t[t.length - 1]! > SAME;
            stepTo(to, true, late ? undefined : pace);
        }
    }
    fill(K, false);
    return { t, rate };
}
