import { useTranslate } from "@tolgee/react";
import { FilmSlateIcon } from "@phosphor-icons/react";
import View3dButton from "@/components/toolbar/View3dButton";
import WorkspaceViewSwitch from "@/components/toolbar/WorkspaceViewSwitch";
import { useCinemaShow } from "@/hooks/useCinemaShow";

/**
 * The bar over the Cinematics workspace, in place of the drill toolbar: the mode's name and what
 * it edits, then the 3D View button and the workspace switch, where they are in the Editor.
 */
export default function CinemaWorkspaceBar() {
    const { t } = useTranslate();
    const { shots } = useCinemaShow();
    return (
        <div
            data-testid="cinema-workspace-bar"
            className="rounded-6 border-stroke bg-fg-1 flex min-w-0 items-center gap-8 border px-12 py-6"
        >
            <FilmSlateIcon size={18} className="text-accent shrink-0" />
            <div className="flex min-w-0 flex-1 items-baseline gap-8">
                <h2 className="text-body text-text shrink-0">
                    {t("cinema.title")}
                </h2>
                <p className="text-sub text-text-subtitle truncate">
                    {t("cinema.summary", { count: shots.length })}
                </p>
            </div>
            <View3dButton labelClassName="@max-[600px]:sr-only" />
            <WorkspaceViewSwitch />
        </div>
    );
}
