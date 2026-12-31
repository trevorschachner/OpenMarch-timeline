/**
 * The Ripple tool on the field (docs/timeline/ui.md UI-29): while it's on it takes every edit press.
 * What a drag draws is the way picked (`RippleWay`), wherever it starts: a box over performers, a
 * shape round them, or a ring that grows from where it was pressed and sends off whoever it reaches.
 * The order through them is Set order's gesture instead (`rippleSweep`). Pulling a side or corner of
 * the box or shape across them sends each one off as it hits them, and its knob turns it. A click
 * picks one, or on empty field everyone again. Mouse, finger and pen alike.
 */
import type {
    FieldCursor,
    FieldMode,
    FieldPointer,
} from "@/field/editor/fieldEditor";
import { thresholdsFor } from "@/field/editor/pointerThresholds";
import { RotationDrag } from "@/field/editor/transformGestures";
import { rolesOf } from "@/input/modifierRoles";
import {
    dropAt,
    editWindow,
    shownBox,
    showRipple,
    turnedTo,
    useRippleStore,
    type RippleDrag,
    type RipplePull,
    type ShownBox,
} from "./rippleStore";
import {
    acrossAt,
    boxBetween,
    pulledAt,
    RING_SIDE,
    sweepOf,
    knobOf,
    middleOf,
    reachedAt,
    sideAt,
    type BoxSide,
} from "./rippleBox";
import type { XY } from "./rippleLoop";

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
    /** Does what was drawn: selects, turns, or ripples */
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
/** How far the knob stands from the box, in pixels */
export const KNOB_PX = 30;

const NOTHING_HIT: ReadonlyMap<number, number> = new Map();

/** `pull` with its side at `p`, having hit whoever is that far across */
function pulledTo(pull: RipplePull, p: XY, now: number): RipplePull {
    const across = Math.min(
        pull.sweep.length,
        Math.max(0, pulledAt(pull.sweep, p)),
    );
    const hits = new Map<number, number>();
    for (const [id, stands] of pull.shape.at)
        if (across > 0 && reachedAt(pull.sweep, stands) <= across)
            hits.set(id, pull.hits.get(id) ?? now);
    return { ...pull, across, hits };
}

/** What a press took hold of, and does as it moves */
type Held =
    | {
          readonly kind: "pull";
          pull: RipplePull;
          /** From where the press took hold of the side to the side itself */
          readonly hold: XY;
          /** The press has gone far enough to tell that it pulls the side */
          pulls: boolean;
      }
    | {
          readonly kind: "turn";
          readonly from: ShownBox;
          readonly drag: RotationDrag;
          shape: ShownBox;
      };

export class RippleMode implements FieldMode {
    readonly ownsSelectionBox = true;
    readonly locksSelection = true;
    readonly blocksFieldMenu = true;
    readonly gesture = { kind: "ripple" as const, always: false };

