/**
 * Picking who goes where by hand: the board (09-who-goes-where.md, 2026-12-05). Everyone always
 * has a spot; By hand corrects the walks the chosen option drew. Who stands where, which spots
 * were set by hand, the marked spot and the run of marchers clicked, and how a click, a drag, a
 * slide and the arrows change them. Pure: indices in, indices out.
 */

export interface PickBoard {
    /** Each marcher's spot (slot), by marcher index; a spot nobody holds is a hole */
    readonly assignment: readonly number[];
    /** The spots set by hand this session, lowest first */
    readonly hand: readonly number[];
    /** The marked spot, which the next marcher clicked takes; null with none */
    readonly mark: number | null;
    /** The way the mark goes on after a match: up the spots (1) or down (-1) */
    readonly dir: 1 | -1;
    /** The marchers clicked one after another, without a drag between: the run the guess reads */
    readonly clicks: readonly number[];
}

/** A board as picking starts, or after an option laid everyone out again: the mark on the first spot */
export const freshBoard = (
    assignment: readonly number[],
    spots: number,
): PickBoard => ({
    assignment,
    hand: [],
    mark: spots > 0 ? 0 : null,
    dir: 1,
    clicks: [],
});

const sorted = (slots: Iterable<number>): number[] =>
    [...new Set(slots)].sort((a, b) => a - b);

/**
 * `marcher` takes `slot`: whoever stood there takes the marcher's old spot, which is no longer by
 * hand; `slot` is. On the spot they already hold, it's only marked by hand.
 */
export function trade(
    board: PickBoard,
    marcher: number,
    slot: number,
): PickBoard {
    const from = board.assignment[marcher];
    if (from === undefined) return board;
    if (from === slot)
        return board.hand.includes(slot)
            ? board
            : { ...board, hand: sorted([...board.hand, slot]) };
    const other = board.assignment.indexOf(slot);
    const assignment = [...board.assignment];
    assignment[marcher] = slot;
    if (other >= 0) assignment[other] = from;
    return {
        ...board,
        assignment,
        hand: sorted([...board.hand.filter((s) => s !== from), slot]),
    };
}

/**
 * `marcher` takes `slot` and everyone between slides over one spot towards the one left, by slot
 * index, keeping their by-hand marks (a hole between slides with them). `slot` is set by hand.
 */
export function slide(
    board: PickBoard,
    marcher: number,
    slot: number,
    spots: number,
): PickBoard {
    const from = board.assignment[marcher];
    if (from === undefined || from < 0 || from === slot) return board;
    if (slot < 0 || slot >= spots) return board;
    const who = Array.from({ length: spots }, () => -1);
    board.assignment.forEach((s, m) => {
        if (s >= 0 && s < spots) who[s] = m;
    });
    const hand = new Set(board.hand);
    const step = from < slot ? 1 : -1;
    for (let i = from; i !== slot; i += step) {
        who[i] = who[i + step]!;
        if (hand.has(i + step)) hand.add(i);
        else hand.delete(i);
    }
    who[slot] = marcher;
    hand.add(slot);
    const assignment = [...board.assignment];
    who.forEach((m, s) => {
        if (m >= 0) assignment[m] = s;
    });
    return { ...board, assignment, hand: sorted(hand) };
}

/**
 * The mark moved on after a match: the next spot not set by hand the way it was going, else the
 * first such spot, else none
 */
export function advance(board: PickBoard, spots: number): PickBoard {
    const hand = new Set(board.hand);
    if (board.mark !== null)
        for (
            let s = board.mark + board.dir;
            s >= 0 && s < spots;
            s += board.dir
        )
            if (!hand.has(s)) return { ...board, mark: s };
    for (let s = 0; s < spots; s++)
        if (!hand.has(s)) return { ...board, mark: s };
    return { ...board, mark: null };
}

/** A click on `marcher`: they take the marked spot, join the run, and the mark goes on */
export function match(
    board: PickBoard,
    marcher: number,
    spots: number,
): PickBoard {
    if (board.mark === null || board.assignment[marcher] === undefined)
        return board;
    const traded = trade(board, marcher, board.mark);
    return advance({ ...traded, clicks: [...board.clicks, marcher] }, spots);
}

/**
 * `marcher` dragged onto `slot`: they trade with whoever was there, or with `sliding` everyone
 * between slides over. The run of clicks ends, and a mark left on a spot now set by hand (or no
 * mark) goes on. Unchanged on the spot they already hold.
 */
export function drop(
    board: PickBoard,
    marcher: number,
    slot: number,
    sliding: boolean,
    spots: number,
): PickBoard {
    const from = board.assignment[marcher];
    if (from === undefined || from === slot || slot < 0 || slot >= spots)
        return board;
    const moved = sliding
        ? slide(board, marcher, slot, spots)
        : trade(board, marcher, slot);
    const next = { ...moved, clicks: [] };
    return next.mark === null || next.hand.includes(next.mark)
        ? advance(next, spots)
        : next;
}

/** The mark put on `slot` (a click on the spot), going on the way it was moved */
export function markAt(board: PickBoard, slot: number): PickBoard {
    if (slot === board.mark) return board;
    return {
        ...board,
        mark: slot,
        dir: board.mark === null || slot > board.mark ? 1 : -1,
    };
}

/** The arrows: the mark one spot up or down the shape, and going that way from now on */
export function stepMark(
    board: PickBoard,
    dir: 1 | -1,
    spots: number,
): PickBoard {
    const to =
        board.mark === null ? (dir > 0 ? 0 : spots - 1) : board.mark + dir;
    return to >= 0 && to < spots
        ? { ...board, mark: to, dir }
        : { ...board, dir };
}

/** The marchers standing on another spot in `after` than in `before`, each with their new spot */
export function changedPairs(
    before: readonly number[],
    after: readonly number[],
): [marcher: number, slot: number][] {
    return after.flatMap((slot, m) =>
        slot !== before[m] ? [[m, slot] as [number, number]] : [],
    );
}
