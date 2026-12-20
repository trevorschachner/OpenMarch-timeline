// The eyes follow a toss by its height (docs/3d/guard/README.md, "Body work").
import { describe, expect, it } from "vitest";
import { HEAD_UP } from "../../instruments/arm";
import { NECK_TRACK_SHARE, TRACK_MAX, trackPitch, trackShare } from "../eyes";
import { GUARD_FAMILIES, holdOf } from "../index";
import type { GuardMove } from "../move";
import { HANDS_EARLY, sampleMove, type MoveContext } from "../sample";

const TOSSES = Object.values(GUARD_FAMILIES)
    .flatMap((f) => Object.values(f.moves))
    .filter((m) => m.kind === "toss");

/** The toss's head over its whole row, every 60th of a count. */
function heads(move: GuardMove, turns: number, length: number) {
    const ctx: MoveContext = {
        length,
        turns,
        from: holdOf(move.family, "up"),
        to: holdOf(move.family, move.ends ?? "up"),
    };
    const out: { t: number; pitch: number; neck: number; inAir: boolean }[] =
        [];
    for (let i = -Math.round(move.lead * 60); i <= length * 60 + 30; i++) {
        const t = i / 60;
        const s = sampleMove(move, ctx, t);
        const h = s.hold.head ?? HEAD_UP;
        out.push({
            t,
            pitch: h.pitch,
            neck: ("neck" in h ? h.neck : 0) ?? 0,
            inAir: s.inAir,
        });
    }
    return out;
}

const rifleToss = GUARD_FAMILIES.rifle.moves["rifle.toss"];
const flagToss = GUARD_FAMILIES.flag.moves["flag.toss"];

describe("the eyes follow a toss by its height", () => {
    it("scales with the toss's peak: a 1 barely lifts, a 6 tracks near the top of the range", () => {
        const top = (turns: number, length: number) =>
            Math.max(...heads(rifleToss, turns, length).map((h) => h.pitch));
        const one = top(1, 1);
        const four = top(4, 2);
        const six = top(6, 3);
        expect(one - HEAD_UP.pitch).toBeGreaterThan(0.5);
        expect(one - HEAD_UP.pitch).toBeLessThan(7);
        expect(four).toBeGreaterThan(one + 8);
        expect(six).toBeGreaterThan(four + 5);
        expect(six).toBeGreaterThan(HEAD_UP.pitch + TRACK_MAX * 0.85);
        expect(trackShare(1.5)).toBeLessThan(0.2);
        expect(trackShare(4.6)).toBe(1);
    });

    it("tracks the piece up and back down: highest near the peak, low at the release and the catch", () => {
        const h = heads(rifleToss, 6, 3);
        const air = h.filter((x) => x.inAir);
        const peakAt = air.reduce((a, b) => (b.pitch > a.pitch ? b : a)).t;
        expect(peakAt).toBeGreaterThan(0.5);
        expect(peakAt).toBeLessThan(2.5);
        const at = (t: number) => h.find((x) => Math.abs(x.t - t) < 1e-9)!;
        expect(at(0.1).pitch).toBeLessThan(at(1).pitch);
        expect(at(2.5).pitch).toBeLessThan(at(1.5).pitch);
    });

    it("stays inside the neck's range and turns smoothly, for every toss at every number", () => {
        for (const move of TOSSES)
            for (const turns of [1, 4, 6, 10])
                for (const length of [1, 2, 3, 5]) {
                    const h = heads(move, turns, length);
                    for (let i = 0; i < h.length; i++) {
                        const { pitch, neck } = h[i];
                        expect(pitch).toBeLessThanOrEqual(
                            HEAD_UP.pitch + TRACK_MAX + 1e-9,
                        );
                        expect(neck).toBeGreaterThanOrEqual(0);
                        expect(neck).toBeLessThanOrEqual(
                            NECK_TRACK_SHARE * TRACK_MAX + 1e-9,
                        );
                        // never more than 4 degrees a 60th of a count (120 degrees a beat at 120 bpm)
                        if (i > 0) {
                            const step = Math.abs(pitch - h[i - 1].pitch);
                            expect(
                                step,
                                `${move.id} ${turns} L${length} t ${h[i].t}`,
                            ).toBeLessThan(4);
                            expect(
                                Math.abs(neck - h[i - 1].neck),
                            ).toBeLessThan(2);
                        }
                    }
                }
    });

    it("is back to the catch position's head by the hands' quarter count, and stays there", () => {
        for (const move of [rifleToss, flagToss])
            for (const length of [1, 2, 4]) {
                const caught = holdOf(move.family, move.ends ?? "up").head;
                for (const h of heads(move, 4, length))
                    if (h.t >= length - HANDS_EARLY) {
                        expect(h.pitch).toBeCloseTo(
                            (caught ?? HEAD_UP).pitch,
                            9,
                        );
                        expect(h.neck).toBeCloseTo(0, 9);
                    }
            }
    });

    it("does not look up at a piece below the chest", () => {
        expect(trackPitch([0, 1.2, 0.3], 9)).toBe(0);
        expect(trackPitch([0, 3, 0.3], 9)).toBeGreaterThan(30);
    });
});
