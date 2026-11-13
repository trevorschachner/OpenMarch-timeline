import { describe, expect, it } from "vitest";
import {
    formatStepSpacing,
    isOnStepGrid,
    stepRatioStops,
    stepSpacing,
} from "../stepRatio";

const origin = { xPixels: 500, yPixels: 400 };
const bounds = { width: 1000, height: 400 };
const pps = 10;

describe("stepSpacing", () => {
    it("measures spacing per marcher from the fixed end to the dragged end", () => {
        expect(
            stepSpacing({
                from: { x: 500, y: 300 },
                to: { x: 440, y: 210 },
                intervals: 3,
                pixelsPerStep: pps,
            }),
        ).toEqual({ over: -2, back: 3, clean: true });
    });

    it("is not clean when marchers fall between steps", () => {
        expect(
            stepSpacing({
                from: { x: 500, y: 300 },
                to: { x: 580, y: 210 },
                intervals: 3,
                pixelsPerStep: pps,
            })?.clean,
        ).toBe(false);
    });

    it("returns null with fewer than 2 marchers", () => {
        expect(
            stepSpacing({
                from: { x: 0, y: 0 },
                to: { x: 10, y: 0 },
                intervals: 0,
                pixelsPerStep: pps,
            }),
        ).toBeNull();
    });
});

describe("formatStepSpacing", () => {
    const sides = { terseLeft: "S1", terseRight: "S2" };

    it("reads like drill-writer talk", () => {
        expect(
            formatStepSpacing({ over: -2, back: 3, clean: true }, sides),
        ).toBe("2 to S1 · 3 back");
    });

    it("leaves out a zero part", () => {
        expect(
            formatStepSpacing({ over: 0, back: -4, clean: true }, sides),
        ).toBe("4 front");
    });

    it("marks spacing that isn't whole steps", () => {
        expect(
            formatStepSpacing({ over: 8 / 3, back: 3, clean: false }, sides),
        ).toBe("~2.7 to S2 · 3 back");
    });

    it("says nothing when both parts round to zero", () => {
        expect(
            formatStepSpacing({ over: 0.02, back: -0.03, clean: false }, sides),
        ).toBe("");
    });

    it("uses the field's own side names", () => {
        expect(
            formatStepSpacing(
                { over: 1, back: 0, clean: true },
                { terseLeft: "L", terseRight: "R" },
            ),
        ).toBe("1 to R");
    });
});

describe("stepRatioStops", () => {
    const anchor = { x: 500, y: 300 };

    it("only offers stops that put every marcher on a grid dot inside the field", () => {
        const stops = stepRatioStops({
            anchor,
            intervals: 3,
            pixelsPerStep: pps,
            origin,
            bounds,
        });
        expect(stops.length).toBeGreaterThan(0);
        for (const s of stops) {
            for (let i = 0; i <= 3; i++) {
                const p = {
                    x: anchor.x + ((s.x - anchor.x) * i) / 3,
                    y: anchor.y + ((s.y - anchor.y) * i) / 3,
                };
                expect(isOnStepGrid(p, origin, pps)).toBe(true);
            }
            expect(s.x).toBeGreaterThanOrEqual(0);
            expect(s.x).toBeLessThanOrEqual(1000);
            expect(s.y).toBeGreaterThanOrEqual(0);
            expect(s.y).toBeLessThanOrEqual(400);
            expect(Math.abs(s.spacing.over)).toBeLessThanOrEqual(4);
            expect(Math.abs(s.spacing.back)).toBeLessThanOrEqual(4);
        }
    });

    it("puts 1:2 and 2:4 spacing on the same ray", () => {
        const stops = stepRatioStops({
            anchor,
            intervals: 3,
            pixelsPerStep: pps,
            origin,
            bounds,
        });
        expect(
            stops.filter((s) => s.ray === "1:2").map((s) => s.spacing),
        ).toEqual(
            expect.arrayContaining([
                { over: 1, back: 2 },
                { over: 2, back: 4 },
            ]),
        );
    });

    it("drops stops past the front sideline", () => {
        const stops = stepRatioStops({
            anchor: { x: 500, y: 390 },
            intervals: 3,
            pixelsPerStep: pps,
            origin,
            bounds,
        });
        expect(stops.length).toBeGreaterThan(0);
        expect(stops.every((s) => s.y <= 400)).toBe(true);
    });

    it("has no stops when the fixed end is off the grid", () => {
        expect(
            stepRatioStops({
                anchor: { x: 505, y: 300 },
                intervals: 3,
                pixelsPerStep: pps,
                origin,
                bounds,
            }),
        ).toEqual([]);
    });

    it("has no stops with fewer than 2 marchers", () => {
        expect(
            stepRatioStops({
                anchor,
                intervals: 0,
                pixelsPerStep: pps,
                origin,
                bounds,
            }),
        ).toEqual([]);
    });
});

describe("positions stored with rounded pixels", () => {
    // Real field: the front sideline sits at 959.9625 px and positions are
    // stored to 4 decimals, so a whole step can read as 15.99995 steps.
    const field = { xPixels: 900, yPixels: 959.9625 };
    const anchor = { x: 900, y: 959.9625 - 16 * 11.25 + 0.0005 };

    it("still counts as on the grid", () => {
        expect(isOnStepGrid(anchor, field, 11.25)).toBe(true);
    });

    it("still offers stops", () => {
        expect(
            stepRatioStops({
                anchor,
                intervals: 3,
                pixelsPerStep: 11.25,
                origin: field,
                bounds: { width: 1800, height: 959.9625 },
            }).length,
        ).toBeGreaterThan(0);
    });

    it("still reads as clean spacing", () => {
        expect(
            stepSpacing({
                from: anchor,
                to: { x: 900 - 6 * 11.25, y: anchor.y - 9 * 11.25 - 0.0004 },
                intervals: 3,
                pixelsPerStep: 11.25,
            })?.clean,
        ).toBe(true);
    });
});
