import { describe, expect, it } from "vitest";
import { handleAt } from "../meetingHandle";
import type { MeetingSpot } from "../bothEnds";

const spot = (over: Partial<MeetingSpot> = {}): MeetingSpot => ({
    wait: 0,
    at: { x: 50, y: 50 },
    along: { x: 1, y: 0 },
    who: [{ x: 50, y: 50 }],
    ...over,
});
const BOX = { left: 0, top: 0, right: 100, bottom: 80 };
const FAR = { x: 50, y: 50 };

describe("the handle where both ends meet", () => {
    it("stands under the box, whichever way the line runs", () => {
        for (const x of [1, -1])
            expect(
                handleAt(spot({ along: { x, y: 0 } }), BOX, FAR, 10),
            ).toEqual({ at: { x: 50, y: 90 }, from: { x: 50, y: 0 } });
    });

    it("stands beside a box pulled from the front, off its knob", () => {
        const { at } = handleAt(spot({ along: { x: 0, y: 1 } }), BOX, FAR, 10);
        expect(at).toEqual({ x: 110, y: 50 });
    });

    it("stands outside a curve, and under a straight line", () => {
        const top = handleAt(spot(), null, { x: 50, y: 200 }, 10);
        expect(top.at).toEqual({ x: 50, y: 40 });
        const line = handleAt(spot(), null, FAR, 10);
        expect(line.at).toEqual({ x: 50, y: 60 });
    });
});
