/**
 * Set order on the field (pathways step 4g, DL-27): while it's on, it takes every edit press. A
 * drag through the selected marchers picks each the pointer passes, in that order, and its release
 * keeps the order. With a mouse, a click on a marcher picks them and then the sweep follows the
 * pointer with no button held (fork #1189): moving over the others picks them, and the next click
 * keeps the order. A finger or pen, which has no hover, picks one marcher per tap instead, and the
 * mode stays on for the next, until every one is picked or Done. A drag that passes no one leaves
 * it on too. Nothing selects, moves or opens a menu.
 *
 * Ripple's Order is the same gesture on a sweep of its own (`SweepPorts`, UI-29).
 *
 * The picks are worked out once a frame from the pointer's moves since the last frame, so a fast
 * drag still passes everyone between, and the line redraws at most once a frame.
 */
import type {
    FieldCursor,
    FieldMode,
    FieldPointer,
} from "@/field/editor/fieldEditor";
import { useFieldViewStore } from "@/field/three/fieldView";
import { currentShapeField } from "@/shapes/field/shapeField";
import {
    idsToSweep,
    updateOrderSweep,
    useMarcherOrderStore,
    type OrderSweep,
    type SweepChange,
} from "./marcherOrderStore";
import { sweepThrough, sweepTolerance, type XY } from "./orderSweep";

/** The sweep the gesture draws, and what its end does */
export interface SweepPorts {
    readonly sweep: () => OrderSweep | null;
    readonly update: (change: SweepChange) => void;
    /** It has picked: kept (the caller writes it) */
    readonly finish: () => void;
    /** Takes the field's presses; absent: while there is a sweep */
    readonly claims?: () => boolean;
    /** A press began */
    readonly began?: () => void;
    /** Settles once the sweep a quick press came before is there, or won't be */
    readonly read?: () => Promise<unknown>;
    /** A click passed no one, with nobody picked yet */
    readonly missed?: (at: XY) => void;
}

/** Set order's own sweep */
export const setOrderPorts = (finish: () => void): SweepPorts => ({
    sweep: () => useMarcherOrderStore.getState().sweep,
    update: updateOrderSweep,
    finish,
});

export class OrderSweepMode implements FieldMode {
    readonly ownsSelectionBox = true;
    readonly locksSelection = true;
    readonly blocksFieldMenu = true;
    readonly gesture = { kind: "order" as const, always: false };

    /** Where the pointer was when picks were last worked out */
    private last: XY | null = null;
    /** How many were picked when the press went down */
    private pickedAtPress = 0;
    /** The pointer's moves since then, worked out on the next frame */
    private pending: XY[] = [];
    private frame: number | null = null;
    /** The press is the click that ends a sweep following the pointer: its release keeps it */
    private ending = false;
    /** How many presses there were, to tell the last from one before it */
    private presses = 0;

    constructor(private readonly ports: SweepPorts) {}

    claims(): boolean {
        return this.ports.claims?.() ?? this.ports.sweep() !== null;
    }

    press(pointer: FieldPointer): void {
        this.presses++;
        this.ports.began?.();
        const sweep = this.ports.sweep();
        // Following the pointer: this click ends it, picking any it passed on the way here
        if (sweep?.following) {
            this.ending = true;
            this.moveTo(pointer.field);
            this.flush();
            return;
        }
        this.pickedAtPress = sweep?.picked.length ?? 0;
        this.last = pointer.field;
        this.pending = [];
        this.pick(pointer.field, pointer.field);
    }

    move(pointer: FieldPointer): void {
        this.moveTo(pointer.field);
    }

    /** The pointer's next place, held or following: worked out on the next frame */
    private moveTo(to: XY): void {
        if (!this.last) return;
        this.pending.push(to);
        if (typeof requestAnimationFrame !== "function") {
            this.flush();
            return;
        }
        this.frame ??= requestAnimationFrame(() => {
            this.frame = null;
            this.flush();
        });
    }

    release(
        pointer: FieldPointer,
        click: { double: boolean; ownFirst: boolean } | null,
    ): void {
        if (this.ending) {
            this.ending = false;
            this.last = null;
            this.ports.update({ pointer: null, following: false });
            if (this.ports.sweep()) this.ports.finish();
            return;
        }
        if (this.last) this.pending.push(pointer.field);
        this.flush();
        const sweep = this.ports.sweep();
        if (!sweep) {
            this.releaseOnceRead(pointer, click);
            return;
        }
        // A mouse's click that picked someone: the sweep follows the pointer from here, no button
        // held, till the next click (fork #1189). A finger or pen has no hover: one per tap
        if (
            click !== null &&
            pointer.kind === "mouse" &&
            sweep.picked.length > this.pickedAtPress &&
            sweep.picked.length < idsToSweep(sweep).length
        ) {
            this.last = pointer.field;
            this.ports.update({ pointer: pointer.field, following: true });
            return;
        }
        this.last = null;
        this.ports.update({ pointer: null });
        // A drag that picked someone keeps the order at its release; clicks, and a drag that
        // picked no one, go on until everyone is picked
        const dragPicked =
            click === null && sweep.picked.length > this.pickedAtPress;
        if (dragPicked || sweep.picked.length === idsToSweep(sweep).length)
            this.ports.finish();
        else if (click !== null && sweep.picked.length === 0)
            this.ports.missed?.(pointer.field);
    }

