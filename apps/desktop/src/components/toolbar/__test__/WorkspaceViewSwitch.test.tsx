import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import {
    setWorkspaceView,
    useCinematicsModeStore,
    watchesShow,
} from "@/stores/CinematicsModeStore";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { isActionOffInWorkspace } from "@/shortcuts/workspaceActions";
import WorkspaceViewSwitch from "../WorkspaceViewSwitch";

beforeAll(async () => {
    await tolgee.run();
});

afterEach(() => {
    cleanup();
    setWorkspaceView("editor");
    useEditorModeStore.setState({ mode: "expert", loaded: true });
});

const mount = () =>
    render(
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            <WorkspaceViewSwitch />
        </TolgeeProvider>,
    );

describe("the workspace switch", () => {
    it("offers Cinematics beside Editor and Preview, and goes there", () => {
        useEditorModeStore.setState({ mode: "expert", loaded: true });
        const view = mount();

        fireEvent.click(view.getByTestId("workspace-view-cinematics"));

        expect(useCinematicsModeStore.getState().on).toBe(true);
        expect(usePreviewModeStore.getState().isPreview).toBe(false);
        expect(
            view.getByTestId("workspace-view-cinematics").dataset.state,
        ).toBe("on");
    });

    it("has no Cinematics in Basic", () => {
        useEditorModeStore.setState({ mode: "basic", loaded: true });
        const view = mount();
        expect(view.queryByTestId("workspace-view-cinematics")).toBeNull();
        expect(view.getByTestId("workspace-view-preview")).toBeTruthy();
    });

    it("keeps Preview and Cinematics apart", () => {
        setWorkspaceView("cinematics");
        // Preview's own shortcut
        usePreviewModeStore.getState().togglePreview();
        expect(useCinematicsModeStore.getState().on).toBe(false);
        expect(usePreviewModeStore.getState().isPreview).toBe(true);

        setWorkspaceView("cinematics");
        expect(usePreviewModeStore.getState().isPreview).toBe(false);
    });

    it("plays like a video in Cinematics, and leaves only watching, undo and selecting on", () => {
        expect(watchesShow()).toBe(false);
        expect(isActionOffInWorkspace("lockX")).toBe(false);

        setWorkspaceView("cinematics");

        expect(watchesShow()).toBe(true);
        expect(isActionOffInWorkspace("lockX")).toBe(true);
        expect(isActionOffInWorkspace("snapToNearestCustomFraction")).toBe(
            true,
        );
        expect(isActionOffInWorkspace("playPause")).toBe(false);
        expect(isActionOffInWorkspace("performUndo")).toBe(false);
        expect(isActionOffInWorkspace("selectAllMarchers")).toBe(false);
        // Preview still has no undo
        setWorkspaceView("preview");
        expect(isActionOffInWorkspace("performUndo")).toBe(true);
    });
});
