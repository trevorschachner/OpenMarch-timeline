// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isView3dCinema } from "@/view3d/sync/protocol";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { useDirectorStore } from "../../cinema/directorStore";
import { nextSafeFrame, safeFrameBox } from "../SafeFrame";

describe("safeFrameBox", () => {
    it("fills the width of a view narrower than the frame", () => {
        const box = safeFrameBox(2.39, 1600, 900);
        expect(box.width).toBe(1);
        expect(box.height).toBeCloseTo(1600 / 900 / 2.39);
    });

    it("fills the height of a view wider than the frame", () => {
        const box = safeFrameBox(16 / 9, 2400, 900);
        expect(box.height).toBe(1);
        expect(box.width).toBeCloseTo(16 / 9 / (2400 / 900));
    });

    it("fills a view of its own shape, and one with no size yet", () => {
        expect(safeFrameBox(16 / 9, 1600, 900)).toEqual({
            width: 1,
            height: 1,
        });
        expect(safeFrameBox(16 / 9, 0, 0)).toEqual({ width: 1, height: 1 });
    });
});

describe("nextSafeFrame", () => {
    it("steps off, 16:9, 2.39:1 and back", () => {
        expect(nextSafeFrame("off")).toBe("16:9");
        expect(nextSafeFrame("16:9")).toBe("2.39:1");
        expect(nextSafeFrame("2.39:1")).toBe("off");
    });
});

describe("the editor's Cinematics state in the window", () => {
    it("is checked before it is used", () => {
        expect(isView3dCinema({ on: true, safeFrame: "16:9" })).toBe(true);
        expect(isView3dCinema({ on: true, safeFrame: "4:3" })).toBe(false);
        expect(isView3dCinema({ on: "yes", safeFrame: "off" })).toBe(false);
        expect(isView3dCinema(null)).toBe(false);
    });

    it("gives the Director the camera when the workspace opens, and the frame it asks for", () => {
        useDirectorStore.setState({ directing: false });
        useView3dSyncStore
            .getState()
            .receiveCinema({ on: true, safeFrame: "2.39:1" });
        expect(useDirectorStore.getState().directing).toBe(true);
        expect(useView3dSyncStore.getState().safeFrame).toBe("2.39:1");

        // The viewer takes the camera: a frame change doesn't take it back
        useDirectorStore.getState().setDirecting(false);
        useView3dSyncStore
            .getState()
            .receiveCinema({ on: true, safeFrame: "off" });
        expect(useDirectorStore.getState().directing).toBe(false);

        // Leaving the workspace leaves the camera where it is
        useView3dSyncStore
            .getState()
            .receiveCinema({ on: false, safeFrame: "off" });
        expect(useDirectorStore.getState().directing).toBe(false);
    });
});
