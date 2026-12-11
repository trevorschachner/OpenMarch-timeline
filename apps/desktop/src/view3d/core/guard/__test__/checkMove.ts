/**
 * The checks every guard move must pass, for each family's own tests:
 *
 *     checkMove(move, { from: holdOf("rifle", "rifle.portArms"), to: ... });
 *
 * It plays the move at several lengths and tempos and throws on the first
 * sample that breaks a rule, naming the move, the length, the tempo and
 * the count. Not a test file itself.
 */
import { dot, mul, sub } from "../../instruments/arm";
import { guardModel } from "../../instruments/guard";
import {
    FOREARM,
    SHOULDER_L,
    SHOULDER_R,
    UPPER_ARM,
    type Hold,
} from "../../instruments/holds";
import type { Vec3 } from "../../instruments/mesh";
import { airBucket, arcPoint, riseFor } from "../arc";
import { angleBetween, conj, frameOf, compose, type Frame } from "../frame";
import type { GuardFamilyId, GuardMove, MoveKey } from "../move";
import { PALM, balancePoint } from "../pose";
import {
    airCounts,
    moveSpan,
    sampleMove,
    turnsIn,
    type MoveContext,
    type MoveSample,
} from "../sample";

export interface MoveCheck {
    /** The position underneath, before and after. */
    from: Hold;
    to: Hold;
    /** Cue lengths to play; absent: the shortest, one more, and 6 (a spin: 1, 2, 3 and 6). */
    lengths?: readonly number[];
}

export const CHECK_SECONDS_PER_COUNT = [0.25, 0.5, 1.0] as const;
export const CHECK_SAMPLES_PER_COUNT = 60;
/** Between two samples in the hand: the origin's jump, meters, and the piece's turn, degrees. */
const MAX_JUMP = 0.12;
const MAX_TURN_DEG = 40;
const SLACK = 0.02;
const HEAD = { center: [0, 1.62, 0] as Vec3, radius: 0.14 };
const TORSO = { x: 0.17, yMin: 0.95, yMax: 1.5, z: 0.11 };
const DEG = 180 / Math.PI;

const dist = (a: Vec3, b: Vec3) => Math.hypot(...sub(a, b));
const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
const numbersOf = (v: unknown): number[] =>
    typeof v === "number"
        ? [v]
        : v && typeof v === "object"
          ? Object.values(v).flatMap(numbersOf)
          : [];
const hasHandOn = (k: Pick<MoveKey, "right" | "left">) =>
    "on" in k.right || "on" in k.left;

/** Each family's model, for where the piece ends. */
const MODEL = { flag: "flag6", rifle: "rifle", sabre: "sabre" } as const;
const spans = new Map<GuardFamilyId, [number, number]>();
/** Where the piece's two ends sit along its +Z, meters from its origin, measured off its model. */
function spanOf(family: GuardFamilyId): [number, number] {
    let span = spans.get(family);
    if (!span) {
        span = [Infinity, -Infinity];
        for (const { positions } of guardModel(MODEL[family], "low").pieces)
            for (let i = 2; i < positions.length; i += 3)
                span = [
                    Math.min(span[0], positions[i]),
                    Math.max(span[1], positions[i]),
                ];
        spans.set(family, span);
    }
    return span;
}

/** One played cue: its samples in order, and how to name a failure in it. */
interface Run {
    move: GuardMove;
    ctx: MoveContext;
    /** Counts in the air; 0 for a spin. */
    air: number;
    samples: { t: number; s: MoveSample; frame: Frame }[];
    fail: (t: number, message: string) => never;
}

function checkTossKeys(move: GuardMove, fail: (m: string) => never): void {
    const { air, keys, lead } = move;
    if (!air) return fail("a toss needs its air");
    if (!(lead > 0)) fail("a toss needs a prep: its lead is not above 0");
    if (keys[keys.length - 1].at !== 0)
        fail("the last key is the release and must be at 0");
    // at -lead the piece is still in the position before, which would hide the key
    if (!(keys[0].at > -lead))
        fail(`the first key must come after the lead starts, at ${-lead}`);
    if (!Number.isInteger(air.turns)) fail("the turns are not whole");
    if (!(air.minLength - 1 - air.catchEarly > 0))
        fail("no time in the air at its minimum length");
    if (!hasHandOn(air.catch)) fail("the catch has no hand on the piece");
    const off =
        angleBetween(
            frameOf(keys[keys.length - 1].piece).q,
            frameOf(air.catch.piece).q,
        ) * DEG;
    if (off >= 90)
        fail(
            `the catch is ${off.toFixed(0)} degrees from the release; whole turns can't land it`,
        );
}

