import { describe, expect, it } from "vitest";
import type { DatabaseCue } from "@/db-functions/cues";
import { compileShowCues } from "../showCues";
import { positionLane } from "../equipmentLane";
import {
    cuesAfterRipple,
    planRipple,
    rippleMarks,
    rippleSteps,
    rippleWave,
    type RippleMarcher,
} from "../ripple";

/** Five rifles in a line, R1 at the left, 2 steps apart (a step is 10 units here) */
const LINE: RippleMarcher[] = [1, 2, 3, 4, 5].map((id) => ({
    id,
    x: 100 + id * 20,
    y: 300,
    prefix: "R",
    order: id,
}));

describe("A ripple's order", () => {
    it("goes left to right and right to left, one performer a step", () => {
        expect(rippleSteps({ marchers: LINE, order: "leftToRight" })).toEqual([
            [1],
            [2],
            [3],
            [4],
            [5],
        ]);
        expect(rippleSteps({ marchers: LINE, order: "rightToLeft" })).toEqual([
            [5],
            [4],
            [3],
            [2],
            [1],
        ]);
    });

    it("puts those level with each other on one step: a block goes file by file", () => {
        // two ranks of three: front rank y 320 (toward the audience), back rank y 300
        const block: RippleMarcher[] = [
            { id: 1, x: 0, y: 300, prefix: "R", order: 1 },
            { id: 2, x: 20, y: 300, prefix: "R", order: 2 },
            { id: 3, x: 40, y: 300, prefix: "R", order: 3 },
            { id: 4, x: 0.5, y: 320, prefix: "R", order: 4 },
            { id: 5, x: 20, y: 320, prefix: "R", order: 5 },
            { id: 6, x: 40, y: 320, prefix: "R", order: 6 },
        ];
        expect(
            rippleSteps({ marchers: block, order: "leftToRight", together: 5 }),
        ).toEqual([
            [1, 4],
            [2, 5],
            [3, 6],
        ]);
        expect(
            rippleSteps({ marchers: block, order: "frontToBack", together: 5 }),
        ).toEqual([
            [4, 5, 6],
            [1, 2, 3],
        ]);
        expect(
            rippleSteps({ marchers: block, order: "backToFront", together: 5 }),
        ).toEqual([
            [1, 2, 3],
            [4, 5, 6],
        ]);
    });

    it("goes out from the center both ways at once, and in from the outside", () => {
        expect(
            rippleSteps({ marchers: LINE, order: "centerOut", together: 1 }),
        ).toEqual([[3], [2, 4], [1, 5]]);
        expect(
            rippleSteps({ marchers: LINE, order: "outsideIn", together: 1 }),
        ).toEqual([[1, 5], [2, 4], [3]]);
    });

    it("goes by drill number, either way, wherever they stand", () => {
        const mixed: RippleMarcher[] = [
            { id: 7, x: 0, y: 0, prefix: "R", order: 10 },
            { id: 8, x: 50, y: 0, prefix: "R", order: 2 },
            { id: 9, x: 25, y: 0, prefix: "F", order: 1 },
        ];
        expect(rippleSteps({ marchers: mixed, order: "drillNumber" })).toEqual([
            [9],
            [8],
            [7],
        ]);
        expect(
            rippleSteps({ marchers: mixed, order: "reverseDrillNumber" }),
        ).toEqual([[7], [8], [9]]);
    });

    it("alternates: every other one together, then the rest", () => {
        expect(rippleSteps({ marchers: LINE, order: "alternating" })).toEqual([
            [1, 3, 5],
            [2, 4],
        ]);
        expect(
            rippleSteps({ marchers: LINE, order: "alternating", groupSize: 2 }),
        ).toEqual([
            [1, 2, 5],
            [3, 4],
        ]);
    });

    it("goes by groups of N, the last group what's left", () => {
        expect(
            rippleSteps({ marchers: LINE, order: "leftToRight", groupSize: 2 }),
        ).toEqual([[1, 2], [3, 4], [5]]);
    });

    it("never leaves anyone out", () => {
        for (const order of [
            "leftToRight",
            "centerOut",
            "alternating",
            "reverseDrillNumber",
        ] as const)
            expect(
                rippleSteps({ marchers: LINE, order, groupSize: 3 })
                    .flat()
                    .sort(),
            ).toEqual([1, 2, 3, 4, 5]);
    });
});

