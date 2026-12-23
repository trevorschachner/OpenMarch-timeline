// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    alongSwipe,
    straightened,
    swipedOver,
    swipeSteps,
    type XY,
} from "../rippleSwipe";

/** Eight performers in a line, two 10-unit steps apart, ids 1–8 left to right */
const LINE = new Map<number, XY>(
    Array.from({ length: 8 }, (_, i) => [i + 1, { x: i * 20, y: 100 }]),
);
const idsOf = (swipe: readonly XY[], at: ReadonlyMap<number, XY>) =>
    swipeSteps(swipe, at, 5).map((s) => s.ids);

describe("the Ripple swipe (UI-29)", () => {
    it("sends a line off in the direction of the swipe", () => {
        expect(
            idsOf(
                [
                    { x: -10, y: 130 },
                    { x: 160, y: 130 },
                ],
                LINE,
            ),
        ).toEqual([[1], [2], [3], [4], [5], [6], [7], [8]]);
        expect(
            idsOf(
                [
                    { x: 160, y: 90 },
                    { x: -10, y: 95 },
                ],
                LINE,
            ),
        ).toEqual([[8], [7], [6], [5], [4], [3], [2], [1]]);
    });

    it("a short flick in the middle orders the whole line", () => {
        expect(
            idsOf(
                [
                    { x: 90, y: 130 },
                    { x: 60, y: 130 },
                ],
                LINE,
            ),
        ).toEqual([[8], [7], [6], [5], [4], [3], [2], [1]]);
    });

    it("sends the ranks of a block off together", () => {
        const block = new Map<number, XY>();
        for (let file = 0; file < 3; file++)
            for (let rank = 0; rank < 2; rank++)
                block.set(file * 2 + rank + 1, { x: file * 20, y: rank * 20 });
        expect(
            idsOf(
                [
                    { x: 0, y: 10 },
                    { x: 40, y: 10 },
                ],
                block,
            ),
        ).toEqual([
            [1, 2],
            [3, 4],
            [5, 6],
        ]);
        // On the diagonal, the corner goes first
        expect(
            idsOf(
                [
                    { x: 0, y: 0 },
                    { x: 40, y: 40 },
                ],
                block,
            ),
        ).toEqual([[1], [2, 3], [4, 5], [6]]);
    });

    it("follows an arc drawn along the performers", () => {
        const arc = (angle: number, r = 100) => ({
            x: r * Math.cos(angle),
            y: r * Math.sin(angle),
        });
        const at = new Map<number, XY>(
            Array.from({ length: 7 }, (_, i) => [
                i + 1,
                arc((i * Math.PI) / 4),
            ]),
        );
        const swipe = Array.from({ length: 28 }, (_, i) =>
            arc((i * Math.PI) / 18, 104),
        );
        expect(idsOf(straightened(swipe, 5), at)).toEqual([
            [1],
            [2],
            [3],
            [4],
            [5],
            [6],
            [7],
        ]);
    });

    it("takes the wobble out of a straight swipe, and keeps a real turn", () => {
        const wobbly = Array.from({ length: 20 }, (_, i) => ({
            x: i * 10,
            y: i % 2 === 0 ? 0 : 3,
        }));
        expect(straightened(wobbly, 5)).toHaveLength(2);
        const turned = [
            { x: 0, y: 0 },
            { x: 50, y: 1 },
            { x: 100, y: 0 },
            { x: 100, y: 80 },
        ];
        expect(straightened(turned, 5)).toEqual([
            turned[0],
            turned[2],
            turned[3],
        ]);
    });

    it("counts on past its ends", () => {
        const swipe = [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
        ];
        expect(alongSwipe(swipe, { x: -7, y: 5 })).toBe(-7);
        expect(alongSwipe(swipe, { x: 4, y: 5 })).toBe(4);
        expect(alongSwipe(swipe, { x: 25, y: 5 })).toBe(25);
    });

    it("takes only the performers it passes when nobody is selected", () => {
        expect([
            ...swipedOver(
                [
                    { x: 30, y: 104 },
                    { x: 90, y: 104 },
                ],
                LINE,
                6,
            ).keys(),
        ]).toEqual([3, 4, 5]);
    });
});
