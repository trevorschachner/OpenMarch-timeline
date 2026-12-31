/** A ripple's order turned round (docs/timeline/ui.md UI-29), pure. */
import {
    onTick,
    turnOf,
    type AtOnce,
    type RippleWindow,
} from "@/timeline/moveRipple";

/**
 * `windows` turned round: the last to leave goes first, and everyone moves as long as they did. With
 * something they all do `atOnce`, those who go last trade counts with those who go first.
 */
export function reversedWindows(
    windows: ReadonlyMap<number, RippleWindow>,
    atOnce?: AtOnce,
): Map<number, RippleWindow> {
    if (atOnce) {
        const turns = new Map(
            [...windows.values()]
                .sort((a, b) => turnOf(a, atOnce) - turnOf(b, atOnce))
                .map((w) => [turnOf(w, atOnce), w]),
        );
        const order = [...turns.keys()];
        const back = [...turns.values()].reverse();
        return new Map(
            [...windows].map(([id, w]) => [
                id,
                back[order.indexOf(turnOf(w, atOnce))]!,
            ]),
        );
    }
    const starts = [...windows.values()].map((w) => w.start);
    const ends = Math.min(...starts) + Math.max(...starts);
    return new Map(
        [...windows].map(([id, { start, end }]) => [
            id,
            {
                start: onTick(ends - start),
                end: onTick(ends - 2 * start + end),
            },
        ]),
    );
}
