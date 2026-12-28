import { afterEach, describe, expect, it } from "vitest";
import {
    closeRipple,
    openRipple,
    readingRipple,
    rippleTargetRead,
    setRippleTarget,
    type RippleTarget,
} from "../rippleStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";

/** Four performers in a line, 40 apart */
const target = (over: Partial<RippleTarget> = {}): RippleTarget => ({
    box: { start: 9, end: 17 } as RippleTarget["box"],
    at: new Map([1, 2, 3, 4].map((id) => [id, { x: id * 40, y: 0 }])),
    to: new Map(),
    ids: [],
    noneCan: false,
    ripple: null,
    join: null,
    windows: new Map(),
    ...over,
});

afterEach(() => void closeRipple());

describe("rippleTargetRead", () => {
    it("waits for the read a quick drag got ahead of", async () => {
        openRipple();
        const read = rippleTargetRead();
        const now = target();
        setRippleTarget(now);
        expect(await read).toBe(now);
        expect(await rippleTargetRead()).toBe(now);
    });

    const on = (start: number, end: number) =>
        useTimelineSelectionStore.setState({
            selection: { kind: "range", start, end },
        });

    it("waits again after an edit, and answers with what is read then", async () => {
        openRipple();
        setRippleTarget(target());
        readingRipple(false);
        const read = rippleTargetRead();
        const now = target({ ids: [1] });
        setRippleTarget(now);
        expect(await read).toBe(now);
    });

    it("gives up on a page with nothing to ripple", async () => {
        openRipple();
        const read = rippleTargetRead();
        setRippleTarget(null);
        expect(await read).toBeNull();
    });

    it("gives up when the tool goes to another page first", async () => {
        on(9, 17);
        openRipple();
        const read = rippleTargetRead();
        on(17, 25);
        setRippleTarget(target());
        expect(await read).toBeNull();
    });

    it("gives up when the tool is put away", async () => {
        openRipple();
        const read = rippleTargetRead();
        closeRipple();
        expect(await read).toBeNull();
    });
});
