// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    cameraShotValuesSchema,
    type StoredCameraShot,
} from "@/view3d/core/cameraTrack";
import { planAdd, planSplit } from "../addShot";
import { laneBlocks } from "../lane/laneMath";
import { presetCards } from "../presetCards";

const stored = (
    id: number,
    values: Record<string, unknown> = {},
    marcherIds: number[] = [],
): StoredCameraShot => ({
    id,
    beatId: id,
    marcherIds,
    ...cameraShotValuesSchema.parse({
        rig: "builtin:pressBox",
        subject: { kind: "band" },
        tightness: "medium",
        move: "hold",
        transition: "cut",
        ...values,
    }),
});

const cards = presetCards([], (key) => key);
const shots = new Map([
    [1, stored(1)],
    [
        2,
        stored(
            2,
            {
                rig: "builtin:yard25",
                rigSettings: { side: 1 },
                subject: { kind: "set" },
                move: "pushIn",
                transition: "smooth",
                transitionLength: 4,
                notes: "Brass hit",
            },
            [7, 8],
        ),
    ],
]);
// Shot 1 from count 8, shot 2 from count 24
const blocks = laneBlocks(
    [
        { id: 1, beat: 8 },
        { id: 2, beat: 24 },
    ],
    Infinity,
);

describe("planAdd", () => {
    it("adds a still angle that cuts in: the first one the track doesn't have", () => {
        const plan = planAdd(blocks, shots, 16, cards);
        expect(plan).toMatchObject({
            kind: "add",
            beat: 16,
            // The press box and the 25 on side 1 are on the track: the 25 on side 2 is next
            values: {
                rig: "builtin:yard25",
                rigSettings: { side: 2 },
                move: "hold",
                transition: "cut",
                subject: { kind: "band" },
            },
            marcherIds: [],
        });
    });

    it("never repeats the angle playing under it once every angle is on the track", () => {
        const every = new Map(
            cards
                .filter((card) => card.kind === "angle")
                .map((card, i) => [
                    i + 1,
                    stored(i + 1, {
                        rig: card.preset.rig,
                        rigSettings: card.preset.rigSettings,
                    }),
                ]),
        );
        const all = laneBlocks(
            [...every.keys()].map((id) => ({ id, beat: id * 8 })),
            Infinity,
        );
        // Under the first clip (the press box): the next angle, not the press box again
        expect(planAdd(all, every, 12, cards)).toMatchObject({
            values: { rig: "builtin:yard25", rigSettings: { side: 1 } },
        });
    });

    it("keeps who the clip under it was about", () => {
        const plan = planAdd(blocks, shots, 30, cards);
        expect(plan).toMatchObject({
            values: { subject: { kind: "set" } },
            marcherIds: [7, 8],
        });
    });

    it("adds the first angle to an empty track", () => {
        expect(planAdd([], new Map(), 0, cards)).toMatchObject({
            kind: "add",
            beat: 0,
            values: { rig: "builtin:pressBox", transition: "cut" },
        });
    });

    it("adds before the first shot too", () => {
        expect(planAdd(blocks, shots, 2, cards)).toMatchObject({
            kind: "add",
            beat: 2,
        });
    });

    it("makes no second shot on a count that starts one", () => {
        expect(planAdd(blocks, shots, 24, cards)).toEqual({
            kind: "exists",
            shotId: 2,
        });
    });
});

describe("planSplit", () => {
    it("cuts the clip in two: the same angle and subject again, arriving with a cut", () => {
        const plan = planSplit(blocks, shots, 30);
        expect(plan).toEqual({
            kind: "add",
            beat: 30,
            values: {
                ...cameraShotValuesSchema.parse({
                    rig: "builtin:yard25",
                    rigSettings: { side: 1 },
                    subject: { kind: "set" },
                    tightness: "medium",
                    move: "pushIn",
                    transition: "cut",
                }),
                moveSettings: {},
                notes: null,
            },
            marcherIds: [7, 8],
        });
    });

    it("has nothing to split before the first shot starts", () => {
        expect(planSplit(blocks, shots, 3)).toEqual({ kind: "nothing" });
        expect(planSplit([], new Map(), 3)).toEqual({ kind: "nothing" });
    });

    it("selects the shot that starts on the playhead instead of splitting", () => {
        expect(planSplit(blocks, shots, 8)).toEqual({
            kind: "exists",
            shotId: 1,
        });
    });
});
