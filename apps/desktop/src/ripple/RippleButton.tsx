import clsx from "clsx";
import { WavesIcon } from "@phosphor-icons/react";
import tolgee from "@/global/singletons/Tolgee";
import ActionButton from "@/shortcuts/ActionButton";
import { Tip } from "@/components/ui/Tip";
import ToolbarSection from "@/components/toolbar/ToolbarSection";
import { DISPLAY_BUTTON_CLASS } from "@/components/canvas/display/displayButton";
import { TOOL_BUTTON } from "@/pathways/PathPenButton";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { useRippleStore } from "./rippleStore";

/**
 * Ripple as a button (UI-29), lit while it's on. Greyed at home, its tooltip saying why. In two
 * places: named in the Paths tab, and as an icon on the field itself (`onField`), where it's in
 * reach whichever tab is open, since a ripple is swiped right after the performers are placed.
 */
export function RippleButton({ onField = false }: { onField?: boolean }) {
    const on = useRippleStore((s) => s.on);
    const home = useTimelineSelectionStore((s) => s.selection.kind !== "range");
    const label = tolgee.t("actions.ripple.ripple", "Ripple");
    const button = (
        <Tip
            side={onField ? "left" : undefined}
            label={
                home
                    ? `${label}: ${tolgee.t(
                          "ripple.refuseHome",
                          "Go to a page: performers ripple on their way to it",
                      )}`
                    : tolgee.t(
                          "ripple.tip",
                          "Ripple: swipe across performers, and they leave one after another",
                      )
            }
            action={home ? undefined : "ripple"}
        >
            <span>
                <ActionButton
                    action="ripple"
                    tooltip=""
                    disabled={home && !on}
                    aria-pressed={on}
                    aria-label={label}
                    data-testid={onField ? "field-ripple" : "toolbar-ripple"}
                    className={clsx(
                        onField
                            ? [DISPLAY_BUTTON_CLASS, "disabled:opacity-50"]
                            : TOOL_BUTTON,
                        on ? "text-accent" : "text-text",
                        on && onField && "bg-accent/10",
                    )}
                >
                    <WavesIcon
                        size={onField ? 16 : 22}
                        weight={on && onField ? "bold" : "regular"}
                    />
                    {!onField && label}
                </ActionButton>
            </span>
        </Tip>
    );
    return onField ? (
        button
    ) : (
        <ToolbarSection aria-label={label}>{button}</ToolbarSection>
    );
}
