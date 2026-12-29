/**
 * The order a ripple goes in, drawn through its performers (docs/timeline/ui.md UI-29) with Set
 * order's gesture (`pathways/orderSweep`), pure. A ripple is one line through everyone in it, first to
 * leave first, and "at a time" cuts that line into groups.
 */
import type { RippleWindow } from "@/timeline/moveRipple";

/**
 * The order once the pointer went through `picked`. An order only suggested starts over at the first
 * of them. One that's `kept` is taken up there: everyone ahead of the first stays ahead. Those not
 * passed follow in the order they had.
 */
export function drawnThrough(
    order: readonly number[],
    picked: readonly number[],
    kept: boolean,
): number[] {
    const passed = new Set(picked);
    const from = kept ? order.indexOf(picked[0]!) : 0;
    const ahead = order
        .slice(0, Math.max(0, from))
        .filter((id) => !passed.has(id));
    const placed = new Set([...ahead, ...picked]);
    return [...ahead, ...picked, ...order.filter((id) => !placed.has(id))];
}

/**
 * The count each of `order` leaves on when `hits`, the time in ms the pointer went through each, set
 * the pace: whole counts of `count` ms from the first of them, who keeps the count they had
 * (`before`; none: 0). Anyone ahead keeps theirs too, and those not passed follow a count apart.
 */
export function drawnCounts(
    order: readonly number[],
    hits: ReadonlyMap<number, number>,
    count: number,
    before: ReadonlyMap<number, number>,
): Map<number, number> {
    const [first] = hits.keys();
    const base = before.get(first!) ?? 0;
    const began = hits.get(first!)!;
    const out = new Map<number, number>();
    let last = base;
    let reached = false;
    for (const id of order) {
        const hit = hits.get(id);
        reached ||= hit !== undefined;
        if (!reached) out.set(id, before.get(id) ?? 0);
        else {
            last =
                hit === undefined
                    ? last + 1
                    : base + Math.max(0, Math.round((hit - began) / count));
            out.set(id, last);
        }
    }
    return out;
}

/** `windows` turned round: the last to leave goes first, and everyone moves as long as they did */
export function reversedWindows(
    windows: ReadonlyMap<number, RippleWindow>,
): Map<number, RippleWindow> {
    const starts = [...windows.values()].map((w) => w.start);
    const ends = Math.min(...starts) + Math.max(...starts);
    return new Map(
        [...windows].map(([id, { start, end }]) => [
            id,
            { start: ends - start, end: ends - start + (end - start) },
        ]),
    );
}