/** Five rifles over 32 counts at 120 bpm; counts 0–31 are beat ids 100–131 */
const MARCHERS = [1, 2, 3, 4, 5].map((id) => ({ id, section: "Color Guard" }));
const BEATS = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: 32 }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];
const BEAT_IDS = Array.from({ length: 32 }, (_, c) => 100 + c);
const countOf = (beatId: number) =>
    beatId >= 100 && beatId < 132 ? beatId - 100 : undefined;
const CARVE = "builtin:flag.carve";
const TOSS = "builtin:flag.toss";

let nextId = 1;
const stored = (
    count: number,
    value: string,
    marcherIds: number[],
    extra: Partial<DatabaseCue> = {},
): DatabaseCue => ({
    id: nextId++,
    type: "position",
    beatId: 100 + count,
    value,
    settings: {},
    length: null,
    transition: null,
    marcherIds,
    label: null,
    notes: null,
    createdAt: "",
    updatedAt: "",
    ...extra,
});
const label = (ids: readonly number[]) => ids.map((id) => `R${id}`).join(", ");

describe("Rippling a cue", () => {
    it("replaces the cue with one per step, a gap apart, each a copy of it", () => {
        const cue = stored(8, TOSS, [1, 2, 3], {
            length: 4,
            settings: { turns: 2 },
            transition: 2,
        });
        const { placements, edit } = planRipple({
            cues: [cue],
            source: [cue],
            steps: [[1], [2], [3]],
            gap: 1,
            countOf,
            beatIds: BEAT_IDS,
            labelFor: label,
        });
        expect(placements.map((p) => [p.count, p.marcherIds])).toEqual([
            [8, [1]],
            [9, [2]],
            [10, [3]],
        ]);
        expect(placements.every((p) => p.trouble.length === 0)).toBe(true);
        expect(edit?.deletedCueIds).toEqual([cue.id]);
        expect(edit?.modifiedCues).toEqual([]);
        expect(
            edit?.newCues.map((n) => [
                n.beatId,
                n.value,
                n.settings,
                n.length,
                n.transition,
                n.marcherIds,
                n.label,
            ]),
        ).toEqual([
            [108, TOSS, { turns: 2 }, 4, 2, [1], "R1"],
            [109, TOSS, { turns: 2 }, 4, 2, [2], "R2"],
            [110, TOSS, { turns: 2 }, 4, 2, [3], "R3"],
        ]);
    });

    it("previews the new cue winning ties and keeps the source notes", () => {
        const cue = stored(0, CARVE, [1, 2], {
            length: 4,
            notes: "Watch the drum major",
        });
        const other = stored(1, TOSS, [2], { length: 2 });
        const cues = [cue, other];
        const { edit } = planRipple({
            cues,
            source: [cue],
            steps: [[1], [2]],
            gap: 1,
            countOf,
            beatIds: BEAT_IDS,
            labelFor: label,
        });
        const after = cuesAfterRipple(cues, edit!);
        const { compiled } = compileShowCues(MARCHERS, BEATS, after);
        expect(
            compiled.segments(2, "position").find((s) => s.kind === "momentary")
                ?.value,
        ).toBe(CARVE);
        expect(after.slice(1).map((c) => c.notes)).toEqual([
            cue.notes,
            cue.notes,
        ]);
        expect(
            compiled.segments(3, "position").some((s) => s.cueId !== null),
        ).toBe(false);
    });

    it("never replaces the source with a partial, duplicated or unrelated set of performers", () => {
        const cue = stored(0, CARVE, [1, 2], { length: 4 });
        for (const steps of [[[1]], [[1], [2, 1]], [[1], [3]], [[], [1, 2]]]) {
            expect(
                planRipple({
                    cues: [cue],
                    source: [cue],
                    steps,
                    gap: 1,
                    countOf,
                    beatIds: BEAT_IDS,
                    labelFor: label,
                }).edit,
            ).toBeNull();
        }
    });

    it("refuses a wave if a later source count has been deleted", () => {
        const source = [stored(30, CARVE, [1]), stored(32, CARVE, [2])];
        expect(
            planRipple({
                cues: source,
                source,
                steps: [[1], [2]],
                gap: 1,
                countOf,
                beatIds: BEAT_IDS,
                labelFor: label,
            }).edit,
        ).toBeNull();
    });

    it("starts every step on a whole count, so a toss is caught on a beat", () => {
        const cue = stored(4, TOSS, [1, 2], { length: 3 });
        const { placements } = planRipple({
            cues: [cue],
            source: [cue],
            steps: [[1], [2]],
            gap: 1.5,
            countOf,
            beatIds: BEAT_IDS,
            labelFor: label,
        });
        expect(placements.map((p) => p.count)).toEqual([4, 6]);
    });

    it("keeps a toss at its natural length at the tempo on each step's count", () => {
        const cue = stored(4, TOSS, [1, 2], { length: 3 });
        const { edit } = planRipple({
            cues: [cue],
            source: [cue],
            steps: [[1], [2]],
            gap: 2,
            countOf,
            beatIds: BEAT_IDS,
            lengthAt: (beatId) => (beatId === 106 ? 5 : 3),
            labelFor: label,
        });
        expect(edit?.newCues.map((n) => n.length)).toEqual([3, 5]);
    });

    it("says which steps run past the show's end, and makes nothing when one would start after it", () => {
        const cue = stored(28, CARVE, [1, 2, 3], { length: 4 });
        const ripple = (gap: number) =>
            planRipple({
                cues: [cue],
                source: [cue],
                steps: [[1], [2], [3]],
                gap,
                countOf,
                beatIds: BEAT_IDS,
                labelFor: label,
            });
        const near = ripple(1);
        expect(near.placements.map((p) => p.trouble)).toEqual([
            [],
            [{ kind: "pastEnd" }],
            [{ kind: "pastEnd" }],
        ]);
        expect(near.edit?.newCues).toHaveLength(3);
        const over = ripple(2);
        expect(over.placements[2]!.trouble).toEqual([{ kind: "afterEnd" }]);
        expect(over.edit).toBeNull();
    });

    it("says where a step runs over another Position cue of its performers", () => {
        const cue = stored(8, CARVE, [1, 2, 3], { length: 4 });
        const later = stored(13, TOSS, [3], { length: 3 });
        const { placements } = planRipple({
            cues: [cue, later],
            source: [cue],
            steps: [[1], [2], [3]],
            gap: 2,
            countOf,
            beatIds: BEAT_IDS,
            labelFor: label,
        });
        // R3 carves from 12 to 16, over the toss on 13
        expect(placements[2]!.trouble).toEqual([
            { kind: "overlap", cueId: later.id, marcherIds: [3] },
        ]);
        expect(placements[1]!.trouble).toEqual([]);
    });

    it("says before it is made what the lane would mark: wrong equipment", () => {
        const cue = stored(8, CARVE, [1, 2], { length: 4 });
        const flag = {
            id: nextId++,
            type: "equipment",
            beatId: 109,
            value: "builtin:equipment.rifle",
            settings: {},
            length: null,
            transition: null,
            marcherIds: [2],
            label: null,
            notes: null,
            createdAt: "",
            updatedAt: "",
        } satisfies DatabaseCue;
        const cues = [cue, flag];
        const { placements, edit } = planRipple({
            cues,
            source: [cue],
            steps: [[1], [2]],
            gap: 2,
            countOf,
            beatIds: BEAT_IDS,
            labelFor: label,
        });
        const after = cuesAfterRipple(cues, edit!);
        const { compiled } = compileShowCues(MARCHERS, BEATS, after);
        const marks = rippleMarks(compiled, placements, CARVE, after[1]!.id);
        expect(marks[0]).toEqual({
            wrongEquipment: [],
            tooShort: [],
            notPlayed: [],
            rushed: [],
        });
        // R2 has a rifle by count 10
        expect(marks[1]!.wrongEquipment).toEqual([2]);
    });
});

