import { beforeEach, describe, expect, it } from "vitest";
import { fabric } from "fabric";
import { isOnStepGrid } from "@openmarch/core";
import OpenMarchCanvas from "../OpenMarchCanvas";
import CanvasMarcher from "../CanvasMarcher";
import FieldPropertiesTemplates from "../../FieldProperties.templates";
import { defaultSettings } from "@/stores/UiSettingsStore";
import { StaticMarcherShape } from "../StaticMarcherShape";
import { ShapePoint } from "../ShapePoint";

const field = FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const pps = field.pixelsPerStep;
const a = {
    x: field.centerFrontPoint.xPixels,
    y: field.centerFrontPoint.yPixels - 8 * pps,
};
/** 2 to S1 and 3 back per gap, over `gaps` gaps */
const along = (gaps: number) => ({
    x: a.x - 2 * gaps * pps,
    y: a.y - 3 * gaps * pps,
});

/** Just enough of a CanvasMarcher for a shape to place it */
const fakeMarchers = (count: number) =>
    Array.from(
        { length: count },
        (_, i) =>
            ({
                id: i + 1,
                coordinate: { x: 0, y: 0 },
                setMarcherCoords: () => undefined,
            }) as unknown as CanvasMarcher,
    );

const labelsOn = (canvas: OpenMarchCanvas) =>
    canvas
        .getObjects()
        .filter(
            (o): o is fabric.Text =>
                o instanceof fabric.Text && o.evented === false,
        )
        .map((o) => o.text);
const stopsOn = (canvas: OpenMarchCanvas) =>
    canvas
        .getObjects()
        .filter((o) => o instanceof fabric.Circle && o.evented === false)
        .map((o) => ({ x: o.left!, y: o.top! }));

describe("shape step guides", () => {
    let canvas: OpenMarchCanvas;

    beforeEach(() => {
        canvas = new OpenMarchCanvas({
            canvasRef: null,
            fieldProperties: field,
            uiSettings: defaultSettings,
        });
    });

    const makeShape = (svg: string, marchers: number) =>
        new StaticMarcherShape({
            canvas,
            canvasMarchers: fakeMarchers(marchers),
            points: ShapePoint.fromString(svg),
            controlEnabled: true,
        });

    const drag = (
        shape: StaticMarcherShape,
        pointIndex: number,
        coordIndex = 1,
    ) => {
        const controller = shape.controlPoints.find(
            (p) => p.pointIndex === pointIndex && p.coordIndex === coordIndex,
        )!;
        controller.moveHandler({
            e: { shiftKey: false },
        } as fabric.IEvent<MouseEvent>);
        return controller;
    };

    it("dragging the end of a straight shape shows its spacing", () => {
        const b = along(3);
        const shape = makeShape(`M ${a.x} ${a.y} L ${b.x} ${b.y}`, 4);
        drag(shape, 1);
        expect(labelsOn(canvas)).toEqual(["2 to S1 · 3 back"]);
        expect(stopsOn(canvas).length).toBeGreaterThan(0);
    });

    it("every stop it shows keeps all marchers on grid dots", () => {
        const b = along(2);
        const c = { x: b.x, y: b.y - 4 * pps };
        const shape = makeShape(
            `M ${a.x} ${a.y} L ${b.x} ${b.y} L ${c.x} ${c.y}`,
            5,
        );
        drag(shape, 1);
        const ids = [1, 2, 3, 4, 5].map((id) => ({ id }));
        expect(stopsOn(canvas).length).toBeGreaterThan(0);
        for (const stop of stopsOn(canvas)) {
            const placed = StaticMarcherShape.distributeAlongPath({
                itemIds: ids,
                svgPath: `M ${a.x} ${a.y} L ${stop.x} ${stop.y} L ${c.x} ${c.y}`,
            });
            for (const m of placed)
                expect(isOnStepGrid(m, field.centerFrontPoint, pps)).toBe(true);
        }
    });

    it("a corner shows one label per neighboring segment", () => {
        const b = along(2);
        const c = { x: b.x, y: b.y - 4 * pps };
        const shape = makeShape(
            `M ${a.x} ${a.y} L ${b.x} ${b.y} L ${c.x} ${c.y}`,
            5,
        );
        drag(shape, 1);
        expect(labelsOn(canvas)).toHaveLength(2);
    });

    it("a point next to a curve shows nothing", () => {
        const b = along(3);
        const shape = makeShape(
            `M ${a.x} ${a.y} Q ${a.x} ${b.y} ${b.x} ${b.y}`,
            4,
        );
        drag(shape, 1, 3);
        expect(labelsOn(canvas)).toEqual([]);
    });

    it("releasing the drag clears the guides", () => {
        const b = along(3);
        const shape = makeShape(`M ${a.x} ${a.y} L ${b.x} ${b.y}`, 4);
        const controller = drag(shape, 1);
        controller.modifiedHandler({} as fabric.IEvent);
        expect(labelsOn(canvas)).toEqual([]);
        expect(stopsOn(canvas)).toEqual([]);
    });

    it("a drag that keeps going after the shape is deselected (Escape) shows nothing and doesn't throw", () => {
        const b = along(3);
        const shape = makeShape(`M ${a.x} ${a.y} L ${b.x} ${b.y}`, 4);
        const controller = drag(shape, 1);
        shape.disableControl();
        expect(() =>
            controller.moveHandler({
                e: { shiftKey: false },
            } as fabric.IEvent<MouseEvent>),
        ).not.toThrow();
        expect(labelsOn(canvas)).toEqual([]);
        expect(stopsOn(canvas)).toEqual([]);
    });

    it("removing the shape clears the guides", () => {
        const b = along(3);
        const shape = makeShape(`M ${a.x} ${a.y} L ${b.x} ${b.y}`, 4);
        drag(shape, 1);
        shape.destroy();
        expect(labelsOn(canvas)).toEqual([]);
    });

    it("dragging an inner point of a long straight shape doesn't throw", () => {
        // 7 points in a row, 2 steps apart, with 13 marchers: some probed
        // stops are layouts the marcher distribution can't handle
        const svg = [0, 1, 2, 3, 4, 5, 6]
            .map((k, i) => `${i === 0 ? "M" : "L"} ${a.x + k * 2 * pps} ${a.y}`)
            .join(" ");
        const shape = makeShape(svg, 13);
        expect(() => drag(shape, 2)).not.toThrow();
        expect(labelsOn(canvas)).toHaveLength(2);
    });
});
