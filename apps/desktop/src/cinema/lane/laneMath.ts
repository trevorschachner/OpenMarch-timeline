/**
 * The Camera lane's geometry (Cinematics workspace): shots as blocks on the timeline's beat axis,
 * where a dragged cut may go, and where a dropped preset lands. Pure, so the lane only draws.
 *
 * Positions are whole beats on the lane's axis (the timeline's view beats: x = beat × pixels per
 * beat). A shot starts on the click of its count and lasts until the next shot (ADR 0015).
 */

/** A stored shot placed on the lane's axis. */
export interface LaneShot {
    id: number;
    /** The beat it starts on, or undefined when its beat is no longer in the show */
    beat: number | undefined;
}

/** A shot as the lane draws it: from its start to the next shot's, or the end of the lane. */
export interface LaneBlock {
    shotId: number;
    start: number;
    end: number;
    /**
     * Older shots on the same count, which this one plays over (latest wins). The lane flags
     * the block so they can be found and removed.
     */
    hiddenShotIds: number[];
}

/**
 * The blocks, in order. Of several shots on one count the newest (highest id) is the block, as
 * the Director plays it. A shot whose beat is gone, or at or past `endBeat`, is not drawn.
 */
export function laneBlocks(
    shots: readonly LaneShot[],
    endBeat: number,
): LaneBlock[] {
    const placed = shots
        .filter(
            (shot): shot is { id: number; beat: number } =>
                shot.beat !== undefined &&
                shot.beat >= 0 &&
                shot.beat < endBeat,
        )
        .sort((a, b) => a.beat - b.beat || a.id - b.id);
    const blocks: LaneBlock[] = [];
    for (const shot of placed) {
        const last = blocks[blocks.length - 1];
        if (last && last.start === shot.beat) {
            last.hiddenShotIds.push(last.shotId);
            last.shotId = shot.id;
            continue;
        }
        if (last) last.end = shot.beat;
        blocks.push({
            shotId: shot.id,
            start: shot.beat,
            end: endBeat,
            hiddenShotIds: [],
        });
    }
    return blocks;
}

const clamp = (value: number, min: number, max: number) =>
    Math.min(Math.max(value, min), max);

/**
 * The count under lane x, in pixels from the lane's left edge: the nearest count's click, kept on
 * the lane. A shot can't start at the end line, so the last count is the last place.
 */
export function snapBeat(
    x: number,
    pixelsPerBeat: number,
    endBeat: number,
): number {
    if (!(pixelsPerBeat > 0) || endBeat <= 0 || !Number.isFinite(x)) return 0;
    return clamp(Math.round(x / pixelsPerBeat), 0, endBeat - 1);
}

/**
 * Where block `index`'s start may be dragged: at least a count after the shot before it starts
 * and a count before the next one does, so a cut never passes or lands on its neighbor. The first
 * shot's start may go back to the first count.
 */
export function cutLimits(
    blocks: readonly LaneBlock[],
    index: number,
): { min: number; max: number } {
    const block = blocks[index]!;
    const previous = blocks[index - 1];
    return {
        min: previous ? previous.start + 1 : 0,
        max: Math.max(block.start, block.end - 1),
    };
}

/** Block `index`'s start dragged toward `toBeat`: the nearest count it may go to. */
export function dragCut(
    blocks: readonly LaneBlock[],
    index: number,
    toBeat: number,
): number {
    const { min, max } = cutLimits(blocks, index);
    return clamp(Math.round(toBeat), min, max);
}

/** The blocks as they would be with block `index` starting at `beat` (a drag's preview). */
export function withCutAt(
    blocks: readonly LaneBlock[],
    index: number,
    beat: number,
): LaneBlock[] {
    return blocks.map((block, i) =>
        i === index
            ? { ...block, start: beat }
            : i === index - 1
              ? { ...block, end: beat }
              : block,
    );
}

/**
 * What putting a shot on `beat` does: a count that already starts a shot has that shot replaced
 * (never a second shot on one count); any other count gets a new shot.
 */
export function insertTarget(
    blocks: readonly LaneBlock[],
    beat: number,
): { replace: number } | { at: number } {
    const taken = blocks.find((block) => block.start === beat);
    return taken ? { replace: taken.shotId } : { at: beat };
}

/** The block playing at `beat`: the last one that has started. Before the first shot, the first. */
export function blockAt(
    blocks: readonly LaneBlock[],
    beat: number,
): LaneBlock | undefined {
    let found = blocks[0];
    for (const block of blocks) {
        if (block.start > beat) break;
        found = block;
    }
    return found;
}

/**
 * How many beats of a block its transition's wedge covers: none for a cut, otherwise the
 * transition's length, never more than the block.
 */
export function wedgeBeats(
    transition: string,
    lengthBeats: number,
    block: Pick<LaneBlock, "start" | "end">,
): number {
    if (transition === "cut" || !(lengthBeats > 0)) return 0;
    return Math.min(lengthBeats, block.end - block.start);
}
