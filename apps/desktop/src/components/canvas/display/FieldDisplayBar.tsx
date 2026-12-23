import clsx from "clsx";
import { useFieldLayerRef } from "@/components/canvas/fieldLayers";
import { useTranslate } from "@tolgee/react";
import { TransportTooltipProvider } from "@/components/timeline/ShortcutTooltip";
import { StartFlagPositionsButton } from "./StartFlagPositionsButton";
import SelectToolBar from "./SelectToolBar";
import OverlaysButton from "./OverlaysButton";
import { useShowsSelectTool } from "@/field/fieldSelectTool";
import { RippleButton } from "@/ripple/RippleButton";

const BAR_CLASS =
    "border-stroke bg-bg-1 text-text rounded-8 pointer-events-auto flex flex-col items-center gap-4 border p-4 shadow-lg";

/** Ripple's bar shows from this field height, with fingertip-sized buttons and without */
const RIPPLE_ROOM_CLASS =
    "[@container_(max-height:250px)]:hidden touch:[@container_(max-height:290px)]:hidden";

/**
 * How the field is displayed, apart from the timeline: a small bar at the field's top right (the
 * zoom controls hold the bottom right). It replaced the toolbar's View tab. Two buttons: start
 * flag positions and path overlays (held with N as well as set, so a button of its own), and Show
 * on field, one panel for everything else drawn over the performers and the field (drill
 * numbers, equipment icons, facing, order, shape outlines, the venue). The Select tool's Box and
 * Lasso sit above it in a bar of their own, outside the touch layout (whose pill has its own
 * drag modes). Ripple (UI-29) has a bar of its own between them, in both layouts: it is drawn on
 * the field whichever toolbar tab is open.
 *
 * The bars' column is a size container as tall as the field, so on a field too short to hold them
 * and the zoom controls below, Ripple's gives way: the Paths tab and the field's menu have it too.
 */
export default function FieldDisplayBar() {
    const { t } = useTranslate();
    const layerRef = useFieldLayerRef<HTMLDivElement>();
    const showsSelectTool = useShowsSelectTool();
    return (
        <TransportTooltipProvider>
            <div className="touch:w-54 [container-type:size] pointer-events-none absolute top-6 right-6 bottom-0 z-10 w-34">
                <div
                    ref={layerRef}
                    // #927: the pill and the shape editor bar keep off these bars
                    data-field-layer="control"
                    className="absolute top-0 right-0 flex flex-col items-center gap-6"
                >
                    {showsSelectTool && <SelectToolBar className={BAR_CLASS} />}
                    <div className={clsx(BAR_CLASS, RIPPLE_ROOM_CLASS)}>
                        <RippleButton onField />
                    </div>
                    <div
                        role="group"
                        aria-label={t("fieldDisplay.label")}
                        data-testid="field-display-bar"
                        className={BAR_CLASS}
                    >
                        <StartFlagPositionsButton />
                        <OverlaysButton />
                    </div>
                </div>
            </div>
        </TransportTooltipProvider>
    );
}
