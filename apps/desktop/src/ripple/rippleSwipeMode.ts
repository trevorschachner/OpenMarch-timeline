/**
 * The Ripple tool on the field (docs/timeline/ui.md UI-29): while it's on it takes every edit press,
 * and a drag across the performers says who leaves when. Letting go ripples them, or picks those it
 * went round; a click picks one, or on empty field everyone again. Mouse, finger and pen alike.
 */
import type {
    FieldCursor,
    FieldMode,
    FieldPointer,
} from "@/field/editor/fieldEditor";
import { editWindow, setRippleSwipe, useRippleStore } from "./rippleStore";
import type { XY } from "./rippleSwipe";

export class RippleSwipeMode implements FieldMode {
    readonly ownsSelectionBox = true;
    readonly locksSelection = true;
    readonly blocksFieldMenu = true;
    readonly gesture = { kind: "ripple" as const, always: false };

    private points: XY[] = [];
    private frame: number | null = null;
    /** The counts edited when it began (`editWindow`) */
    private drawnOn = "";

    /**
     * @param finish ripples them by the swipe drawn, or picks those it circles
     * @param tap picks whoever was clicked
     * @param began a swipe began: what plays stops, so it's drawn over performers standing still
     */
    constructor(
        private readonly finish: (swipe: readonly XY[]) => void,
        private readonly tap: (at: XY) => void = () => {},
        private readonly began: () => void = () => {},
    ) {}

    claims(): boolean {
        return useRippleStore.getState().on;
    }

    press(pointer: FieldPointer): void {
        this.began();
        this.points = [pointer.field];
        this.drawnOn = editWindow();
    }

    move(pointer: FieldPointer): void {
        if (this.points.length === 0) return;
        this.points.push(pointer.field);
        if (typeof requestAnimationFrame !== "function") {
            this.show();
            return;
        }
        this.frame ??= requestAnimationFrame(() => {
            this.frame = null;
            this.show();
        });
    }

    release(
        pointer: FieldPointer,
        click: { double: boolean; ownFirst: boolean } | null,
    ): void {
        const swipe = [...this.points, pointer.field];
        this.cancel();
        // Gone to another page meanwhile: it was drawn over where they stood on this one
        if (this.drawnOn !== editWindow()) return;
        if (click !== null) this.tap(pointer.field);
        else if (swipe.length > 2) this.finish(swipe);
    }

    cancel(): void {
        if (this.frame !== null) cancelAnimationFrame(this.frame);
        this.frame = null;
        this.points = [];
        setRippleSwipe(null);
    }

    cursorAt(): FieldCursor {
        return "crosshair";
    }

    drawing(): null {
        return null;
    }

    subscribe(): () => void {
        return () => {};
    }

    /** A click on empty field keeps the selection the ripple is about */
    takeClick(): boolean {
        return true;
    }

    private show(): void {
        setRippleSwipe([...this.points]);
    }
}
