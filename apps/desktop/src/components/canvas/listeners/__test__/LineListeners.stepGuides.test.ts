import { beforeEach, describe, expect, it } from "vitest";
import { fabric } from "fabric";
import OpenMarchCanvas from "@/global/classes/canvasObjects/OpenMarchCanvas";
import CanvasMarcher from "@/global/classes/canvasObjects/CanvasMarcher";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { defaultSettings } from "@/stores/UiSettingsStore";
import { isOnStepGrid } from "@openmarch/core";
import MarcherPage from "@/global/classes/MarcherPage";
import LineListeners from "../LineListeners";

const field = FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const pps = field.pixelsPerStep;
const start = {
    x: field.centerFrontPoint.xPixels,
    y: field.centerFrontPoint.yPixels - 8 * pps,
};

/** Just enough of a CanvasMarcher for the line tool: an id, a spot and an outline */
const fakeMarcher = (id: number) =>
    ({
        id,
        coordinate: { marcher_id: id },
        getMarcherCoords: () => ({ x: start.x + id * pps, y: start.y }),
        backgroundRectangle: { set: () => undefined },
    }) as unknown as CanvasMarcher;

const mouse = (x: number, y: number, button = 0) =>
    ({
        e: { button, clientX: x, clientY: y, shiftKey: false } as MouseEvent,
    }) as fabric.IEvent<MouseEvent>;

/** Text of the step-spacing labels on the canvas */
const labelsOn = (canvas: OpenMarchCanvas) =>
    canvas
        .getObjects()
        .filter(
            (o): o is fabric.Text =>
                o instanceof fabric.Text && o.evented === false,
        )
        .map((o) => o.text);

describe("LineListeners step guides", () => {
    let canvas: OpenMarchCanvas;
    let listeners: LineListeners;

    beforeEach(() => {
        canvas = new OpenMarchCanvas({
            canvasRef: null,
            fieldProperties: field,
            uiSettings: defaultSettings,
        });
        // No DOM layout in tests: the pointer is the client position
        canvas.getPointer = ((e: MouseEvent) =>
            new fabric.Point(e.clientX, e.clientY)) as typeof canvas.getPointer;
        canvas.eventMarchers = [1, 2, 3, 4].map(fakeMarcher);
        listeners = new LineListeners({ canvas });
        // Start a line, then move its end 2 to S1 and 3 back per marcher (3 gaps)
        listeners.handleMouseDown(mouse(start.x, start.y));
        listeners.handleMouseMove(
            mouse(start.x - 2 * 3 * pps, start.y - 3 * 3 * pps),
        );
    });

    it("shows the spacing while drawing", () => {
        expect(labelsOn(canvas)).toEqual(["2 to S1 · 3 back"]);
    });

    it("hands on marcher positions that sit on grid dots", () => {
        let saved: MarcherPage[] = [];
        canvas.setGlobalNewMarcherPages = (pages) => {
            saved = pages;
        };
        listeners.handleMouseDown(
            mouse(start.x - 2 * 3 * pps, start.y - 3 * 3 * pps),
        );
        expect(saved).toHaveLength(4);
        for (const page of saved)
            expect(isOnStepGrid(page, field.centerFrontPoint, pps)).toBe(true);
    });

    it("removes the guides when the line is finished", () => {
        listeners.handleMouseDown(
            mouse(start.x - 2 * 3 * pps, start.y - 3 * 3 * pps),
        );
        expect(labelsOn(canvas)).toEqual([]);
    });

    it("removes the guides on right-click cancel", () => {
        listeners.handleMouseDown(mouse(0, 0, 2));
        expect(labelsOn(canvas)).toEqual([]);
    });

    it("removes the guides when the tool is switched", () => {
        listeners.cleanupListeners();
        expect(labelsOn(canvas)).toEqual([]);
    });
});
