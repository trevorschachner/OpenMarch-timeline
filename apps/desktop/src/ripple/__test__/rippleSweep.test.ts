import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FieldPointer } from "@/field/editor/fieldEditor";
import { OrderSweepMode } from "@/pathways/orderSweepMode";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import {
    closeRipple,
    openRipple,
    rippleSweepBegun,
    setRippleTarget,
    setRippleWay,
    useRippleStore,
    type RippleTarget,
    type RippleThread,
} from "../rippleStore";
import {
    dropRippleSweep,
    keepRippleSweep,
    rippleSweepPorts,
    syncRippleSweep,
    threadOf,
    unpickLastInRippleSweep,
} from "../rippleSweep";

const { rippleByThread, pickNobody } = vi.hoisted(() => ({
    rippleByThread: vi.fn(),
    pickNobody: vi.fn(),
}));
vi.mock("../rippleCommands", async (original) => ({
    ...(await original<object>()),
    rippleByThread,
    pickNobody,
    stopRipplePlayback: vi.fn(),
}));

/** Four performers in a line, 40 apart from (40, 0) */
const target = (over: Partial<RippleTarget> = {}): RippleTarget => ({
    box: { start: 9, end: 17 } as RippleTarget["box"],
    at: new Map([1, 2, 3, 4].map((id) => [id, { x: id * 40, y: 0 }])),
    to: new Map(),
    ids: [1, 2, 3, 4],
    noneCan: false,
    ripple: null,
    join: null,
    windows: new Map(),
    suggested: null,
    ...over,
});

const at = (
    x: number,
    y = 0,
    kind: FieldPointer["kind"] = "mouse",
): FieldPointer =>
    ({ field: { x, y }, screen: { x, y }, kind }) as FieldPointer;
const CLICK = { double: false, ownFirst: false };
const sweep = () => useRippleStore.getState().sweep;

