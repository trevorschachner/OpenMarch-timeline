import { fabric } from "fabric";
import {
    formatStepSpacing,
    PixelPoint,
    rgbaToString,
    StepStop,
    stepRatioStops,
    stepSpacing,
} from "@openmarch/core";
import type OpenMarchCanvas from "./OpenMarchCanvas";

/** On-screen sizes, kept constant at any zoom */
export const LABEL_FONT_PX = 12;
const LABEL_PAD_X_PX = 6;
const LABEL_PAD_Y_PX = 3;
const LABEL_OFFSET_PX = 14;
const STOP_RADIUS_PX = 4;
const STOP_RADIUS_LIT_PX = 6;
const RAY_STROKE_PX = 1;
const MUTED_FILL = "rgba(90, 90, 90, 0.85)";

/** A straight segment being dragged: `from` stays put, `to` is the dragged end */
export type GuideSegment = {
    from: PixelPoint;
    to: PixelPoint;
    /** Gaps between marchers on the segment (marchers − 1) */
    intervals: number;
};

const sameSpot = (a: PixelPoint, b: PixelPoint) =>
    Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;

/**
 * Draws, while a straight line end is dragged, the spacing between marchers and the
 * endpoint "stops" where every marcher lands on a whole-step grid dot.
 * Nothing it draws can be selected or clicked.
 */
export default class StepRatioGuides {
    private readonly canvas: OpenMarchCanvas;
    private _objects: fabric.Object[] = [];

    constructor(canvas: OpenMarchCanvas) {
        this.canvas = canvas;
    }

    /** The objects currently drawn */
    get objects(): readonly fabric.Object[] {
        return this._objects;
    }

    /**
     * Replaces whatever is drawn with guides for these segments.
     *
     * @param verify drops any stop that fails a whole-shape check (e.g. marchers moving between segments)
     */
    update({
        segments,
        verify,
    }: {
        segments: GuideSegment[];
        verify?: (stop: PixelPoint) => boolean;
    }) {
        this.clear();
        const field = this.canvas.fieldProperties;
        const zoom = this.canvas.getZoom() || 1;
        const color = rgbaToString(field.theme.shape);

        for (const segment of segments) {
            const spacing = stepSpacing({
                ...segment,
                pixelsPerStep: field.pixelsPerStep,
            });
            if (!spacing) continue;

            const stops = stepRatioStops({
                anchor: segment.from,
                intervals: segment.intervals,
                pixelsPerStep: field.pixelsPerStep,
                origin: field.centerFrontPoint,
                bounds: { width: field.width, height: field.height },
            }).filter((stop) => !verify || verify(stop));
            this.drawStops(segment, stops, color, zoom);

            const text = formatStepSpacing(spacing, field.sideDescriptions);
            if (text) this.drawLabel(segment, text, spacing.clean, color, zoom);
        }
        this.canvas.requestRenderAll();
    }

    /** Removes everything this overlay drew */
    clear() {
        if (this._objects.length === 0) return;
        this.canvas.remove(...this._objects);
        this._objects = [];
        this.canvas.requestRenderAll();
    }

    private add(object: fabric.Object) {
        object.set({ selectable: false, evented: false });
        this._objects.push(object);
        this.canvas.add(object);
    }

    private drawStops(
        segment: GuideSegment,
        stops: StepStop[],
        color: string,
        zoom: number,
    ) {
        const litRay = stops.find((stop) => sameSpot(stop, segment.to))?.ray;
        const farthest = new Map<string, StepStop>();
        const distance = (p: PixelPoint) =>
            Math.hypot(p.x - segment.from.x, p.y - segment.from.y);
        for (const stop of stops) {
            const current = farthest.get(stop.ray);
            if (!current || distance(stop) > distance(current))
                farthest.set(stop.ray, stop);
        }

        for (const [ray, end] of farthest) {
            const lit = ray === litRay;
            this.add(
                new fabric.Line(
                    [segment.from.x, segment.from.y, end.x, end.y],
                    {
                        stroke: color,
                        strokeWidth: RAY_STROKE_PX / zoom,
                        strokeDashArray: lit ? undefined : [2 / zoom, 3 / zoom],
                        opacity: lit ? 0.6 : 0.25,
                    },
                ),
            );
        }
        for (const stop of stops) {
            const lit = stop.ray === litRay;
            const radius = (lit ? STOP_RADIUS_LIT_PX : STOP_RADIUS_PX) / zoom;
            this.add(
                new fabric.Circle({
                    left: stop.x,
                    top: stop.y,
                    originX: "center",
                    originY: "center",
                    radius,
                    fill: "transparent",
                    stroke: color,
                    strokeWidth: 1.5 / zoom,
                    opacity: lit ? 1 : 0.7,
                }),
            );
        }
    }

    private drawLabel(
        segment: GuideSegment,
        text: string,
        clean: boolean,
        color: string,
        zoom: number,
    ) {
        const label = new fabric.Text(text, {
            fontSize: LABEL_FONT_PX / zoom,
            fontFamily: "sans-serif",
            fontWeight: "600",
            fill: "#fff",
            originX: "left",
            originY: "center",
        });
        const width = (label.width ?? 0) + (2 * LABEL_PAD_X_PX) / zoom;
        const height = (label.height ?? 0) + (2 * LABEL_PAD_Y_PX) / zoom;
        // Beside the dragged end, so the hand doesn't cover it
        const left = segment.to.x + LABEL_OFFSET_PX / zoom;
        const top = segment.to.y - LABEL_OFFSET_PX / zoom;

        this.add(
            new fabric.Rect({
                left,
                top,
                originX: "left",
                originY: "center",
                width,
                height,
                rx: height / 2,
                ry: height / 2,
                fill: clean ? color : MUTED_FILL,
            }),
        );
        label.set({ left: left + LABEL_PAD_X_PX / zoom, top });
        this.add(label);
    }
}
