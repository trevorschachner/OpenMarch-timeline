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
const LABEL_GAP_PX = 4;
const STOP_DOT_RADIUS_PX = 2;
const STOP_RING_RADIUS_PX = 6;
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
    /** What is drawn and at which zoom, to redraw if the zoom changes mid-drag */
    private _drawn: {
        args: Parameters<StepRatioGuides["update"]>[0];
        zoom: number;
    } | null = null;
    private readonly onViewportChanged = () => {
        const drawn = this._drawn;
        if (drawn && drawn.zoom !== (this.canvas.getZoom() || 1))
            this.update(drawn.args);
    };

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
        this._drawn = { args: { segments, verify }, zoom };
        this.canvas.on("viewport:changed", this.onViewportChanged);
        const color = rgbaToString(field.theme.shape);

        // Segments meeting at a corner share stops: draw each spot once
        const stops = new Map<string, StepStop>();
        const labels: { to: PixelPoint; text: string; clean: boolean }[] = [];
        for (const segment of segments) {
            const spacing = stepSpacing({
                ...segment,
                pixelsPerStep: field.pixelsPerStep,
            });
            if (!spacing) continue;

            for (const stop of stepRatioStops({
                anchor: segment.from,
                intervals: segment.intervals,
                pixelsPerStep: field.pixelsPerStep,
                origin: field.centerFrontPoint,
                bounds: { width: field.width, height: field.height },
            })) {
                const key = `${Math.round(stop.x)},${Math.round(stop.y)}`;
                if (!stops.has(key) && (!verify || verify(stop)))
                    stops.set(key, stop);
            }

            const text = formatStepSpacing(spacing, field.sideDescriptions);
            if (text)
                labels.push({ to: segment.to, text, clean: spacing.clean });
        }
        this.drawStops(
            [...stops.values()],
            segments.map((s) => s.to),
            color,
            zoom,
        );
        // Stack the labels so a corner's two pills don't cover each other
        let row = 0;
        for (const label of labels)
            row += this.drawLabel(label, row, color, zoom);
        this.canvas.requestRenderAll();
    }

    /** Removes everything this overlay drew */
    clear() {
        this._drawn = null;
        this.canvas.off("viewport:changed", this.onViewportChanged);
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

    /**
     * Draws the stops as faint dots: together they form a coarser grid, every
     * (marchers − 1) steps. The stop the dragged end is on gets a ring.
     */
    private drawStops(
        stops: StepStop[],
        draggedEnds: PixelPoint[],
        color: string,
        zoom: number,
    ) {
        for (const stop of stops) {
            const on = draggedEnds.some((end) => sameSpot(stop, end));
            this.add(
                new fabric.Circle({
                    left: stop.x,
                    top: stop.y,
                    originX: "center",
                    originY: "center",
                    radius:
                        (on ? STOP_RING_RADIUS_PX : STOP_DOT_RADIUS_PX) / zoom,
                    fill: on ? "transparent" : color,
                    stroke: on ? color : undefined,
                    strokeWidth: on ? 1.5 / zoom : 0,
                    opacity: on ? 1 : 0.55,
                }),
            );
        }
    }

    /**
     * Draws one pill beside the dragged end, pushed down by `offsetY` (canvas units).
     *
     * @returns the vertical room the pill took, to stack the next one below it
     */
    private drawLabel(
        { to, text, clean }: { to: PixelPoint; text: string; clean: boolean },
        offsetY: number,
        color: string,
        zoom: number,
    ): number {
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
        const left = to.x + LABEL_OFFSET_PX / zoom;
        const top = to.y - LABEL_OFFSET_PX / zoom + offsetY;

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
        return height + LABEL_GAP_PX / zoom;
    }
}
