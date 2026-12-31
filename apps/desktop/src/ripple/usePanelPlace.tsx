import {
    useLayoutEffect,
    useRef,
    useState,
    type ReactNode,
    type RefObject,
} from "react";
import type { PopoverContentProps } from "@radix-ui/react-popover";
import type { Rect } from "@/components/canvas/fieldLayers";
import { fieldToElement, useFieldViewStore } from "@/field/three/fieldView";
import { marcherBoxes } from "@/pathways/pathBarPlacement";
import { PANEL_GAP, panelPlace } from "./panelPlace";
import { aboutAt, useRippleStore } from "./rippleStore";

/** Room for a row that comes while it's open, as a way's own number does */
const ONE_MORE_ROW = 44;

/** Frames after the window's size changes in which the bar still finds its place */
const SETTLES_IN = 10;

type Placed = Pick<
    PopoverContentProps,
    "side" | "align" | "sideOffset" | "alignOffset" | "avoidCollisions"
> & { readonly style?: { readonly maxHeight: number } };

/** Until it's measured, before it is first painted */
const UNPLACED: Placed = { side: "right", avoidCollisions: false };

/**
 * Opens a panel of the Ripple bar's where it covers none of the performers the bar is about
 * (`panelPlace`), and leaves it there by its `button`: `content` goes to its popover's content, and
 * `measure` in that content, as it's placed by its size.
 */
export function usePanelPlace(button: RefObject<HTMLElement | null>): {
    readonly content: Placed;
    readonly measure: ReactNode;
} {
    const [content, setContent] = useState(UNPLACED);
    return {
        content,
        measure: (
            <Measure
                onSize={(size) => {
                    if (button.current)
                        setContent(placedBy(button.current, size));
                }}
            />
        ),
    };
}

/** Tells the size of the panel it's in as that opens, and again as the window changes its own */
function Measure({
    onSize,
}: {
    onSize: (size: { width: number; height: number }) => void;
}) {
    const ref = useRef<HTMLSpanElement>(null);
    const tell = useRef(onSize);
    useLayoutEffect(() => {
        const panel = ref.current?.parentElement;
        if (!panel) return;
        // Not its rect, which is smaller as it zooms in
        const measure = () =>
            tell.current({
                width: panel.offsetWidth,
                // All of it, though it was last opened where it had to scroll
                height:
                    panel.scrollHeight +
                    panel.offsetHeight -
                    panel.clientHeight,
            });
        measure();
        let settling = 0;
        const onResize = () => {
            cancelAnimationFrame(settling);
            // The field, and then the bar on it, are placed first
            let frames = SETTLES_IN;
            const again = () => {
                measure();
                if (--frames > 0) settling = requestAnimationFrame(again);
            };
            settling = requestAnimationFrame(again);
        };
        window.addEventListener("resize", onResize);
        return () => {
            window.removeEventListener("resize", onResize);
            cancelAnimationFrame(settling);
        };
    }, []);
    return <span ref={ref} hidden />;
}

function placedBy(
    button: HTMLElement,
    { width, height }: { width: number; height: number },
): Placed {
    const from = button.getBoundingClientRect();
    const bar = button.closest<HTMLElement>("[data-field-layer]");
    const { left, top, holds } = panelPlace({
        button: from,
        bar: (bar ?? button).getBoundingClientRect(),
        panel: { width, height: height + ONE_MORE_ROW },
        window: { width: window.innerWidth, height: window.innerHeight },
        them: bar ? performersBeside(bar) : [],
    });
    const full = window.innerHeight - 2 * PANEL_GAP;
    const bottom = top + Math.min(height + ONE_MORE_ROW, full);
    return {
        // Measured from the button's corner, which it keeps by as the bar moves
        side: "right",
        sideOffset: left - from.right,
        ...(holds === "top"
            ? { align: "start", alignOffset: top - from.top }
            : { align: "end", alignOffset: from.bottom - bottom }),
        avoidCollisions: false,
        style: {
            maxHeight:
                holds === "top"
                    ? window.innerHeight - PANEL_GAP - top
                    : bottom - PANEL_GAP,
        },
    };
}

/** A box round each performer `bar` is about, in the window's px */
function performersBeside(bar: HTMLElement): Rect[] {
    const { target } = useRippleStore.getState();
    const field = bar.offsetParent;
    if (!target || !field) return [];
    const view = useFieldViewStore.getState();
    const { left, top } = field.getBoundingClientRect();
    return marcherBoxes(
        [...aboutAt(target).values()].map((p) =>
            fieldToElement(view, p.x, p.y),
        ),
        field.clientWidth,
        field.clientHeight,
    ).map((r) => ({ ...r, left: r.left + left, top: r.top + top }));
}
