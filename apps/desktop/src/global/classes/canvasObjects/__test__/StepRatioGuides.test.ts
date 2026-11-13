import { beforeEach, describe, expect, it } from "vitest";
import { fabric } from "fabric";
import OpenMarchCanvas from "../OpenMarchCanvas";
import FieldPropertiesTemplates from "../../FieldProperties.templates";
import { defaultSettings } from "@/stores/UiSettingsStore";
import StepRatioGuides, { LABEL_FONT_PX } from "../StepRatioGuides";

const field = FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const pps = field.pixelsPerStep;
// 8 steps back from the front-center point: on the grid
const anchor = {
    x: field.centerFrontPoint.xPixels,
    y: field.centerFrontPoint.yPixels - 8 * pps,
};

const texts = (g: StepRatioGuides) =>
    g.objects
        .filter((o): o is fabric.Text => o instanceof fabric.Text)
        .map((o) => o.text);
const stops = (g: StepRatioGuides) =>
    g.objects.filter((o) => o instanceof fabric.Circle);

describe("StepRatioGuides", () => {
    let canvas: OpenMarchCanvas;

    beforeEach(() => {
        canvas = new OpenMarchCanvas({
            canvasRef: null,
            fieldProperties: field,
            uiSettings: defaultSettings,
        });
    });

    it("labels a clean line and shows its stops", () => {
        const g = new StepRatioGuides(canvas);
        g.update({
            segments: [
                {
                    from: anchor,
                    to: {
                        x: anchor.x - 2 * pps * 3,
                        y: anchor.y - 3 * pps * 3,
                    },
                    intervals: 3,
                },
            ],
        });
        expect(texts(g)).toEqual(["2 to S1 · 3 back"]);
        expect(stops(g).length).toBeGreaterThan(0);
        expect(g.objects.every((o) => o.evented === false)).toBe(true);
    });

    it("keeps only the stops that pass verify", () => {
        const g = new StepRatioGuides(canvas);
        g.update({
            segments: [{ from: anchor, to: anchor, intervals: 3 }],
            verify: () => false,
        });
        expect(stops(g)).toHaveLength(0);
    });

    it("replaces what it drew on each update", () => {
        const g = new StepRatioGuides(canvas);
        const segment = { from: anchor, to: anchor, intervals: 3 };
        g.update({ segments: [segment] });
        const count = canvas.getObjects().length;
        g.update({ segments: [segment] });
        expect(canvas.getObjects().length).toBe(count);
    });

    it("removes everything it added when cleared", () => {
        const before = canvas.getObjects().length;
        const g = new StepRatioGuides(canvas);
        g.update({ segments: [{ from: anchor, to: anchor, intervals: 3 }] });
        g.clear();
        expect(canvas.getObjects().length).toBe(before);
        expect(g.objects).toHaveLength(0);
    });

    it("draws nothing for a line with fewer than 2 marchers", () => {
        const g = new StepRatioGuides(canvas);
        g.update({ segments: [{ from: anchor, to: anchor, intervals: 0 }] });
        expect(g.objects).toHaveLength(0);
    });

    it("keeps the label the same size on screen when zoomed", () => {
        const g = new StepRatioGuides(canvas);
        canvas.setZoom(2);
        g.update({
            segments: [
                {
                    from: anchor,
                    to: { x: anchor.x, y: anchor.y - 3 * pps },
                    intervals: 3,
                },
            ],
        });
        const label = g.objects.find(
            (o) => o instanceof fabric.Text,
        ) as fabric.Text;
        expect(label.fontSize! * 2).toBeCloseTo(LABEL_FONT_PX);
    });
});

