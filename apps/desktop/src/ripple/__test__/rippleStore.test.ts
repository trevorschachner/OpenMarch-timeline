import { afterEach, describe, expect, it } from "vitest";
import {
    closeRipple,
    openRipple,
    readSwipe,
    rippleTargetRead,
    setRippleTarget,
    type RippleTarget,
} from "../rippleStore";

const STEP = 10;
const REACH = 12;

/** Four performers in a line, 40 apart */
const target = (over: Partial<RippleTarget> = {}): RippleTarget => ({
    box: { start: 9, end: 17 } as RippleTarget["box"],
    at: new Map([1, 2, 3, 4].map((id) => [id, { x: id * 40, y: 0 }])),
    ids: [],
    noneCan: false,
    ripple: null,
    ...over,
});

const line = (from: number, to: number) => [
    { x: from, y: 2 },
    { x: (from + to) / 2, y: 2 },
    { x: to, y: 2 },
];

afterEach(() => void closeRipple());

describe("readSwipe", () => {
    const order = (t: RippleTarget, from: number, to: number) =>
        readSwipe(t, line(from, to), STEP, REACH)?.steps.map((s) => s.ids);

    it("takes whoever it passes with nobody selected, in its order", () => {
        expect(order(target(), 30, 130)).toEqual([[1], [2], [3]]);
        expect(order(target(), 170, 70)).toEqual([[4], [3], [2]]);
    });

    it("is about those selected, past its end too, and says how many it has passed", () => {
        const read = readSwipe(
            target({ ids: [2, 3, 4] }),
            line(30, 90),
            STEP,
            REACH,
        );
        expect(read?.steps.map((s) => s.ids)).toEqual([[2], [3], [4]]);
        expect(read?.passed).toBe(1);
    });

    it("has nothing to say for a press that hardly moved, or when nobody can go", () => {
        expect(order(target(), 30, 35)).toBeUndefined();
        expect(order(target({ noneCan: true }), 30, 130)).toBeUndefined();
    });
});

describe("rippleTargetRead", () => {
    it("waits for the read a quick swipe got ahead of", async () => {
        openRipple();
        const read = rippleTargetRead();
        const now = target();
        setRippleTarget(now);
        expect(await read).toBe(now);
        expect(await rippleTargetRead()).toBe(now);
    });

    it("gives up when the tool is put away", async () => {
        openRipple();
        const read = rippleTargetRead();
        closeRipple();
        expect(await read).toBeNull();
    });
});
