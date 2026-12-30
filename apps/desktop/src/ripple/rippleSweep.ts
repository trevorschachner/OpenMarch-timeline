/**
 * Ripple's Order (docs/timeline/ui.md UI-29) is Set order's sweep: the same gesture (`OrderSweepMode`),
 * the same line on the field (`MarcherOrderOverlay`) and the same place for those skipped
 * (`orderAfterSweep`). What differs is here: who it may go through, and that its end sends them off in
 * that order rather than having them remember it.
 */
import {
    withoutLastPick,
    type OrderSweep,
    type SweepChange,
} from "@/pathways/marcherOrderStore";
import type { SweepPorts } from "@/pathways/orderSweepMode";
import {
    pickNobody,
    rippleByThread,
    shownThread,
    stopRipplePlayback,
} from "./rippleCommands";
import {
    editWindow,
    rippleSweepBegun,
    rippleTargetRead,
    showRipple,
    threadAbout,
    useRippleStore,
    type RippleThread,
} from "./rippleStore";

const NOBODY: ReadonlyMap<number, number> = new Map();

/** Opens the sweep while orders are drawn, keeps it to the show as it is read, or puts it away */
export function syncRippleSweep(): void {
    const { on, way, target, sweep } = useRippleStore.getState();
    if (!on || way !== "order" || !target) {
        if (sweep) showRipple({ sweep: null });
        return;
    }
    const shown = shownThread();
    const now = {
        ids: [...target.at.keys()],
        at: target.at,
        beat: target.box.start,
        before: shown?.order ?? null,
        beforeGuessed: shown?.suggested ?? false,
        among: (first: number) => threadAbout(target, first).ids,
    };
    // The show is read again as a press stops what plays: what is picked so far stays
    const going = sweep?.beat === now.beat ? sweep : null;
    showRipple({
        sweep: {
            picked: [],
            when: NOBODY,
            pointer: null,
            following: false,
            unpicked: null,
            ...going,
            ...now,
        },
    });
}

/** Picks, the pointer and whether it follows the pointer, as the sweep goes */
export function updateRippleSweep(change: SweepChange): void {
    const { sweep } = useRippleStore.getState();
    if (sweep) showRipple({ sweep: { ...sweep, ...change } });
}

/** How often picks were let go of: a gesture begun before the last time is over */
let dropped = 0;

/** Lets go of what is picked. False when nothing was */
export function dropRippleSweep(): boolean {
    if (!rippleSweepBegun()) return false;
    dropped++;
    showRipple({ sweep: null });
    syncRippleSweep();
    return true;
}

/** Backspace takes back the last pick. False when nothing was picked */
export function unpickLastInRippleSweep(): boolean {
    const { sweep } = useRippleStore.getState();
    const back = sweep && withoutLastPick(sweep);
    if (!back) return false;
    showRipple({ sweep: back });
    return true;
}

/** The order drawn so far, and the pace it was drawn at; `null` with nobody picked */
export function threadOf(
    sweep: OrderSweep | null,
    { hand, countMs }: { readonly hand: boolean; readonly countMs: number },
): RippleThread | null {
    if (!sweep || sweep.picked.length === 0) return null;
    return {
        hits: new Map(sweep.picked.map((id) => [id, sweep.when?.get(id) ?? 0])),
        hand,
        countMs,
    };
}

/** Ends the sweep: they ripple in the order picked. One alone is no order, and nothing happens */
export async function keepRippleSweep(
    countMs: number,
    select: (ids: readonly number[]) => void,
): Promise<void> {
    const { sweep, hand } = useRippleStore.getState();
    const thread = threadOf(sweep, { hand, countMs });
    dropRippleSweep();
    if (thread) await rippleByThread(thread, select);
}

/** Set order's gesture on Ripple's sweep */
export function rippleSweepPorts({
    countMs,
    select,
}: {
    readonly countMs: () => number;
    readonly select: (ids: readonly number[]) => void;
}): SweepPorts {
    const moment = () => `${editWindow()} ${dropped}`;
    let begun = moment();
    return {
        // Gone to another page since the press, it was drawn over where they stood on this one; and
        // with its picks let go of, what is left of the gesture picks nobody
        sweep: () =>
            begun === moment() ? useRippleStore.getState().sweep : null,
        update: updateRippleSweep,
        finish: () => void keepRippleSweep(countMs(), select),
        claims: () => useRippleStore.getState().on,
        began: () => {
            begun = moment();
            // What plays stops, so it's drawn over performers standing still
            stopRipplePlayback();
        },
        read: () => rippleTargetRead().then(syncRippleSweep),
        missed: () => void pickNobody(select),
    };
}
