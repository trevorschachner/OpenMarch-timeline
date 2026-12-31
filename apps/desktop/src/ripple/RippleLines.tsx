/**
 * Separate lines that ripple at once (docs/timeline/ui.md UI-29), on the field: an arrow where each
 * sets off, pointing the way it goes. A press on one has that line go from its other end.
 */
import { ArrowRightIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import { Tip } from "@/components/ui/Tip";
import {
    fieldToElement,
    useFieldViewStore,
    type MaybeTurnedView,
} from "@/field/three/fieldView";
import { shownBox, useRippleStore } from "./rippleStore";
import { canTurnLine, shownLines, turnLine } from "./rippleCommands";
import { lineStarts, type LineStart } from "./eachLine";

/** How far an arrow stands off the first to leave, in pixels: past the box's side where there is one */
const OFF_PX = 36;
const OFF_BOX_PX = 48;

/** Where the arrows of the lines shown go; none where there's one line, or both its ends go */
export function placedLines(
    stepPx: number,
    zoom: number,
): readonly (LineStart | null)[] {
    const { target, drawn, way } = useRippleStore.getState();
    const lines = canTurnLine() ? shownLines() : null;
    if (!lines || !target) return [];
    const box = shownBox({ target, drawn, way }, stepPx, zoom);
    return lineStarts(lines, target.at, (box ? OFF_BOX_PX : OFF_PX) / zoom);
}

export function RippleLines({
    view,
    stepPx,
}: {
    view: MaybeTurnedView;
    stepPx: number;
}) {
    const { t } = useTranslate();
    // Read again as a count is stepped, or the ripple drawn again
    useRippleStore();
    const zoom = useFieldViewStore((s) => s.zoom);
    return placedLines(stepPx, zoom).map((start, i) => {
        if (!start) return null;
        const { at, along } = start;
        const from = fieldToElement(view, at.x, at.y);
        const to = fieldToElement(view, at.x + along.x, at.y + along.y);
        const turn = Math.atan2(to.y - from.y, to.x - from.x);
        const label = t("ripple.turnLine", { number: i + 1 });
        return (
            <Tip key={i} label={label}>
                <button
                    type="button"
                    aria-label={label}
                    className="border-accent text-accent touch:h-32 touch:w-32 touch:before:absolute touch:before:-inset-6 touch:before:content-[''] pointer-events-auto absolute z-[6] flex h-20 w-20 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 bg-white"
                    style={{ left: from.x, top: from.y }}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => turnLine(i)}
                    data-testid="ripple-line"
                >
                    <ArrowRightIcon
                        size={12}
                        weight="bold"
                        style={{ transform: `rotate(${turn}rad)` }}
                    />
                </button>
            </Tip>
        );
    });
}