describe("Rippling a ripple again", () => {
    const wave = () => {
        const cue = stored(8, CARVE, [1, 2, 3, 4, 5], { length: 4 });
        const { edit } = planRipple({
            cues: [cue],
            source: [cue],
            steps: [[1], [2], [3], [4], [5]],
            gap: 1,
            countOf,
            beatIds: BEAT_IDS,
            labelFor: label,
        });
        return cuesAfterRipple([cue], edit!);
    };

    it("finds every step of a ripple from any of its cues", () => {
        const cues = wave();
        const middle = cues.find((c) => c.marcherIds[0] === 3)!;
        expect(
            rippleWave(cues, middle.id, countOf).map((c) => c.marcherIds[0]),
        ).toEqual([1, 2, 3, 4, 5]);
    });

    it("recognizes the longest gap the popover allows and keeps distinct notes separate", () => {
        const a = stored(0, CARVE, [1]);
        const b = stored(16, CARVE, [2]);
        expect(rippleWave([a, b], b.id, countOf)).toEqual([a, b]);
        const different = stored(1, CARVE, [3], {
            notes: "Keep this direction",
        });
        expect(rippleWave([a, different], a.id, countOf)).toEqual([a]);
    });

    it("leaves out a cue that does something else, or comes after a break in the run", () => {
        const cues = [
            ...wave(),
            stored(13, CARVE, [1], { length: 2 }),
            stored(20, CARVE, [2], { length: 4 }),
        ];
        expect(rippleWave(cues, cues[0]!.id, countOf)).toHaveLength(5);
        const alone = stored(4, TOSS, [1], { length: 3 });
        expect(rippleWave([alone], alone.id, countOf)).toEqual([alone]);
    });

    it("ripples the whole wave again in another order, from its first count", () => {
        const cues = wave();
        const source = rippleWave(cues, cues[2]!.id, countOf);
        const { edit } = planRipple({
            cues,
            source,
            steps: [[5], [4], [3], [2], [1]],
            gap: 2,
            countOf,
            beatIds: BEAT_IDS,
            labelFor: label,
        });
        expect(edit?.deletedCueIds.sort()).toEqual(
            source.map((c) => c.id).sort(),
        );
        expect(edit?.newCues.map((n) => [n.beatId, n.marcherIds])).toEqual([
            [108, [5]],
            [110, [4]],
            [112, [3]],
            [114, [2]],
            [116, [1]],
        ]);
    });
});

