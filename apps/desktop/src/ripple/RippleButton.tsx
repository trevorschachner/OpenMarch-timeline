import clsx from "clsx";
import { WavesIcon } from "@phosphor-icons/react";
import tolgee from "@/global/singletons/Tolgee";
import ActionButton from "@/shortcuts/ActionButton";
import { Tip } from "@/components/ui/Tip";
import { TOOL_BUTTON } from "@/pathways/PathPenButton";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import ToolbarSection from "@/components/toolbar/ToolbarSection";
import { useRippleStore } from "./rippleStore";
import { RippleWayButtons } from "./RippleWays";

/**
 * The Paths tab's Ripple (UI-29), beside Path and Follow: lit while it's on, with the ways to draw one
 * next to it. Greyed at home, its tooltip saying why
 */
export function RippleButton() {
    const on = useRippleStore((s) => s.on);
    const home = useTimelineSelectionStore((s) => s.selection.kind !== "range");
    const label = tolgee.t("actions.ripple.ripple", "Ripple");
    return (
        <ToolbarSection aria-label={label}>
            <Tip
                label={
                    home
                        ? `${label}: ${tolgee.t(
                              "ripple.refuseHome",
                              "Go to a page: performers ripple on their way to it",
                          )}`
                        : tolgee.t(
                              "ripple.tip",
                              "Ripple: marchers leave one after another. Draw it with a box, a shape or an order",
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
                        data-testid="toolbar-ripple"
                        className={clsx(
                            TOOL_BUTTON,
                            on ? "text-accent" : "text-text",
                        )}
                    >
                        <WavesIcon size={22} />
                        {label}
                    </ActionButton>
                </span>
            </Tip>
            <span className="bg-stroke h-20 w-px" aria-hidden />
            <RippleWayButtons disabled={home && !on} />
        </ToolbarSection>
    );
}
