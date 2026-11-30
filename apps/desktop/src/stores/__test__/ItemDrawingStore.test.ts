import { beforeEach, expect, it } from "vitest";
import { useItemDrawingStore } from "../ItemDrawingStore";
import { starterPropById } from "@/items/starterProps";

beforeEach(() => useItemDrawingStore.getState().resetDrawingState());

it("placing a starter turns the tool on in the starter's outline", () => {
    const starter = starterPropById("roundPlatform")!;
    useItemDrawingStore
        .getState()
        .placeStarter({ starter, baseName: "Round platform" });
    const { drawingMode, placing } = useItemDrawingStore.getState();
    expect(drawingMode).toBe("circle");
    expect(placing).toEqual({
        kind: "starter",
        starter,
        baseName: "Round platform",
    });
});

it("a starter replaces a model being placed", () => {
    const store = useItemDrawingStore.getState();
    store.placeModel({
        modelValue: "library:a@b",
        footprint: { width: 1, depth: 1, height: 1 },
        baseName: "Chair",
    });
    store.placeStarter({ starter: starterPropById("box")!, baseName: "Box" });
    expect(useItemDrawingStore.getState().placing?.kind).toBe("starter");
    expect(useItemDrawingStore.getState().drawingMode).toBe("rectangle");
});

it("choosing a drawing outline drops the starter", () => {
    const store = useItemDrawingStore.getState();
    store.placeStarter({ starter: starterPropById("box")!, baseName: "Box" });
    store.setDrawingMode("polygon");
    expect(useItemDrawingStore.getState().placing).toBeNull();
});

it("resetting turns the tool off and forgets the starter", () => {
    const store = useItemDrawingStore.getState();
    store.placeStarter({ starter: starterPropById("box")!, baseName: "Box" });
    store.resetDrawingState();
    expect(useItemDrawingStore.getState()).toMatchObject({
        drawingMode: null,
        placing: null,
    });
});