describe("A ripple in the Position lane", () => {
    it("draws as a staircase: a row a step, each one its gap later", () => {
        const ids = Array.from({ length: 20 }, (_, i) => i + 1);
        const marchers = ids.map((id) => ({ id, section: "Color Guard" }));
        const cue = stored(4, CARVE, ids, { length: 4 });
        const { edit } = planRipple({
            cues: [cue],
            source: [cue],
            steps: ids.map((id) => [id]),
            gap: 1,
            countOf,
            beatIds: BEAT_IDS,
            labelFor: label,
        });
        const cues = cuesAfterRipple([cue], edit!);
        const { compiled, usual, countOfBeat } = compileShowCues(
            marchers,
            BEATS,
            cues,
        );
        const lane = positionLane({ compiled, cues, usual, countOfBeat });
        expect(lane.rows).toHaveLength(20);
        expect(
            lane.rows.map(
                (r) => r.pieces.find((p) => p.kind === "momentary")?.from,
            ),
        ).toEqual(ids.map((id) => 4 + id - 1));
        // by pairs, half the rows
        const pairs = planRipple({
            cues: [cue],
            source: [cue],
            steps: Array.from({ length: 10 }, (_, i) => [2 * i + 1, 2 * i + 2]),
            gap: 1,
            countOf,
            beatIds: BEAT_IDS,
            labelFor: label,
        });
        const paired = cuesAfterRipple([cue], pairs.edit!);
        const compiledPairs = compileShowCues(marchers, BEATS, paired);
        expect(
            positionLane({
                compiled: compiledPairs.compiled,
                cues: paired,
                usual: compiledPairs.usual,
                countOfBeat: compiledPairs.countOfBeat,
            }).rows,
        ).toHaveLength(10);
    });
});
