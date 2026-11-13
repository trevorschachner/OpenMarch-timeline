import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    harnessQueryClient,
    mountFeature,
    probed,
} from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import {
    getCameraPresets,
    getCameraShots,
    putCameraShot,
} from "@/db-functions/cameraShots";
import { performUndo } from "@/db-functions/history";
import { useCinematicsModeStore } from "@/stores/CinematicsModeStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import type { CameraShotValuesInput } from "@/view3d/core/cameraTrack";
import CinemaInspector from "../inspector/CinemaInspector";
import { CinematicsModeHost } from "../CinematicsModeHost";
import { CAMERA_BAND } from "../lane/CameraBand";
import { PRESET_DRAG_TYPE } from "../presetCards";

/**
 * The Cinematics workspace on a real show file: what the inspector, the palette, the number keys
 * and the Camera lane write to the camera track.
 */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/App", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

beforeAll(async () => {
    await tolgee.run();
});

afterEach(() => {
    cleanup();
    stopTimelineResolver();
    useCinematicsModeStore.setState({ on: false, selectedShotId: null });
});

const pressBox: CameraShotValuesInput = {
    rig: "builtin:pressBox",
    subject: { kind: "band" },
    tightness: "medium",
    move: "hold",
    transition: "cut",
};

const beatIds = async (db: DbConnection) =>
    (
        await db
            .select({ id: schema.beats.id })
            .from(schema.beats)
            .orderBy(schema.beats.position)
            .all()
    ).map((b) => b.id);

/** The lane as the timeline hands it its place: 10 px a beat, 64 beats */
const PIXELS_PER_BEAT = 10;
const lane = () =>
    CAMERA_BAND.render({
        top: 0,
        width: 640,
        pixelsPerBeat: PIXELS_PER_BEAT,
        beatCount: 64,
        snapBeats: [],
        leadingInset: 0,
    });

/** A pointer or drag event at `clientX`: jsdom's own don't carry a position */
const at = (
    target: Element,
    type: string,
    clientX: number,
    extra: Record<string, unknown> = {},
) => {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX,
        button: 0,
    });
    for (const [key, value] of Object.entries(extra))
        Object.defineProperty(event, key, { value });
    fireEvent(target, event);
};

