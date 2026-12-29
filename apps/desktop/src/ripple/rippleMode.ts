/**
 * The Ripple tool on the field (docs/timeline/ui.md UI-29): while it's on it takes every edit press.
 * What a drag draws is the way picked (`RippleWay`), wherever it starts: a box over performers, a shape
 * round them, or the order through them, as Set order does. Pulling a side or corner of the box or
 * shape across them sends each one off as it hits them, and its knob turns it. A click picks one, or
 * on empty field everyone again. Mouse, finger and pen alike.
 */
import type {
    FieldCursor,
    FieldMode,
    FieldPointer,
} from "@/field/editor/fieldEditor";
import { thresholdsFor } from "@/field/editor/pointerThresholds";
import { RotationDrag } from "@/field/editor/transformGestures";
import { rolesOf } from "@/input/modifierRoles";
import { sweepThrough } from "@/pathways/orderSweep";
import {
    editWindow,
    shownBox,
    showRipple,
    threadAbout,
    turnedTo,
    useRippleStore,
    type RippleDrag,
    type RipplePull,
    type RippleThread,
    type ShownBox,
} from "./rippleStore";
import {
    acrossAt,
    boxBetween,
    knobOf,
    middleOf,
    reachedAt,
    sideAt,
    sweepFrom,
    type BoxSide,
} from "./rippleBox";
import { nearestTo, type XY } from "./rippleLoop";

/** The field a drag is drawn on */
export interface RippleField {
    /** A step, in field units */
    readonly step: number;
    /** Screen pixels to a field unit */
    readonly zoom: number;
    /** How long a count lasts on the page, in ms */
    readonly countMs: number;
    /** How near the order drawn passes a performer to go through them, in field units */
    readonly reach: number;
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
    const at = Math.min(
        pull.sweep.length,
        Math.max(0, acrossAt(pull.sweep, p)),
    );
    // By hand it only goes on: who has left has left
    const across = pull.hand ? Math.max(pull.across, at) : at;
    const hits = new Map<number, number>();
    for (const [id, stands] of pull.shape.at)
        if (across > 0 && reachedAt(pull.sweep, stands) <= across)
            hits.set(id, pull.hits.get(id) ?? now);
    return { ...pull, across, hits, moved: now };
}

/** `hits` with whoever a move `from`→`to` passes, hit `now` */
function goneThrough(
    hits: ReadonlyMap<number, number>,
    [from, to]: readonly [XY, XY],
    candidates: ReadonlyMap<number, XY>,
    tolerance: number,
    now: number,
): ReadonlyMap<number, number> {
    const picked = sweepThrough({
        picked: [...hits.keys()],
        from,
        to,
        candidates,
        tolerance,
    });
    return new Map(picked.map((id) => [id, hits.get(id) ?? now]));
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
      }
    | {
          readonly kind: "thread";
          thread: RippleThread;
          /** Who it can go through, where they stand; `null` until it reaches the first of them */
          through: ReadonlyMap<number, XY> | null;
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
        if (useRippleStore.getState().way === "order") {
            this.held = this.startThread(pointer);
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
        else this.ports.finish(drag);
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
        if (hover) return "grab";
        return useRippleStore.getState().way === "order" &&
            this.performerAt(pointer) !== null
            ? "pointer"
            : "crosshair";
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

    /** An order from `pointer` on: it starts at the first performer it reaches */
    private startThread(pointer: FieldPointer): Held {
        const held: Extract<Held, { kind: "thread" }> = {
            kind: "thread",
            thread: {
                kind: "thread",
                hits: NOTHING_HIT,
                pointer: pointer.field,
                hand: useRippleStore.getState().hand,
                countMs: this.ports.field().countMs,
            },
            through: null,
        };
        this.threadTo(held, pointer.field, pointer);
        return held;
    }

    private startPull(shape: ShownBox, side: BoxSide, at: XY): Held {
        const sweep = sweepFrom(shape.box, side, shape.outline);
        const past = acrossAt(sweep, at);
        const began = this.now();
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
                began,
                moved: began,
                hand: useRippleStore.getState().hand,
                countMs: this.ports.field().countMs,
            },
        };
    }

    private goTo(pointer: FieldPointer): void {
        const last = this.points[this.points.length - 1]!;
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
        } else if (held) this.threadTo(held, last, pointer);
    }

    /** The order goes on from `from` to where `pointer` is, through whoever that passes */
    private threadTo(
        held: Extract<Held, { kind: "thread" }>,
        from: XY,
        pointer: FieldPointer,
    ): void {
        const to = pointer.field;
        const { reach } = this.ports.field();
        const { target } = useRippleStore.getState();
        const now = this.now();
        let hits = held.thread.hits;
        if (!held.through && target) {
            // Who the page has may only be read once a quick drag is under way, so all of it counts
            const first =
                this.passed(target.at, reach) ??
                (this.points.length === 1 ? this.performerAt(pointer) : null);
            if (first !== null) {
                const { ids } = threadAbout(target, first);
                held.through = new Map(
                    ids.flatMap((id) => {
                        const p = target.at.get(id);
                        return p ? [[id, p] as const] : [];
                    }),
                );
                hits = new Map([[first, now]]);
                for (let i = 1; i < this.points.length - 1; i++)
                    hits = goneThrough(
                        hits,
                        [this.points[i - 1]!, this.points[i]!],
                        held.through,
                        reach,
                        now,
                    );
            }
        }
        if (held.through)
            hits = goneThrough(hits, [from, to], held.through, reach, now);
        held.thread = { ...held.thread, pointer: to, hits };
    }

    /** The first of those standing `at` that the drag so far has gone through */
    private passed(at: ReadonlyMap<number, XY>, reach: number): number | null {
        let hits = NOTHING_HIT;
        this.points.forEach((p, i) => {
            if (hits.size === 0)
                hits = goneThrough(
                    hits,
                    [this.points[Math.max(0, i - 1)]!, p],
                    at,
                    reach,
                    0,
                );
        });
        return [...hits.keys()][0] ?? null;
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
        held.pull = pulledTo(held.pull, to, this.now());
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

    private performerAt({ field, kind }: FieldPointer): number | null {
        const { zoom, reach } = this.ports.field();
        return nearestTo(
            field,
            useRippleStore.getState().target?.at ?? new Map(),
            Math.max(reach, thresholdsFor(kind).hitRadius / zoom),
        );
    }

    private drawn(): RippleDrag {
        const { held } = this;
        if (held?.kind === "thread") return held.thread;
        if (held?.kind === "turn") return { kind: "turn", shape: held.shape };
        const points = [...this.points];
        if (held) return held.pull;
        return useRippleStore.getState().way === "shape"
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
