import type { XY } from "../types";
import { match, type PickBoard } from "./pickBoard";

/**
 * Picking who goes where by hand: the guess (09-who-goes-where.md, 2026-12-05). Once two marchers
 * in a row were clicked, the rest of the run is guessed and shown, for Tab to take whole. A guess
 * from where the clicked marchers start, nothing more: the session shows it and never stores it.
 * Pure: points and a board in, indices out.
 */

/** A step more than this many of the form's intervals is a jump (the next row), not the run going on */
const JUMP_INTERVALS = 1.5;

/**
 * The form's interval: the middle one of the distances from each start to its nearest neighbor.
 * 0 with fewer than two.
 */
export function formInterval(starts: readonly XY[]): number {
    if (starts.length < 2) return 0;
    const nearest = starts
        .map((p, i) => {
            let best = Infinity;
            starts.forEach((q, j) => {
                if (i !== j)
                    best = Math.min(best, Math.hypot(p.x - q.x, p.y - q.y));
            });
            return best;
        })
        .sort((a, b) => a - b);
    return nearest[Math.floor(nearest.length / 2)]!;
}

/**
 * Who a click is guessed for next, or null before two marchers were clicked in a row, with no
 * marked spot, or with nobody left.
 *
 * The run goes on from the last two clicked: one step past the last (the last, plus the last minus
 * the one before), or beside the last when that step is a jump much longer than `interval` (the
 * end of a row: the nearest carries on, not a point far off the form). The marcher not yet set by
 * hand nearest that point; of two equally near, the lower index.
 */
export function guessNext(
    board: PickBoard,
    starts: readonly XY[],
    interval: number,
): number | null {
    if (board.mark === null || board.clicks.length < 2) return null;
    const last = starts[board.clicks.at(-1)!];
    const before = starts[board.clicks.at(-2)!];
    if (!last || !before) return null;
    const step = { x: last.x - before.x, y: last.y - before.y };
    const aim =
        Math.hypot(step.x, step.y) > interval * JUMP_INTERVALS
            ? last
            : { x: last.x + step.x, y: last.y + step.y };
    const hand = new Set(board.hand);
    let best: number | null = null;
    let nearest = Infinity;
    starts.forEach((p, m) => {
        const slot = board.assignment[m];
        if (slot === undefined || hand.has(slot)) return;
        const d = Math.hypot(p.x - aim.x, p.y - aim.y);
        if (d < nearest - 1e-6) {
            nearest = d;
            best = m;
        }
    });
    return best;
}

/**
 * The rest of the run, were every guess taken: each marcher guessed with the spot it would take
 * (the mark as it goes on), in order, and the board they leave. No pairs with no guess.
 */
export function guessRun(
    board: PickBoard,
    starts: readonly XY[],
    spots: number,
    interval: number = formInterval(starts),
): { pairs: [marcher: number, slot: number][]; end: PickBoard } {
    const pairs: [number, number][] = [];
    let end = board;
    // Each guess sets one more spot by hand, so the spots bound the run
    for (let i = 0; i <= spots; i++) {
        const next = guessNext(end, starts, interval);
        if (next === null || end.mark === null) break;
        pairs.push([next, end.mark]);
        end = match(end, next, spots);
    }
    return { pairs, end };
}