    /** The press ended before its sweep was there: it ends once it is, unless another came first */
    private releaseOnceRead(
        ...release: Parameters<OrderSweepMode["release"]>
    ): void {
        const press = this.presses;
        void this.ports.read?.().then(() => {
            if (press === this.presses && this.ports.sweep())
                this.release(...release);
        });
    }

    cancel(): void {
        this.presses++;
        this.dropFrame();
        this.last = null;
        this.pending = [];
        this.ending = false;
        this.ports.update({ pointer: null, following: false });
    }

    /** With no button held: following the pointer, it sweeps on from where it was */
    cursorAt(pointer: FieldPointer): FieldCursor {
        const sweep = this.ports.sweep();
        if (sweep?.following) {
            // Back on the field after leaving it: on from here, picking no one across the gap
            if (!this.last) {
                this.last = pointer.field;
                this.pick(pointer.field, pointer.field);
            } else this.moveTo(pointer.field);
        }
        return "crosshair";
    }

    /** The pointer left the field: the line stops at the last one picked till it comes back */
    leave(): void {
        if (!this.ports.sweep()?.following) return;
        this.flush();
        this.last = null;
        this.ports.update({ pointer: null });
    }

    drawing(): null {
        return null;
    }

    subscribe(): () => void {
        return () => {};
    }

    /** A click on empty field changes nothing while it's on */
    takeClick(): boolean {
        return true;
    }

    /** Works out the picks for the moves since the last frame */
    private flush(): void {
        this.dropFrame();
        // Not read yet: what was passed meanwhile counts once it is
        if (!this.ports.sweep()) return;
        const moves = this.pending;
        this.pending = [];
        let from = this.last;
        if (!from || moves.length === 0) return;
        for (const to of moves) {
            this.pick(from, to);
            from = to;
        }
        this.last = from;
    }

    private dropFrame(): void {
        if (this.frame !== null && typeof cancelAnimationFrame === "function")
            cancelAnimationFrame(this.frame);
        this.frame = null;
    }

    /** Picks those the way `from`→`to` passes, and puts the line's end at `to` */
    private pick(from: XY, to: XY): void {
        const sweep = this.ports.sweep();
        if (!sweep) return;
        const tolerance = toleranceNow();
        // The one just taken back waits till the pointer has been out of their reach
        const resting =
            sweep.unpicked !== null &&
            within(sweep.at.get(sweep.unpicked), from, tolerance);
        const through = (picked: readonly number[]) =>
            sweepThrough({
                picked: resting ? [...picked, sweep.unpicked!] : picked,
                from,
                to,
                candidates: standing(sweep, picked),
                tolerance,
            }).filter((id) => !resting || id !== sweep.unpicked);
        let picked = through(sweep.picked);
        // Who it may go through hangs on who is first
        if (sweep.among && sweep.picked.length === 0 && picked.length > 1)
            picked = through(picked.slice(0, 1));
        const left =
            sweep.unpicked !== null &&
            !within(sweep.at.get(sweep.unpicked), to, tolerance);
        this.ports.update({
            pointer: to,
            ...(picked.length !== sweep.picked.length
                ? { picked, when: whenPicked(sweep, picked) }
                : {}),
            ...(left ? { unpicked: null } : {}),
        });
    }
}

/** Where those it can go through stand, once `picked` are */
const standing = (
    sweep: OrderSweep,
    picked: readonly number[],
): ReadonlyMap<number, XY> =>
    sweep.among && picked.length > 0
        ? new Map(
              idsToSweep({ ...sweep, picked }).flatMap((id) => {
                  const p = sweep.at.get(id);
                  return p ? [[id, p] as const] : [];
              }),
          )
        : sweep.at;

/** When each of `picked` was, those new to `sweep` now */
function whenPicked(
    sweep: OrderSweep,
    picked: readonly number[],
): ReadonlyMap<number, number> {
    const had = new Set(sweep.picked);
    const now = performance.now();
    return new Map(
        picked.map((id) => [
            id,
            had.has(id) ? (sweep.when?.get(id) ?? now) : now,
        ]),
    );
}

/** Whether `p` is within `tolerance` of `at` */
const within = (at: XY | undefined, p: XY, tolerance: number): boolean =>
    at !== undefined && Math.hypot(at.x - p.x, at.y - p.y) <= tolerance;

/** Half a step, or a few pixels on screen when zoomed out */
function toleranceNow(): number {
    const step = currentShapeField()?.fieldProperties.pixelsPerStep ?? 12;
    return sweepTolerance(step, useFieldViewStore.getState().zoom);
}
