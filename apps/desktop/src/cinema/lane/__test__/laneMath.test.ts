import { describe, expect, it } from "vitest";
import {
    blockAt,
    cutLimits,
    dragCut,
    insertTarget,
    laneBlocks,
    snapBeat,
    wedgeBeats,
    withCutAt,
} from "../laneMath";

const shots = [
    { id: 1, beat: 0 },
    { id: 2, beat: 16 },
    { id: 3, beat: 32 },
];

describe("laneBlocks", () => {
    it("runs each shot to the next one, and the last to the end", () => {
        expect(laneBlocks(shots, 48)).toEqual([
            { shotId: 1, start: 0, end: 16, hiddenShotIds: [] },
            { shotId: 2, start: 16, end: 32, hiddenShotIds: [] },
            { shotId: 3, start: 32, end: 48, hiddenShotIds: [] },
        ]);
    });

    it("orders by count whatever order the shots come in", () => {
        const blocks = laneBlocks([shots[2]!, shots[0]!, shots[1]!], 48);
        expect(blocks.map((b) => b.shotId)).toEqual([1, 2, 3]);
    });

    it("draws the newest of two shots on one count and flags the older", () => {
        const blocks = laneBlocks(
            [...shots, { id: 9, beat: 16 }, { id: 4, beat: 16 }],
            48,
        );
        expect(blocks).toHaveLength(3);
        expect(blocks[1]).toEqual({
            shotId: 9,
            start: 16,
            end: 32,
            hiddenShotIds: [2, 4],
        });
    });

    it("leaves out a shot whose beat is gone or past the end", () => {
        const blocks = laneBlocks(
            [...shots, { id: 5, beat: undefined }, { id: 6, beat: 48 }],
            48,
        );
        expect(blocks.map((b) => b.shotId)).toEqual([1, 2, 3]);
    });

    it("has no blocks for no shots", () => {
        expect(laneBlocks([], 48)).toEqual([]);
    });
});

describe("snapBeat", () => {
    it("snaps to the nearest count", () => {
        expect(snapBeat(0, 10, 48)).toBe(0);
        expect(snapBeat(44, 10, 48)).toBe(4);
        expect(snapBeat(45, 10, 48)).toBe(5);
        expect(snapBeat(46, 10, 48)).toBe(5);
    });

    it("stays on the lane", () => {
        expect(snapBeat(-30, 10, 48)).toBe(0);
        expect(snapBeat(9999, 10, 48)).toBe(47);
    });

    it("is 0 with no room or no zoom", () => {
        expect(snapBeat(50, 0, 48)).toBe(0);
        expect(snapBeat(50, 10, 0)).toBe(0);
    });
});

describe("dragging a cut", () => {
    const blocks = laneBlocks(shots, 48);

    it("keeps a count on either side of its neighbors", () => {
        expect(cutLimits(blocks, 1)).toEqual({ min: 1, max: 31 });
        expect(dragCut(blocks, 1, 20)).toBe(20);
        expect(dragCut(blocks, 1, -5)).toBe(1);
        expect(dragCut(blocks, 1, 40)).toBe(31);
    });

    it("lets the first shot go back to the first count, and the last up to the last", () => {
        expect(cutLimits(blocks, 0)).toEqual({ min: 0, max: 15 });
        expect(cutLimits(blocks, 2)).toEqual({ min: 17, max: 47 });
    });

    it("snaps a fractional beat to a count", () => {
        expect(dragCut(blocks, 1, 19.6)).toBe(20);
    });

    it("previews the cut on both blocks", () => {
        const moved = withCutAt(blocks, 1, 20);
        expect(moved[0]).toMatchObject({ start: 0, end: 20 });
        expect(moved[1]).toMatchObject({ start: 20, end: 32 });
        expect(moved[2]).toEqual(blocks[2]);
        // the first block's own start moves without a block before it
        expect(withCutAt(blocks, 0, 4)[0]).toMatchObject({ start: 4, end: 16 });
    });

    it("can't move a one-count block", () => {
        const tight = laneBlocks(
            [
                { id: 1, beat: 0 },
                { id: 2, beat: 1 },
                { id: 3, beat: 2 },
            ],
            8,
        );
        expect(cutLimits(tight, 1)).toEqual({ min: 1, max: 1 });
        expect(dragCut(tight, 1, 5)).toBe(1);
    });
});

describe("insertTarget", () => {
    const blocks = laneBlocks(shots, 48);

    it("adds a shot on a free count", () => {
        expect(insertTarget(blocks, 24)).toEqual({ at: 24 });
    });

    it("replaces the shot that starts on a taken count", () => {
        expect(insertTarget(blocks, 16)).toEqual({ replace: 2 });
    });

    it("adds to an empty lane", () => {
        expect(insertTarget([], 0)).toEqual({ at: 0 });
    });
});

describe("blockAt", () => {
    const blocks = laneBlocks(
        [
            { id: 2, beat: 16 },
            { id: 3, beat: 32 },
        ],
        48,
    );

    it("is the last shot that has started", () => {
        expect(blockAt(blocks, 16)?.shotId).toBe(2);
        expect(blockAt(blocks, 31)?.shotId).toBe(2);
        expect(blockAt(blocks, 40)?.shotId).toBe(3);
    });

    it("is the first shot before any has started, as the Director plays it", () => {
        expect(blockAt(blocks, 3)?.shotId).toBe(2);
    });

    it("is nothing on an empty lane", () => {
        expect(blockAt([], 3)).toBeUndefined();
    });
});

describe("wedgeBeats", () => {
    const block = { start: 16, end: 24 };

    it("is nothing for a cut", () => {
        expect(wedgeBeats("cut", 4, block)).toBe(0);
    });

    it("is the transition's length", () => {
        expect(wedgeBeats("smooth", 4, block)).toBe(4);
    });

    it("is never longer than the block", () => {
        expect(wedgeBeats("craneThrough", 20, block)).toBe(8);
    });
});
