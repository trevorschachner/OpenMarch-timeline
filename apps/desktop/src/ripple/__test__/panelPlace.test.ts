import { describe, expect, it } from "vitest";
import { overlaps, type Rect } from "@/components/canvas/fieldLayers";
import { panelPlace } from "../panelPlace";

const WINDOW = { width: 1000, height: 800 };
const PANEL = { width: 200, height: 300 };
/** Performers 40 px apart from `left`, `top` */
const block = (left: number, top: number, files: number, ranks: number) =>
    Array.from(
        { length: files * ranks },
        (_, i): Rect => ({
            left: left + (i % files) * 40 - 12,
            top: top + Math.floor(i / files) * 40 - 12,
            width: 24,
            height: 24,
        }),
    );
const barAt = (left: number, top: number): Rect => ({
    left,
    top,
    width: 300,
    height: 40,
});

function place(bar: Rect, them: Rect[], panel = PANEL, window = WINDOW) {
    const button = {
        left: bar.left + 200,
        top: bar.top + 8,
        width: 24,
        height: 24,
    };
    const { left, top, holds } = panelPlace({
        button,
        bar,
        panel,
        window,
        them,
    });
    const at = { left, top, ...panel };
    return {
        at,
        holds,
        covers: them.filter((r) => overlaps(at, r)).length,
        onBar: overlaps(at, bar),
    };
}

describe("panelPlace", () => {
    it("opens under a bar that is under them, in the middle of its button", () => {
        const { at, holds, covers } = place(
            barAt(300, 300),
            block(350, 100, 6, 4),
        );
        expect(at).toMatchObject({ left: 412, top: 348 });
        expect(holds).toBe("top");
        expect(covers).toBe(0);
    });

    it("opens over a bar that is over them, its foot on the bar", () => {
        const { at, holds, covers } = place(
            barAt(300, 400),
            block(350, 470, 6, 5),
        );
        expect(at.top + at.height).toBe(392);
        expect(holds).toBe("bottom");
        expect(covers).toBe(0);
    });

    it("opens beside them where there's no room over a bar at the top", () => {
        const { covers, onBar } = place(barAt(300, 60), block(350, 130, 6, 14));
        expect(covers).toBe(0);
        expect(onBar).toBe(false);
    });

    it("opens beside them, clear of a bar under them that is wider than they are", () => {
        const portrait = { width: 700, height: 1000 };
        const bar = { left: 100, top: 700, width: 590, height: 40 };
        const { covers, onBar } = place(
            bar,
            block(380, 460, 6, 5),
            { width: 220, height: 400 },
            portrait,
        );
        expect(covers).toBe(0);
        expect(onBar).toBe(false);
    });

    it("covers as few as it can of a form that fills the window, and not the bar", () => {
        const them = block(20, 100, 25, 18);
        const { covers, onBar, at } = place(barAt(300, 20), them);
        expect(covers).toBeLessThan(them.length / 6);
        expect(onBar).toBe(false);
        expect(at.left + at.width).toBeLessThanOrEqual(992);
    });

    it("stays in a window with no room for it", () => {
        const small = { width: 320, height: 200 };
        const { at } = place(barAt(10, 80), [], PANEL, small);
        expect(at.top).toBe(8);
        expect(at.left).toBeGreaterThanOrEqual(8);
        expect(at.left + at.width).toBeLessThanOrEqual(312);
    });
});
