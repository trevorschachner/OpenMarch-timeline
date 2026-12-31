/** A ripple's order turned round (docs/timeline/ui.md UI-29), pure. */
import { onTick, type RippleWindow } from "@/timeline/moveRipple";

/** `windows` turned round: the last to leave goes first, and everyone moves as long as they did */
export function reversedWindows(
    windows: ReadonlyMap<number, RippleWindow>,
): Map<number, RippleWindow> {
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
