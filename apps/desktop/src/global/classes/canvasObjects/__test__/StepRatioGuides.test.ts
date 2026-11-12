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