function checkSpinKeys(move: GuardMove, fail: (m: string) => never): void {
    const { keys, loop } = move;
    if (!loop || loop <= 0) return fail("a spin needs its loop's length");
    // the player starts a spin on the first click and would ignore it
    if (move.lead !== 0) fail("a spin has no prep: its lead must be 0");
    const [first, last] = [keys[0], keys[keys.length - 1]];
    if (first.at !== 0 || last.at !== loop)
        fail("the loop's keys must run from 0 to its length");
    const [a, b] = [frameOf(first.piece), frameOf(last.piece)];
    if (dist(a.o, b.o) > 1e-6 || angleBetween(a.q, b.q) > 1e-6)
        fail("the loop's last key is not its first");
}

/** What can be told from the keys alone. */
function checkKeys(move: GuardMove): void {
    const fail = (message: string): never => {
        throw new Error(`${move.id}: ${message}`);
    };
    const { keys } = move;
    if (keys.length === 0) fail("no keys");
    keys.forEach((k, i) => {
        if (!hasHandOn(k)) fail(`key ${i} has no hand on the piece`);
        if (i === 0) return;
        if (!(k.at > keys[i - 1].at))
            fail(`key ${i} is not after key ${i - 1}`);
        const turn =
            angleBetween(frameOf(keys[i - 1].piece).q, frameOf(k.piece).q) *
            DEG;
        if (turn > 170)
            fail(
                `keys ${i - 1} and ${i} are half a turn apart; add a key between them to say which way it turns`,
            );
    });
    if (move.kind === "toss") checkTossKeys(move, fail);
    else checkSpinKeys(move, fail);
}

function play(
    move: GuardMove,
    check: MoveCheck,
    length: number,
    secondsPerCount: number,
): Run {
    const air = airCounts(move, length);
    const ctx: MoveContext = {
        length,
        airSeconds: airBucket(air * secondsPerCount),
        from: check.from,
        to: check.to,
    };
    const { lead, total } = moveSpan(move, length);
    const n = CHECK_SAMPLES_PER_COUNT;
    const samples = [];
    for (let i = 0; i <= Math.round(total * n); i++) {
        const t = (i - lead * n) / n;
        const s = sampleMove(move, ctx, t);
        samples.push({ t, s, frame: frameOf(s.hold.instrument) });
    }
    const fail = (t: number, message: string): never => {
        throw new Error(
            `${move.id} L=${length} ${secondsPerCount}s/count t=${t.toFixed(3)}: ${message}`,
        );
    };
    return { move, ctx, air, samples, fail };
}

/** The move starts in `from`, and is in `to` from the cue's last click on. */
function checkEnds({ move, ctx, samples, fail }: Run): void {
    const { lead, total } = moveSpan(move, ctx.length);
    const at = (t: number) => sampleMove(move, ctx, t).hold;
    if (!same(at(-lead), ctx.from))
        fail(-lead, "the hold is not the position before");
    for (const t of [total - lead - 1, total - lead])
        if (!same(at(t), ctx.to)) fail(t, "the hold is not the position after");
    for (const { t, s } of samples)
        if (!numbersOf(s).every(Number.isFinite))
            fail(t, "a number is not finite");
}

/** A toss releases on the first click and is caught on a click or an "and". */
function checkClicks({ move, ctx, air, fail }: Run): void {
    if (move.kind !== "toss") return;
    const inAir = (t: number) => sampleMove(move, ctx, t).inAir;
    if (!Number.isInteger(air * 2)) fail(air, "the catch is off the click");
    if (inAir(-move.lead / 2) || inAir(0))
        fail(0, "in the air before the release");
    if (!inAir(1e-3)) fail(1e-3, "not in the air just after the first click");
    if (!inAir(air - 1e-3)) fail(air - 1e-3, "caught before its click");
    if (inAir(air)) fail(air, "still in the air on the catch's click");
}

