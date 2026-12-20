import clsx from "clsx";
import { T } from "@tolgee/react";
import { ArrowUUpLeftIcon } from "@phosphor-icons/react";
import tolgee from "@/global/singletons/Tolgee";
import Shortcut from "@/components/ui/Shortcut";
import { runAction } from "@/shortcuts/registry";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { canUndoPick, guessedCount, usePickStore } from "../tool/pickByHand";
import {
    Divider,
    EDITOR_BAR,
    EditorButton,
    IconButton,
} from "./EditorBarParts";
import type { ShapeEditTarget } from "./editTargets";
import { MovePreviewControl } from "./MovePreviewControl";
import { OrderMenu } from "./OrderMenu";

/**
 * While picking by hand, its own bar in place of the floating editor's rows (owner): the Who goes
 * where menu, which starts over from an option (owner, 2026-12-05: no Start over or Flip button),
 * the move's preview, Undo and Done. No standing words say what to click: one line shows under the
 * bar only while there's a key worth knowing (Tab with a run guessed, Shift mid-drag)
 */
export function PickBar({
    target,
}: {
    target: Pick<ShapeEditTarget, "order" | "byHand">;
}) {
    const session = usePickStore((s) => s.session);
    if (!session) return null;
    return (
        <>
            <div
                className={clsx(EDITOR_BAR, "gap-6")}
                data-testid="shape-pick-bar"
            >
                <OrderMenu target={target} />
                <Divider />
                <MovePreviewControl />
                <Divider />
                <PickUndoButton />
                <Divider />
                <EditorButton
                    // Done is the Enter action while picking (it ends picking)
                    onClick={() => runAction("applyShape")}
                    testId="shape-pick-done"
                    tip={{
                        label: tolgee.t("shapes.edit.pick.done", "Done"),
                        action: "applyShape",
                        oneLine: true,
                    }}
                >
                    {tolgee.t("shapes.edit.pick.done", "Done")}
                </EditorButton>
            </div>
            <PickHint />
        </>
    );
}

/** Undo, as Backspace: the session's last change. Greyed with nothing done this session */
function PickUndoButton() {
    const none = usePickStore((s) => !canUndoPick(s.session));
    return (
        <IconButton
            label={tolgee.t("shapes.edit.pick.undo", "Undo")}
            action="shapeRemoveLastPoint"
            onClick={() => runAction("shapeRemoveLastPoint")}
            disabled={none}
            testId="shape-pick-undo"
        >
            <ArrowUUpLeftIcon size={16} />
        </IconButton>
    );
}

/**
 * The one line under the bar, only while it has something to say: mid-drag, that Shift slides
 * everyone over; with a run guessed, that Tab takes it. Both are keys, so nothing in the touch
 * layout
 */
function PickHint() {
    const touch = useIsTouchMode();
    const dragging = usePickStore((s) => s.session?.drag?.moved === true);
    const guessed = usePickStore((s) => guessedCount(s.session));
    if (touch || (!dragging && guessed === 0)) return null;
    return (
        <div
            className={clsx(EDITOR_BAR, "text-sub text-text-subtitle px-8")}
            data-testid="shape-pick-hint"
            data-hint={dragging ? "slide" : "run"}
        >
            {dragging ? (
                <T
                    keyName="shapes.edit.pick.slideHint"
                    defaultValue="Drop on a spot to trade · Hold <keys></keys> to slide everyone over one"
                    params={{ keys: () => <Shortcut binding="Shift" /> }}
                />
            ) : (
                <T
                    keyName="shapes.edit.pick.runHint"
                    defaultValue="<keys></keys> takes the rest of the run ({count, plural, one {# more} other {# more}}), or keep clicking"
                    params={{
                        count: guessed,
                        keys: () => <Shortcut action="shapePickNext" />,
                    }}
                />
            )}
        </div>
    );
}
