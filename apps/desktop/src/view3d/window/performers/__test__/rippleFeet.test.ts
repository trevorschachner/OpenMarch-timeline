import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { Manifest } from "@/view3d/render/step-blend.js";
import {
    fakeShowPositions,
    linearTrack,
    type Track,
} from "@/view3d/__test__/fakePositions";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { buildCountClock } from "@/view3d/core/marchers/countClock";
import {
    bodyAt,
    eventIndexAt,
    type MarcherPlan,
} from "@/view3d/core/marchers/planner";
import {
    compileWindowCues,
    planShow,
    setStartCounts,
} from "../marchers/marcherMotion";

const manifest = JSON.parse(
    fs.readFileSync(
        path.resolve(__dirname, "../../../assets/om-pose/manifest.json"),
        "utf8",
    ),
) as Manifest;
const fp = FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
const COUNTS = 32;
const COUNT_MS = 500;
const beats = Array.from({ length: COUNTS }, (_, k) => ({
    id: k + 1,
    timestamp: k * 0.5,
    duration: 0.5,
}));
const clock = buildCountClock(beats);

/** A ripple: each marcher takes 8 to 5 steps over their own counts [from, to]. */
function ripple(
    walks: (readonly [from: number, to: number])[],
    setStarts = [0],
    rippleOf = (_: number) => 1,
) {
    const ids = walks.map((_, i) => i + 1);
    const tracks = new Map<number, Track>(
        walks.map(([from, to], i) => [
            i + 1,
            linearTrack(
                { x: 800 + i * 30, y: 500 },
                { x: 800 + i * 30, y: 500 + (to - from) * 12 },
                from * COUNT_MS,
                to * COUNT_MS,
            ),
        ]),
    );
    const positions = fakeShowPositions(
        tracks,
        new Map(
            walks.map(([from, to], i) => [
                i + 1,
                [
                    {
                        rippleId: rippleOf(i),
                        startMs: from * COUNT_MS,
                        endMs: to * COUNT_MS,
                    },
                ],
            ]),
        ),
    );
    const cues = compileWindowCues(
        ids.map((id) => ({ id, section: "Trumpet" })),
        beats,
        "left",
        { setStarts },
    );
    const plan = (previous: ReturnType<typeof planShow> | null = null) =>
        planShow(
            ids,
            positions,
            ids.map(() => 1 as const),
            clock,
            fp,
            manifest,
            cues,
            previous,
        );
    return { plan, plans: plan().plans as MarcherPlan[], positions, ids };
}

const stepOff = (plan: MarcherPlan) =>
    plan.events.find((e) => e.clip.startsWith("stepoff"))!;

describe("a ripple a count at a time", () => {
    it("steps off on the foot of each one's own count", () => {
        const { plans } = ripple([0, 1, 2, 3, 6].map((k) => [k, k + 8]));
        expect(plans.map((p) => stepOff(p).foot)).toEqual([
            "left",
            "right", // count 2
            "left",
            "right", // count 4
            "left", // count 7
        ]);
        expect(plans.map((p) => stepOff(p).count)).toEqual([0, 1, 2, 3, 6]);
    });

    it("counts from the set it's in", () => {
        // the set starts after 7 counts: count 8 of the show is its count 1
        const { plans } = ripple(
            [
                [7, 15],
                [8, 16],
            ],
            [0, 7],
        );
        expect(plans.map((p) => stepOff(p).foot)).toEqual(["left", "right"]);
    });
});

describe("a ripple on the ands", () => {
    const onTheAnds = [0, 0.5, 1, 1.5].map((k) => [k, k + 8] as const);

    it("has everyone step off on the same foot, as they leave", () => {
        const { plans } = ripple(onTheAnds);
        expect(plans.map((p) => stepOff(p).foot)).toEqual(
            Array(4).fill("left"),
        );
        plans.forEach((p, i) => expect(stepOff(p).count).toBeCloseTo(i / 2));
    });

    it("takes the same eight steps, each a count long", () => {
        const { plans } = ripple(onTheAnds);
        for (const [i, plan] of plans.entries()) {
            const [from, to] = onTheAnds[i]!;
            const halt = plan.events.find((e) => e.clip.startsWith("halt"))!;
            expect(halt.count).toBeCloseTo(to);
            const walking = plan.events.filter(
                (e) => e.count >= from && e.count < to,
            );
            expect(new Set(walking.map((e) => e.rate))).toEqual(new Set([1]));
        }
    });

    it("leaves another ripple in the show on its own counts", () => {
        const { plans } = ripple(
            [
                [0.5, 8.5],
                [1, 9],
            ],
            [0],
            (i) => i,
        );
        expect(plans.map((p) => stepOff(p).foot)).toEqual(["left", "right"]);
    });

    it("keeps the body with the dot all the way", () => {
        const { plans, positions } = ripple([
            [0.5, 8.5],
            [1.25, 8],
            [2.75, 6.1],
        ]);
        const out = { x: 0, z: 0 };
        const dot = { x: 0, z: 0 };
        plans.forEach((plan, i) => {
            for (let c = 0; c < 14; c += 0.05) {
                positions.positionInto(i + 1, c * COUNT_MS, fp, dot);
                bodyAt(
                    manifest,
                    plan,
                    eventIndexAt(plan, c),
                    c,
                    dot.x,
                    dot.z,
                    out,
                );
                // half a step behind at most, and the step-off's own lean
                expect(
                    Math.hypot(out.x - dot.x, out.z - dot.z),
                    `marcher ${i + 1} at ${c.toFixed(2)}`,
                ).toBeLessThan(0.6);
            }
        });
    });

    it("keeps its plans while nothing changes", () => {
        const { plan } = ripple(onTheAnds);
        const first = plan();
        expect(plan(first).replanned).toBe(0);
    });
});

describe("where the sets start", () => {
    it("is each set's first count, and the one after the last", () => {
        const first = { beats: [{ id: 99 }] }; // the first set: no counts
        const page = (from: number, n: number) => ({
            beats: beats.slice(from, from + n),
        });
        expect(setStartCounts(beats, [first, page(0, 8), page(8, 7)])).toEqual([
            0, 8, 15,
        ]);
    });
});