describe("StepRatioGuides look", () => {
    let canvas: OpenMarchCanvas;
    const onStop = {
        from: anchor,
        to: { x: anchor.x - 2 * pps * 3, y: anchor.y - 3 * pps * 3 },
        intervals: 3,
    };

    beforeEach(() => {
        canvas = new OpenMarchCanvas({
            canvasRef: null,
            fieldProperties: field,
            uiSettings: defaultSettings,
        });
    });

    it("draws no rays, only dots", () => {
        const g = new StepRatioGuides(canvas);
        g.update({ segments: [onStop] });
        expect(g.objects.some((o) => o instanceof fabric.Line)).toBe(false);
    });

    it("rings only the stop the dragged end is on", () => {
        const g = new StepRatioGuides(canvas);
        g.update({ segments: [onStop] });
        const rings = g.objects.filter(
            (o) => o instanceof fabric.Circle && o.fill === "transparent",
        );
        expect(rings).toHaveLength(1);
        expect(rings[0].left).toBeCloseTo(onStop.to.x);
        expect(rings[0].top).toBeCloseTo(onStop.to.y);
    });

    it("rings nothing when the dragged end is between stops", () => {
        const g = new StepRatioGuides(canvas);
        g.update({
            segments: [
                { ...onStop, to: { x: onStop.to.x - pps, y: onStop.to.y } },
            ],
        });
        expect(
            g.objects.some(
                (o) => o instanceof fabric.Circle && o.fill === "transparent",
            ),
        ).toBe(false);
    });
});

describe("StepRatioGuides at a corner", () => {
    let canvas: OpenMarchCanvas;
    // Two segments meeting at `corner`, with fixed ends 3 steps apart so
    // their stop grids land on the same spots
    const corner = { x: anchor.x - 6 * pps, y: anchor.y - 9 * pps };
    const segments = [
        { from: anchor, to: corner, intervals: 3 },
        {
            from: { x: anchor.x + 3 * pps, y: anchor.y },
            to: corner,
            intervals: 3,
        },
    ];

    beforeEach(() => {
        canvas = new OpenMarchCanvas({
            canvasRef: null,
            fieldProperties: field,
            uiSettings: defaultSettings,
        });
    });

    it("keeps the two labels from covering each other", () => {
        const g = new StepRatioGuides(canvas);
        g.update({ segments });
        const pills = g.objects
            .filter((o): o is fabric.Rect => o instanceof fabric.Rect)
            .map((o) => {
                const top = o.top! - o.height! / 2;
                return {
                    left: o.left!,
                    right: o.left! + o.width!,
                    top,
                    bottom: top + o.height!,
                };
            });
        expect(pills).toHaveLength(2);
        const [p, q] = pills;
        const overlap =
            p.left < q.right &&
            q.left < p.right &&
            p.top < q.bottom &&
            q.top < p.bottom;
        expect(overlap).toBe(false);
    });

    it("draws a stop both segments share only once", () => {
        const g = new StepRatioGuides(canvas);
        g.update({ segments });
        const spots = g.objects
            .filter((o) => o instanceof fabric.Circle)
            .map((o) => `${Math.round(o.left!)},${Math.round(o.top!)}`);
        expect(new Set(spots).size).toBe(spots.length);
    });

    it("resizes to match a zoom that changes mid-drag", () => {
        const g = new StepRatioGuides(canvas);
        g.update({
            segments: [
                {
                    from: anchor,
                    to: { x: anchor.x, y: anchor.y - 3 * pps },
                    intervals: 3,
                },
            ],
        });
        canvas.setZoom(2);
        const label = g.objects.find(
            (o) => o instanceof fabric.Text,
        ) as fabric.Text;
        expect(label.fontSize! * 2).toBeCloseTo(LABEL_FONT_PX);
        expect(texts(g)).toEqual(["1 back"]);
    });

    it("stops following the zoom once cleared", () => {
        const g = new StepRatioGuides(canvas);
        g.update({
            segments: [
                {
                    from: anchor,
                    to: { x: anchor.x, y: anchor.y - 3 * pps },
                    intervals: 3,
                },
            ],
        });
        g.clear();
        canvas.setZoom(2);
        expect(g.objects).toHaveLength(0);
    });
});
