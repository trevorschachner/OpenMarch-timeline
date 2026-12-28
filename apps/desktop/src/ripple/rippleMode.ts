/**
 * The Ripple tool on the field (docs/timeline/ui.md UI-29): while it's on it takes every edit press.
 * A drag draws a box over the performers, and pulling a side or corner of the box across them sends
 * each one off as it hits them. A drag that comes round picks those inside, and a click picks one,
 * or on empty field everyone again. Mouse, finger and pen alike.
 */
import type {
    FieldCursor,
    FieldMode,
    FieldPointer,
} from "@/field/editor/fieldEditor";
import { thresholdsFor } from "@/field/editor/pointerThresholds";
import {
    editWindow,
    shownBox,
    showRipple,
    useRippleStore,
    type RippleDrag,
    type RipplePull,
} from "./rippleStore";
import { boxBetween, reachedAt, sideAt, sweepFrom } from "./rippleBox";
import { isLoop, type XY } from "./rippleLoop";

/** The field a drag is drawn on */
export interface RippleField {
    /** A step, in field units */
    readonly step: number;
    /** Screen pixels to a field unit */
    readonly zoom: number;
    /** How long a count lasts on the page, in ms */
    readonly countMs: number;
}

interface Ports {
    readonly field: () => RippleField;
    /** Boxes those inside, picks those it goes round, or ripples those the side was pulled over */
    readonly finish: (drag: RippleDrag) => void;
    /** Picks whoever was clicked */
    readonly tap: (at: XY) => void;
    /** A press began: what plays stops, so it's drawn over performers standing still */
    readonly began: () => void;
    readonly now?: () => number;
}

/** How far a press on a side goes before it's told whether it pulls it, in pixels */
const TOLD_PX = 6;
/** It pulls the side when at least this part of the way it went is across the box: within 60° */
const ACROSS = 0.5;

const NOTHING_HIT: ReadonlyMap<number, number> = new Map();

/** `pull` with its side at `p`, having hit whoever is that far across */
function pulledTo(pull: RipplePull, p: XY, now: number): RipplePull {
    const at = Math.min(
        pull.sweep.length,
        Math.max(0, reachedAt(pull.sweep, p)),
    );
    // By hand it only goes on: who has left has left
    const across = pull.hand ? Math.max(pull.across, at) : at;
    const hits = new Map<number, number>();
    for (const [id, stands] of pull.at)
        if (across > 0 && reachedAt(pull.sweep, stands) <= across)
            hits.set(id, pull.hits.get(id) ?? now);
    return { ...pull, across, hits, moved: now };
}

export class RippleMode implements FieldMode {
    readonly ownsSelectionBox = true;
    readonly locksSelection = true;
    readonly blocksFieldMenu = true;
    readonly gesture = { kind: "ripple" as const, always: false };

    private points: XY[] = [];
    private pull: RipplePull | null = null;
    /** The press has gone far enough to tell that it pulls the side */
    private pulls = false;
    /** From where the press took hold of the side to the side itself */
    private hold: XY = { x: 0, y: 0 };
    private frame: number | null = null;
    /** The counts edited when it began (`editWindow`) */
    private drawnOn = "";

    constructor(private readonly ports: Ports) {}

    claims(): boolean {
        return useRippleStore.getState().on;
    }

    press(pointer: FieldPointer): void {
        this.ports.began();
        this.points = [pointer.field];
        this.drawnOn = editWindow();
        const side = this.sideUnder(pointer);
        if (!side) return;
        const { countMs } = this.ports.field();
        const sweep = sweepFrom(side.box, side.side);
        const past = reachedAt(sweep, pointer.field);
        this.hold = { x: -sweep.along.x * past, y: -sweep.along.y * past };
        const began = this.now();
        this.pull = {
            kind: "pull",
            ...side,
            sweep,
            across: 0,
            hits: NOTHING_HIT,
            began,
            moved: began,
            hand: useRippleStore.getState().hand,
            countMs,
        };
    }

    move(pointer: FieldPointer): void {
        if (this.points.length === 0) return;
        this.goTo(pointer);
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
        if (this.points.length === 0) return;
        this.goTo(pointer);
        const drag = this.drawn();
        this.cancel();
        // Gone to another page meanwhile: it was drawn over where they stood on this one
        if (this.drawnOn !== editWindow()) return;
        if (click !== null) this.ports.tap(pointer.field);
        else this.ports.finish(drag);
    }

    cancel(): void {
        if (this.frame !== null) cancelAnimationFrame(this.frame);
        this.frame = null;
        this.points = [];
        this.pull = null;
        this.pulls = false;
        showRipple({ drag: null });
    }

    cursorAt(pointer: FieldPointer): FieldCursor {
        const side = this.sideUnder(pointer)?.side ?? null;
        if (side !== useRippleStore.getState().hover)
            showRipple({ hover: side });
        return side ? "grab" : "crosshair";
    }

    leave(): void {
        showRipple({ hover: null });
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

    private now(): number {
        return this.ports.now?.() ?? performance.now();
    }

    /**
     * The press is at `pointer` now. One that began on a side and went along it, not across, draws a
     * box or a loop from there: circling some often starts at the edge of the box over them.
     */
    private goTo(pointer: FieldPointer): void {
        this.points.push(pointer.field);
        if (!this.pull) return;
        if (!this.pulls) {
            const from = this.points[0]!;
            const went = Math.hypot(
                pointer.field.x - from.x,
                pointer.field.y - from.y,
            );
            if (went * this.ports.field().zoom < TOLD_PX) return;
            const across = reachedAt(this.pull.sweep, this.held(pointer));
            if (across < went * ACROSS) {
                this.pull = null;
                return;
            }
            this.pulls = true;
        }
        this.pull = pulledTo(this.pull, this.held(pointer), this.now());
    }

    private held(pointer: FieldPointer): XY {
        return {
            x: pointer.field.x + this.hold.x,
            y: pointer.field.y + this.hold.y,
        };
    }

    private sideUnder(pointer: FieldPointer) {
        const { step, zoom } = this.ports.field();
        const shown = shownBox(useRippleStore.getState(), step, zoom);
        const side =
            shown &&
            sideAt(
                shown.box,
                pointer.field,
                thresholdsFor(pointer.kind).shapeHandleReach / zoom,
            );
        return side ? { ...shown, side } : null;
    }

    private drawn(): RippleDrag {
        const points = [...this.points];
        // Also of a side pulled: it comes round some, so it circles them
        if (isLoop(points, this.ports.field().step))
            return { kind: "loop", points };
        return (
            this.pull ?? {
                kind: "box",
                box: boxBetween(points[0]!, points[points.length - 1]!),
            }
        );
    }

    private show(): void {
        showRipple({ drag: this.drawn() });
    }
}
