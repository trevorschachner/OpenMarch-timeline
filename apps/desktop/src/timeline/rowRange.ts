/** A half-open range of beats, `[start, end)`. */
interface Range {
    readonly start: number;
    readonly end: number;
}

/** The counts one performer walks a move over, as the range rules below read them. */
export interface TimedRow extends Range {
    /** The row walks its whole path in its own counts (spec R-5′), as in a ripple */
    readonly whole?: boolean;
}

/**
 * Where a row goes when its move's range goes from `from` to `to` (spec R-E1). A row on its own
 * counts (R-5′) follows both edges: dragging a ripple's start sends everyone off that much sooner
 * or later, dragging its end does the same to when they arrive, and the counts between one
 * performer and the next stay. Any other row follows only the edges it reaches. The result may be
 * empty, or outside `to`: the caller refuses that first (`timelineResizeLimits`, a merge's fit).
 */
export function rowInNewRange(row: TimedRow, from: Range, to: Range): Range {
    if (row.whole)
        return {
            start: row.start + to.start - from.start,
            end: row.end + to.end - from.end,
        };
    return {
        start: row.start === from.start ? to.start : row.start,
        end: row.end === from.end ? to.end : row.end,
    };
}
