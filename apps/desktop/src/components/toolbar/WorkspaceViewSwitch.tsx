import { T, useTranslate } from "@tolgee/react";
import { SegmentedTextSwitch } from "@openmarch/ui";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import {
    setWorkspaceView,
    useCinematicsModeStore,
    workspaceViewOf,
    type WorkspaceView,
} from "@/stores/CinematicsModeStore";
import { useIsBasicMode } from "@/stores/EditorModeStore";

const EDITOR = {
    value: "editor",
    label: <T keyName="workspace.editor" />,
    testId: "workspace-view-editor",
};
const PREVIEW = {
    value: "preview",
    label: <T keyName="workspace.preview" />,
    testId: "workspace-view-preview",
};
const CINEMATICS = {
    value: "cinematics",
    label: <T keyName="workspace.cinematics" />,
    testId: "workspace-view-cinematics",
};
const OPTIONS = [EDITOR, PREVIEW, CINEMATICS];
// Basic has no Cinematics workspace
const BASIC_OPTIONS = [EDITOR, PREVIEW];

/**
 * Editor; Preview, which watches the show without editing it (`PreviewModeStore`); or Cinematics,
 * which edits the show's camera track (`CinematicsModeStore`, not in Basic).
 */
export default function WorkspaceViewSwitch({
    className,
}: {
    className?: string;
}) {
    const { t } = useTranslate();
    const preview = usePreviewModeStore((s) => s.isPreview);
    const cinematics = useCinematicsModeStore((s) => s.on);
    const basic = useIsBasicMode();
    return (
        <SegmentedTextSwitch
            options={basic ? BASIC_OPTIONS : OPTIONS}
            selected={workspaceViewOf(preview, cinematics)}
            setSelected={(v) => setWorkspaceView(v as WorkspaceView)}
            ariaLabel={t("workspace.label")}
            className={className}
            testId="workspace-view-switch"
        />
    );
}