function checkArms({ move, samples, fail }: Run): void {
    const reach = UPPER_ARM + FOREARM + SLACK;
    const [from, to] = spanOf(move.family);
    for (const { t, s, frame } of samples) {
        const { right, left, instrument } = s.hold;
        for (const [name, arm, shoulder] of [
            ["right", right, SHOULDER_R],
            ["left", left, SHOULDER_L],
        ] as const) {
            const d = dist(arm.wrist, shoulder);
            if (d > reach)
                fail(
                    t,
                    `the ${name} wrist is ${d.toFixed(3)} m from its shoulder, out of reach`,
                );
        }
        const holding = (["right", "left"] as const).filter((h) => s.on[h]);
        if (s.inAir) {
            if (holding.length > 0)
                fail(t, `the ${holding[0]} hand is on the piece in the air`);
            continue;
        }
        // a hand holds the piece when its wrist is a palm's length from the piece, end to end
        const off = (wrist: Vec3) => {
            const d = sub(wrist, frame.o);
            const z = instrument.bellAxis;
            const along = dot(d, z);
            const past = Math.max(from - along, 0, along - to);
            return Math.hypot(...sub(d, mul(z, along)), past);
        };
        if (holding.length === 0) fail(t, "no hand is on the piece");
        for (const hand of holding) {
            const d = off(s.hold[hand].wrist);
            if (d > PALM + SLACK)
                fail(
                    t,
                    `the ${hand} hand is on the piece by the sample, but its wrist is ${d.toFixed(3)} m from it`,
                );
        }
    }
}

/** The balance point (a spin: the origin) stays out of the head and the torso. */
function checkBody({ move, samples, fail }: Run): void {
    for (const { t, frame } of samples) {
        const p = balancePoint(frame, move.air?.balance ?? 0);
        const at = `[${p.map((v) => v.toFixed(3)).join(", ")}]`;
        if (dist(p, HEAD.center) < HEAD.radius)
            fail(t, `the balance point is inside the head at ${at}`);
        if (
            Math.abs(p[0]) < TORSO.x &&
            p[1] > TORSO.yMin &&
            p[1] < TORSO.yMax &&
            Math.abs(p[2]) < TORSO.z
        )
            fail(t, `the balance point is inside the torso at ${at}`);
    }
}

/** In the hand the piece moves without a jump, and the hands never jump at all. */
function checkContinuity({ samples, fail }: Run): void {
    for (let i = 1; i < samples.length; i++) {
        const [a, b] = [samples[i - 1], samples[i]];
        for (const side of ["right", "left"] as const) {
            const jump = dist(a.s.hold[side].wrist, b.s.hold[side].wrist);
            if (jump > MAX_JUMP)
                fail(b.t, `the ${side} wrist jumps ${jump.toFixed(3)} m`);
        }
        if (a.s.inAir || b.s.inAir) continue;
        const jump = dist(a.frame.o, b.frame.o);
        if (jump > MAX_JUMP) fail(b.t, `the piece jumps ${jump.toFixed(3)} m`);
        const turn = angleBetween(a.frame.q, b.frame.q) * DEG;
        if (turn > MAX_TURN_DEG)
            fail(
                b.t,
                `the piece turns ${turn.toFixed(0)} degrees in one sample`,
            );
    }
}

/** In the air the balance point follows the arc and the piece turns `turns` times. */
function checkAir({ move, ctx, air, samples, fail }: Run): void {
    if (!move.air) return;
    const { balance, plane, turns } = move.air;
    const flight = samples.filter(({ t }) => t >= 0 && t <= air);
    const [release, caught] = [0, air].map((t) =>
        balancePoint(
            frameOf(sampleMove(move, ctx, t).hold.instrument),
            balance,
        ),
    );
    const rise = riseFor(ctx.airSeconds);
    let turned = 0;
    flight.forEach(({ t, s, frame }, i) => {
        const off = dist(
            balancePoint(frame, balance),
            arcPoint(release, caught, rise, t / air),
        );
        if (off > 1e-6)
            fail(t, `the balance point is ${off.toFixed(4)} m off the arc`);
        if (s.inAir && Math.abs(s.turnRate * air - turns) > 1e-9)
            fail(
                t,
                `the turn rate is ${s.turnRate}, not ${turns} turns over the air`,
            );
        if (i > 0)
            turned += turnsIn(
                plane,
                compose(frame.q, conj(flight[i - 1].frame.q)),
            );
    });
    // whole turns, give or take the little the catch's pose differs from the release's
    if (Math.abs(turned - turns) > 0.25)
        fail(
            air,
            `the piece turned ${turned.toFixed(2)} times in the air, not ${turns}`,
        );
}

const lengthsFor = (move: GuardMove): number[] => {
    const min = move.air?.minLength;
    return min === undefined ? [1, 2, 3, 6] : [...new Set([min, min + 1, 6])];
};

/** Throws on the first rule `move` breaks between the positions `check.from` and `check.to`. */
export function checkMove(move: GuardMove, check: MoveCheck): void {
    checkKeys(move);
    for (const length of check.lengths ?? lengthsFor(move))
        for (const secondsPerCount of CHECK_SECONDS_PER_COUNT) {
            const run = play(move, check, length, secondsPerCount);
            checkEnds(run);
            checkClicks(run);
            checkArms(run);
            checkBody(run);
            checkContinuity(run);
            checkAir(run);
        }
}
