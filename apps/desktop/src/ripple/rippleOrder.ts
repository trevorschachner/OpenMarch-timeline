/**
 * The counts of an order drawn through performers (docs/timeline/ui.md UI-29), pure. The order itself
 * is Set order's (`pathways/orderSweep`).
 */
import type { RippleWindow } from "@/timeline/moveRipple";

/**
 * The count each of `order` leaves on when `hits`, the time in ms the pointer went through each, set
 * the pace: whole counts of `count` ms from the first of them, who leaves first. Those not passed
 * follow a count apart.
 */
export function drawnCounts(
    order: readonly number[],
    hits: ReadonlyMap<number, number>,
    count: number,
): Map<number, number> {
    const [began = 0] = hits.values();
    let last = -1;
    return new Map(
        order.map((id) => {
            const hit = hits.get(id);
            last =
                hit === undefined
                    ? last + 1
                    : Math.max(0, Math.round((hit - began) / count));
            return [id, last];
        }),
    );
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