describeDbTests("the Cinematics workspace", (it) => {
    /** A show with shots on counts 8 and 24, the workspace on, and the first shot selected */
    const mount = async (db: DbConnection, select = true) => {
        const beats = await beatIds(db);
        const first = await putCameraShot({
            db,
            shot: { beatId: beats[8]!, values: pressBox },
        });
        const second = await putCameraShot({
            db,
            shot: {
                beatId: beats[24]!,
                values: { ...pressBox, rig: "builtin:topDown" },
            },
        });
        useCinematicsModeStore.setState({
            on: true,
            selectedShotId: select ? first.id : null,
        });
        const { result } = mountFeature(
            <>
                <CinematicsModeHost />
                <CinemaInspector />
                <div style={{ position: "relative" }}>{lane()}</div>
            </>,
        );
        await waitFor(() => {
            expect(probed().marchers?.length).toBeGreaterThan(0);
            expect(result.getAllByTestId("camera-block")).toHaveLength(2);
        });
        return { result, first, second, beats };
    };
    const shotsNow = (db: DbConnection) => getCameraShots({ db });

    it("names the one shot being edited and says what it does", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result } = await mount(db);
        expect(result.getByTestId("shot-position").textContent).toBe(
            "Shot 1 of 2 · from count 8",
        );
        expect(result.getByTestId("shot-title").textContent).toBe(
            "Press box · Whole band",
        );
        const count = probed().marchers!.filter(
            (m) => m.type !== "prop",
        ).length;
        expect(result.getByTestId("shot-why").textContent).toContain(
            "Framing Whole band (",
        );
        expect(result.getByTestId("shot-why").textContent).toContain(
            "medium. Camera: Press box.",
        );
        expect(count).toBeGreaterThan(0);
        // The lit block is the same shot
        const lit = result
            .getAllByTestId("camera-block")
            .filter((block) => block.dataset.selected);
        expect(lit).toHaveLength(1);
    });

    it("writes a tightness change, and undo takes it back", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result, first } = await mount(db);

        fireEvent.click(result.getByTestId("tightness-closeUp"));

        await waitFor(async () =>
            expect(
                (await shotsNow(db)).find((s) => s.id === first.id)?.tightness,
            ).toBe("closeUp"),
        );
        await waitFor(() =>
            expect(result.getByTestId("shot-why").textContent).toContain(
                "close-up",
            ),
        );
        await performUndo(db);
        expect((await shotsNow(db)).find((s) => s.id === first.id)).toEqual(
            first,
        );
    });

    it("writes notes when the box is left", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result, first } = await mount(db);
        const notes = result.getByTestId("shot-notes");

        fireEvent.change(notes, { target: { value: "Company front" } });
        fireEvent.blur(notes);

        await waitFor(async () =>
            expect(
                (await shotsNow(db)).find((s) => s.id === first.id)?.notes,
            ).toBe("Company front"),
        );
    });

    it("makes the field selection the subject", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result, first } = await mount(db);
        const use = result.getByTestId("use-field-selection");
        expect(use).toHaveProperty("disabled", true);
        const picked = probed()
            .marchers!.slice(0, 3)
            .map((m) => m.id);
        act(() => {
            probed().setSelectedMarchers(
                probed().marchers!.filter((m) => picked.includes(m.id)),
            );
        });
        await waitFor(() => expect(use.textContent).toContain("3 marchers"));

        fireEvent.click(use);

        await waitFor(async () =>
            expect(
                (await shotsNow(db)).find((s) => s.id === first.id),
            ).toMatchObject({
                subject: { kind: "set" },
                marcherIds: [...picked].sort((a, b) => a - b),
            }),
        );
        await waitFor(() =>
            expect(result.getByTestId("shot-title").textContent).toBe(
                "Press box · 3 picked marchers",
            ),
        );
    });

    it("replaces the selected shot's camera work from a palette card", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result, first } = await mount(db);
        const card = result
            .getAllByTestId("preset-card")
            .find((c) => c.dataset.card === "builtin:pushIn")!;

        fireEvent.click(card);

        await waitFor(async () =>
            expect(
                (await shotsNow(db)).find((s) => s.id === first.id),
            ).toMatchObject({
                beatId: first.beatId,
                move: "pushIn",
                transition: "smooth",
            }),
        );
        expect(await shotsNow(db)).toHaveLength(2);
    });

    it("adds a shot at the playhead from a card when none is selected", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result, beats } = await mount(db, false);
        expect(result.getByTestId("shot-empty")).toBeTruthy();
        act(() => {
            useTimelineSelectionStore.getState().seek(16);
        });

        fireEvent.click(result.getAllByTestId("preset-card")[3]!);

        await waitFor(async () => expect(await shotsNow(db)).toHaveLength(3));
        const added = (await shotsNow(db)).find((s) => s.beatId === beats[16]);
        expect(added).toMatchObject({ rig: "builtin:topDown" });
        // The new shot is the one being edited
        await waitFor(() =>
            expect(useCinematicsModeStore.getState().selectedShotId).toBe(
                added!.id,
            ),
        );
    });

    it("chooses a card with keys 1 to 9, but not while typing", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result, first } = await mount(db);

        // Typing a digit into Notes is only typing
        const notes = result.getByTestId("shot-notes");
        notes.focus();
        fireEvent.keyDown(notes, { key: "4" });
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect((await shotsNow(db)).find((s) => s.id === first.id)?.rig).toBe(
            "builtin:pressBox",
        );

        notes.blur();
        fireEvent.keyDown(document.body, { key: "4" });
        await waitFor(async () =>
            expect(
                (await shotsNow(db)).find((s) => s.id === first.id)?.rig,
            ).toBe("builtin:topDown"),
        );
        // A modifier is someone else's shortcut
        fireEvent.keyDown(document.body, { key: "1", metaKey: true });
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect((await shotsNow(db)).find((s) => s.id === first.id)?.rig).toBe(
            "builtin:topDown",
        );
    });

    it("deletes the shot and shows the empty state", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result, second } = await mount(db);

        fireEvent.click(result.getByTestId("delete-shot"));

        await waitFor(async () =>
            expect((await shotsNow(db)).map((s) => s.id)).toEqual([second.id]),
        );
        await waitFor(() =>
            expect(result.getByTestId("shot-empty")).toBeTruthy(),
        );
        expect(useCinematicsModeStore.getState().selectedShotId).toBeNull();
    });

    it("lets go of a selected shot that is undone away", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result, second } = await mount(db, false);
        act(() => {
            useCinematicsModeStore.getState().selectShot(second.id);
        });
        await waitFor(() =>
            expect(result.getByTestId("shot-fields")).toBeTruthy(),
        );

        await performUndo(db);
        await act(() =>
            harnessQueryClient()!.invalidateQueries({
                queryKey: ["camera_shots"],
            }),
        );

        await waitFor(() =>
            expect(result.getByTestId("shot-empty")).toBeTruthy(),
        );
        expect(useCinematicsModeStore.getState().selectedShotId).toBeNull();
    });

    it("saves the shot as a preset, which becomes a card", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result } = await mount(db);

        fireEvent.click(result.getByTestId("save-preset"));
        fireEvent.change(result.getByTestId("preset-name"), {
            target: { value: "Opener wide" },
        });
        fireEvent.submit(result.getByTestId("preset-name").closest("form")!);

        await waitFor(async () =>
            expect(await getCameraPresets({ db })).toMatchObject([
                { name: "Opener wide", preset: { rig: "builtin:pressBox" } },
            ]),
        );
        await waitFor(() =>
            expect(
                result
                    .getAllByTestId("preset-card")
                    .some((card) => card.textContent?.includes("Opener wide")),
            ).toBe(true),
        );
    });

    it("moves a cut by dragging a block's edge, snapped to a count, as one write", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result, second, beats } = await mount(db);
        const handle = result.getAllByTestId("camera-cut-handle")[1]!;

        // The fixture's beat 0 has no length, so the lane's beat 23 is count 24
        at(handle, "pointerdown", 230, { pointerId: 1 });
        at(handle, "pointermove", 304);
        expect(result.getByTestId("camera-cut-count").textContent).toBe(
            "Count 31",
        );
        // Nothing is written until it is let go
        expect(
            (await shotsNow(db)).find((s) => s.id === second.id)?.beatId,
        ).toBe(beats[24]);
        at(handle, "pointerup", 304);

        await waitFor(async () =>
            expect(
                (await shotsNow(db)).find((s) => s.id === second.id)?.beatId,
            ).toBe(beats[31]),
        );
        await performUndo(db);
        expect(
            (await shotsNow(db)).find((s) => s.id === second.id)?.beatId,
        ).toBe(beats[24]);
    });

    it("stops a dragged cut a count after the shot before it", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result, second, beats } = await mount(db);
        const handle = result.getAllByTestId("camera-cut-handle")[1]!;

        at(handle, "pointerdown", 230, { pointerId: 1 });
        at(handle, "pointermove", -400);
        at(handle, "pointerup", -400);

        await waitFor(async () =>
            expect(
                (await shotsNow(db)).find((s) => s.id === second.id)?.beatId,
            ).toBe(beats[9]),
        );
    });

    it("puts a dropped card's shot on the count under it", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result, beats } = await mount(db);
        const dataTransfer = {
            types: [PRESET_DRAG_TYPE],
            getData: () => "builtin:endZone",
            dropEffect: "none",
        };

        at(result.getByTestId("camera-lane"), "dragover", 398, {
            dataTransfer,
        });
        expect(result.getByTestId("camera-drop-line")).toBeTruthy();
        at(result.getByTestId("camera-lane"), "drop", 398, {
            dataTransfer,
        });

        await waitFor(async () =>
            expect(
                (await shotsNow(db)).find((s) => s.beatId === beats[41]),
            ).toMatchObject({ rig: "builtin:endZone" }),
        );
        expect(await shotsNow(db)).toHaveLength(3);
    });

    it("replaces the shot when a card is dropped on its first count", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result, second } = await mount(db);
        const dataTransfer = {
            types: [PRESET_DRAG_TYPE],
            getData: () => "builtin:endZone",
            dropEffect: "none",
        };

        at(result.getByTestId("camera-lane"), "drop", 231, {
            dataTransfer,
        });

        await waitFor(async () =>
            expect(
                (await shotsNow(db)).find((s) => s.id === second.id)?.rig,
            ).toBe("builtin:endZone"),
        );
        expect(await shotsNow(db)).toHaveLength(2);
    });

    it("selects a block on click and deletes it with Delete", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result, first, second } = await mount(db);
        const block = result.getAllByTestId("camera-block")[1]!;

        fireEvent.click(block);
        expect(useCinematicsModeStore.getState().selectedShotId).toBe(
            second.id,
        );
        // Showing the shot: the playhead goes to its start
        expect(useTimelineSelectionStore.getState().playheadBeat).toBe(24);

        fireEvent.keyDown(block, { key: "Delete" });
        await waitFor(async () =>
            expect((await shotsNow(db)).map((s) => s.id)).toEqual([first.id]),
        );
    });

    it("shows a clicked shot where it has arrived, past its transition", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const { result, beats } = await mount(db);
        await putCameraShot({
            db,
            shot: {
                beatId: beats[40]!,
                values: {
                    ...pressBox,
                    transition: "smooth",
                    transitionLength: 4,
                },
            },
        });
        await act(() =>
            harnessQueryClient()!.invalidateQueries({
                queryKey: ["camera_shots"],
            }),
        );
        await waitFor(() =>
            expect(result.getAllByTestId("camera-block")).toHaveLength(3),
        );

        fireEvent.click(result.getAllByTestId("camera-block")[2]!);

        expect(useTimelineSelectionStore.getState().playheadBeat).toBe(44);
        expect(result.getAllByTestId("camera-block-wedge")).toHaveLength(1);
    });
});