    private points: XY[] = [];
    /** `null`: the press draws a box or a shape */
    private held: Held | null = null;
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
        if (useRippleStore.getState().way === "point") {
            this.held = this.dropped(pointer);
            return;
        }
        const under = this.under(pointer);
        if (!under) return;
        if (under.on === "knob")
            this.held = {
                kind: "turn",
                from: under.shape,
                shape: under.shape,
                drag: new RotationDrag(
                    middleOf(under.shape.box),
                    pointer.field,
                ),
            };
        else this.held = this.startPull(under.shape, under.side, pointer.field);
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
        else if (drag) this.ports.finish(drag);
    }

    cancel(): void {
        if (this.frame !== null) cancelAnimationFrame(this.frame);
        this.frame = null;
        this.points = [];
        this.held = null;
        showRipple({ drag: null });
    }

    cursorAt(pointer: FieldPointer): FieldCursor {
        const under = this.under(pointer);
        const hover =
            under?.on === "side"
                ? under.side
                : under?.on === "knob"
                  ? "knob"
                  : null;
        if (hover !== useRippleStore.getState().hover) showRipple({ hover });
        return hover ? "grab" : "crosshair";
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

    /** A ring from where the press is; `null` with nobody for it to send off */
    private dropped({ field: at, kind }: FieldPointer): Held | null {
        const { target } = useRippleStore.getState();
        const { zoom, countMs } = this.ports.field();
        const reach = thresholdsFor(kind).shapeHandleReach / zoom;
        const shape = target && dropAt(target, at, reach);
        if (!shape) return null;
        return {
            kind: "pull",
            pulls: true,
            hold: { x: 0, y: 0 },
            pull: {
                kind: "pull",
                shape,
                side: RING_SIDE,
                sweep: sweepOf(shape, RING_SIDE),
                across: 0,
                hits: NOTHING_HIT,
                countMs,
            },
        };
    }

    private startPull(shape: ShownBox, side: BoxSide, at: XY): Held {
        const sweep = sweepOf(shape, side);
        const past = acrossAt(sweep, at);
        return {
            kind: "pull",
            pulls: false,
            hold: { x: -sweep.along.x * past, y: -sweep.along.y * past },
            pull: {
                kind: "pull",
                shape,
                side,
                sweep,
                across: 0,
                hits: NOTHING_HIT,
                countMs: this.ports.field().countMs,
            },
        };
    }

    private goTo(pointer: FieldPointer): void {
        this.points.push(pointer.field);
        const { held } = this;
        if (held?.kind === "pull") this.pullTo(held, pointer.field);
        else if (held?.kind === "turn") {
            const { step, zoom } = this.ports.field();
            const degrees = held.drag.turnTo(
                pointer.field,
                rolesOf(pointer, "field"),
            );
            held.shape = turnedTo(
                held.from,
                (held.from.box.turn ?? 0) + (degrees * Math.PI) / 180,
                step,
                zoom,
            );
        }
    }

    /**
     * The press on a side is at `at` now. One that went along the side, not across, draws a new box or
     * shape from there.
     */
    private pullTo(held: Extract<Held, { kind: "pull" }>, at: XY): void {
        const to = { x: at.x + held.hold.x, y: at.y + held.hold.y };
        if (!held.pulls) {
            const from = this.points[0]!;
            const went = Math.hypot(at.x - from.x, at.y - from.y);
            if (went * this.ports.field().zoom < TOLD_PX) return;
            if (acrossAt(held.pull.sweep, to) < went * ACROSS) {
                this.held = null;
                return;
            }
            held.pulls = true;
        }
        const { center } = held.pull.shape;
        // Back where it was dropped it's put back, on top of someone too
        const back =
            center &&
            Math.hypot(to.x - center.x, to.y - center.y) *
                this.ports.field().zoom <
                TOLD_PX;
        held.pull = pulledTo(held.pull, back ? center : to, this.now());
    }

    /** The knob or side a press at `pointer` takes hold of */
    private under({ field: at, kind }: FieldPointer):
        | { readonly on: "knob"; readonly shape: ShownBox }
        | {
              readonly on: "side";
              readonly shape: ShownBox;
              readonly side: BoxSide;
          }
        | null {
        const { step, zoom } = this.ports.field();
        const reach = thresholdsFor(kind).shapeHandleReach / zoom;
        const shape = shownBox(useRippleStore.getState(), step, zoom);
        if (!shape) return null;
        const knob = knobOf(shape.box, KNOB_PX / zoom).at;
        if (Math.hypot(at.x - knob.x, at.y - knob.y) <= reach)
            return { on: "knob", shape };
        const side = sideAt(shape.box, at, reach);
        return side && { on: "side", shape, side };
    }

    /** What the press draws; `null` for a point with nobody to go from it */
    private drawn(): RippleDrag | null {
        const { held } = this;
        if (held?.kind === "turn") return { kind: "turn", shape: held.shape };
        const points = [...this.points];
        if (held) return held.pull;
        const { way } = useRippleStore.getState();
        if (way === "point") return null;
        return way === "shape"
            ? { kind: "loop", points }
            : {
                  kind: "box",
                  box: boxBetween(points[0]!, points[points.length - 1]!),
              };
    }

    private show(): void {
        showRipple({ drag: this.drawn() });
    }
}