describe("the order drawn for a ripple, with Set order's gesture", () => {
    const select = vi.fn();
    let now = 0;
    let mode: OrderSweepMode;

    const read = (over: Partial<RippleTarget> = {}) => {
        setRippleTarget(target(over));
        syncRippleSweep();
    };

    beforeEach(() => {
        vi.stubGlobal("requestAnimationFrame", undefined);
        vi.spyOn(performance, "now").mockImplementation(() => now);
        rippleByThread.mockReset();
        pickNobody.mockReset();
        now = 0;
        useTimelineSelectionStore.setState({
            selection: { kind: "range", start: 9, end: 17 },
        });
        openRipple();
        setRippleWay("order");
        read();
        mode = new OrderSweepMode(
            rippleSweepPorts({ countMs: () => 500, select }),
        );
    });
    afterEach(() => {
        closeRipple();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    const drawn = () => rippleByThread.mock.lastCall![0] as RippleThread;
    const through = (...points: (readonly [number, number])[]) => {
        mode.press(at(...points[0]!));
        for (const p of points.slice(1)) {
            now += 250;
            mode.move(at(...p));
        }
        mode.release(at(...points.at(-1)!), null);
        return [...drawn().hits];
    };

    it("sends them off in the order it goes through them, and tells when each was passed", () => {
        expect(through([121, 3], [100, 30], [80, 2], [40, 4], [80, 0])).toEqual(
            [
                [3, 0],
                [2, 500],
                [1, 750],
            ],
        );
        expect(drawn()).toMatchObject({ hand: false, countMs: 500 });
        // Ready for the next one
        expect(sweep()).toMatchObject({ picked: [], pointer: null });
    });

    it("goes only through those selected, or from anyone else, those who don't ripple", () => {
        read({ ids: [1, 3, 4] });
        expect(through([40, 0], [160, 0]).map(([id]) => id)).toEqual([1, 3, 4]);
        read({
            ids: [1],
            windows: new Map([[3, { start: 9, end: 13, rippled: true }]]),
        });
        expect(through([80, 0], [160, 0]).map(([id]) => id)).toEqual([2, 4]);
        // The first may be one of several passed in a single move
        expect(through([60, 0], [160, 0]).map(([id]) => id)).toEqual([2, 4]);
    });

    it("draws the order though who stands there is only read during the drag", () => {
        useRippleStore.setState({ target: null, reading: true, sweep: null });
        mode.press(at(40));
        mode.move(at(80));
        read();
        mode.move(at(120));
        mode.release(at(122), null);
        expect([...drawn().hits.keys()]).toEqual([1, 2, 3]);
    });

    it("takes a click or a drag that was over before who stands there was read", async () => {
        const settled = () => vi.waitFor(() => expect(sweep()).not.toBeNull());
        const unread = () =>
            useRippleStore.setState({
                target: null,
                reading: true,
                sweep: null,
            });
        unread();
        mode.press(at(160));
        mode.release(at(160), CLICK);
        setRippleTarget(target());
        await settled();
        expect(sweep()).toMatchObject({ picked: [4], following: true });
        dropRippleSweep();
        unread();
        mode.press(at(40));
        mode.move(at(80));
        mode.release(at(120), null);
        setRippleTarget(target());
        await vi.waitFor(() => expect(rippleByThread).toHaveBeenCalled());
        expect([...drawn().hits.keys()]).toEqual([1, 2, 3]);
    });

    it("keeps what is picked when the same page is read again", () => {
        mode.press(at(40));
        mode.move(at(80));
        read();
        expect(sweep()!.picked).toEqual([1, 2]);
        expect(sweep()!.pointer).toEqual({ x: 80, y: 0 });
    });

    it("does nothing on another page than it was drawn on", () => {
        mode.press(at(40));
        mode.move(at(80));
        useTimelineSelectionStore.setState({
            selection: { kind: "range", start: 17, end: 25 },
        });
        read({ box: { start: 17, end: 25 } as RippleTarget["box"] });
        mode.move(at(120));
        mode.release(at(160), null);
        expect(rippleByThread).not.toHaveBeenCalled();
        expect(sweep()!.picked).toEqual([]);
        // The next one is that page's
        expect(through([40, 0], [80, 0]).map(([id]) => id)).toEqual([1, 2]);
    });

    it("follows the mouse from a click on a performer to the next click", () => {
        mode.press(at(160));
        mode.release(at(160), CLICK);
        expect(sweep()).toMatchObject({ picked: [4], following: true });
        mode.cursorAt(at(80));
        mode.press(at(80, 60));
        mode.release(at(80, 60), CLICK);
        expect([...drawn().hits.keys()]).toEqual([4, 3, 2]);
        expect(pickNobody).not.toHaveBeenCalled();
    });

    it("takes a finger's taps one by one, till it's kept", async () => {
        for (const x of [120, 40]) {
            mode.press(at(x, 0, "touch"));
            mode.release(at(x, 0, "touch"), CLICK);
        }
        expect(sweep()).toMatchObject({ picked: [3, 1], following: false });
        expect(rippleByThread).not.toHaveBeenCalled();
        await keepRippleSweep(500, select);
        expect([...drawn().hits.keys()]).toEqual([3, 1]);
    });

    it("goes back to everyone on a click on empty field", () => {
        mode.press(at(60, 90));
        mode.release(at(60, 90), CLICK);
        expect(pickNobody).toHaveBeenCalledTimes(1);
        expect(rippleByThread).not.toHaveBeenCalled();
    });

    it("takes back the last pick, or all of them", () => {
        expect(unpickLastInRippleSweep()).toBe(false);
        expect(dropRippleSweep()).toBe(false);
        mode.press(at(40));
        mode.release(at(40), CLICK);
        mode.cursorAt(at(80));
        expect(unpickLastInRippleSweep()).toBe(true);
        expect(sweep()!.picked).toEqual([1]);
        expect(dropRippleSweep()).toBe(true);
        expect(sweep()).toMatchObject({ picked: [], following: false });
        expect(rippleSweepBegun()).toBe(false);
    });

    it("picks nobody more once its picks are let go of, till the next press", () => {
        mode.press(at(40));
        mode.move(at(80));
        dropRippleSweep();
        mode.move(at(120));
        mode.release(at(160), null);
        expect(sweep()!.picked).toEqual([]);
        expect(rippleByThread).not.toHaveBeenCalled();
        mode.press(at(160));
        mode.release(at(160), CLICK);
        dropRippleSweep();
        mode.cursorAt(at(80));
        expect(sweep()!.picked).toEqual([]);
        expect(through([40, 0], [80, 0]).map(([id]) => id)).toEqual([1, 2]);
    });

    it("starts from the order suggested, and is only there while orders are drawn", () => {
        read({ suggested: [[2], [1], [4], [3]] });
        expect(sweep()).toMatchObject({
            before: [2, 1, 4, 3],
            beforeGuessed: true,
        });
        setRippleWay("box");
        syncRippleSweep();
        expect(sweep()).toBeNull();
    });

    it("tells no order with nobody picked", () => {
        expect(threadOf(sweep(), { hand: true, countMs: 500 })).toBeNull();
    });
});
