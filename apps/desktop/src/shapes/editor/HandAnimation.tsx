import { useMemo } from "react";
import { rgbaToString } from "@openmarch/core";
import { SELECTION_COLOR } from "@/field/three/selectionRing";
import type { XY } from "../types";
import { freshBoard, match } from "../tool/pickBoard";
import { PictureGround, useFieldTheme } from "./OrderAnimation";
import { ORDER_ANIMATION_SIZE } from "./orderAnimations";

/**
 * By hand's walking picture in its tip (owner, 2026-12-01: show someone setting the order;
 * 2026-12-05: the matching it shows now). Five marchers each have a thin walk to a spot, two pairs
 * of them crossing. One spot is ringed; a pointer clicks the marchers along the row, and each takes
 * the ringed spot (whoever stood there taking theirs), its walk turning heavy as the ring moves on.
 * Then everyone walks to their spot, and it starts again. Drawn as the field draws picking, from
 * the same rules (`pickBoard`). SVG animation, every part on one clock so they stay in step. With
 * reduced motion it's a still: the walks as set by hand, nobody moving, no pointer.
 */

const { width: W, height: H } = ORDER_ANIMATION_SIZE;
/** One loop, in seconds */
const LOOP_S = 6;
/** A marcher's dot and a spot, as in the option pictures */
const R = 3.5;
const SPOT_R = 2.6;
const GHOST_OPACITY = 0.35;

/** Where the five marchers stand, scattered, and the five spots on a line in front */
const MARCHERS: readonly XY[] = [
    { x: 40, y: 24 },
    { x: 74, y: 14 },
    { x: 106, y: 32 },
    { x: 140, y: 16 },
    { x: 174, y: 28 },
];
const SPOTS: readonly XY[] = [36, 72, 108, 144, 180].map((x) => ({
    x,
    y: H - 22,
}));
/** Where the option put everyone: two pairs crossing, for the clicks to straighten out */
const START: readonly number[] = [1, 0, 2, 4, 3];

/** The loop's moments, as fractions of it */
const T = {
    show: 0.03,
    /** The first click, and one more every `pass` */
    firstClick: 0.14,
    pass: 0.12,
    walk: 0.8,
    walked: 0.9,
    fade: 0.96,
} as const;
const clickAt = (i: number) => T.firstClick + i * T.pass;

/**
 * The picture's story, from the board's own rules: the marchers clicked in order, and for each
 * stretch between clicks who walks where, which walks are set by hand and where the ring is
 */
const STAGES = (() => {
    let board = freshBoard(START, SPOTS.length);
    const stages = [{ from: 0, board }];
    MARCHERS.forEach((_, m) => {
        board = match(board, m, SPOTS.length);
        stages.push({ from: clickAt(m), board });
    });
    return stages.map((stage, i) => ({
        ...stage,
        until: stages[i + 1]?.from ?? T.fade,
    }));
})();
const LAST = STAGES.at(-1)!.board;

/** An `<animate>` on the loop's clock, through `values` at the fractions `times` */
function Animate({
    attr,
    values,
    times,
}: {
    attr: string;
    values: readonly (number | string)[];
    times: readonly number[];
}) {
    return (
        <animate
            attributeName={attr}
            values={values.join(";")}
            keyTimes={times.map((t) => t.toFixed(4)).join(";")}
            dur={`${LOOP_S}s`}
            repeatCount="indefinite"
        />
    );
}

/** Shown from `at` until `until`, on the loop's clock */
const appear = (at: number, until: number) =>
    at <= 0 ? (
        <Animate
            attr="opacity"
            values={[1, 1, 0, 0]}
            times={[0, until, Math.min(1, until + 0.01), 1]}
        />
    ) : (
        <Animate
            attr="opacity"
            values={[0, 0, 1, 1, 0, 0]}
            times={[0, at, at + 0.01, until, Math.min(1, until + 0.01), 1]}
        />
    );

export function HandAnimation({ testId }: { testId?: string }) {
    const theme = useFieldTheme();
    const still = useMemo(
        () =>
            typeof window !== "undefined" &&
            (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ??
                false),
        [],
    );
    const shape = rgbaToString(theme.shape);
    const untouched = rgbaToString(theme.tempPath);
    const fill = rgbaToString(theme.defaultMarcher.fill);
    const outline = rgbaToString(theme.defaultMarcher.outline);
    // The pointer: in, a click on each marcher along the row, out
    const pointer: { at: XY; t: number }[] = [
        { at: { x: 16, y: 6 }, t: 0 },
        { at: { x: 16, y: 6 }, t: T.show },
        ...MARCHERS.flatMap((at, i) => [
            { at, t: clickAt(i) - 0.02 },
            { at, t: clickAt(i) + 0.02 },
        ]),
        { at: { x: W - 12, y: H - 8 }, t: T.walk },
        { at: { x: W - 12, y: H - 8 }, t: 1 },
    ];
    // Still: the walks as the clicks leave them
    const stages = still ? [{ from: 0, until: 1, board: LAST }] : STAGES;
    return (
        <svg
            width={W}
            height={H}
            viewBox={`0 0 ${W} ${H}`}
            aria-hidden
            focusable={false}
            className="rounded-4 shrink-0"
            data-testid={testId}
            data-still={still || undefined}
        >
            <PictureGround theme={theme} origin={SPOTS[0]!} />
            {MARCHERS.map((m, i) => (
                <circle
                    key={`ghost-${i}`}
                    cx={m.x}
                    cy={m.y}
                    r={R}
                    fill={fill}
                    opacity={GHOST_OPACITY}
                />
            ))}
            {/* Everyone's walk through each stretch: thin until its spot is set by hand */}
            {stages.flatMap(({ from, until, board }, s) =>
                MARCHERS.map((m, i) => {
                    const slot = board.assignment[i]!;
                    const hand = board.hand.includes(slot);
                    return (
                        <line
                            key={`walk-${s}-${i}`}
                            x1={m.x}
                            y1={m.y}
                            x2={SPOTS[slot]!.x}
                            y2={SPOTS[slot]!.y}
                            stroke={hand ? shape : untouched}
                            strokeWidth={hand ? 1.6 : 1}
                            data-testid={testId ? `${testId}-walk` : undefined}
                        >
                            {!still && appear(from, until)}
                        </line>
                    );
                }),
            )}
            {SPOTS.map((p, i) => (
                <circle
                    key={`spot-${i}`}
                    cx={p.x}
                    cy={p.y}
                    r={SPOT_R}
                    fill={shape}
                    stroke="white"
                    strokeWidth={1}
                />
            ))}
            {/* The marked spot's ring, moving on with each click */}
            {!still &&
                STAGES.map(({ from, until, board }, s) =>
                    board.mark === null ? null : (
                        <circle
                            key={`mark-${s}`}
                            cx={SPOTS[board.mark]!.x}
                            cy={SPOTS[board.mark]!.y}
                            r={SPOT_R + 3.5}
                            fill="none"
                            stroke={SELECTION_COLOR}
                            strokeWidth={1.5}
                            data-testid={testId ? `${testId}-mark` : undefined}
                        >
                            {appear(from, until)}
                        </circle>
                    ),
                )}
            {MARCHERS.map((m, i) => {
                const to = SPOTS[LAST.assignment[i]!]!;
                const dx = to.x - m.x;
                const dy = to.y - m.y;
                return (
                    <g
                        key={`walker-${i}`}
                        data-testid={testId ? `${testId}-marcher` : undefined}
                    >
                        {!still && (
                            <animateTransform
                                attributeName="transform"
                                type="translate"
                                values={`0 0;0 0;${dx} ${dy};${dx} ${dy}`}
                                keyTimes={`0;${T.walk};${T.walked};1`}
                                dur={`${LOOP_S}s`}
                                repeatCount="indefinite"
                            />
                        )}
                        <circle
                            cx={m.x}
                            cy={m.y}
                            r={R}
                            fill={fill}
                            stroke={outline}
                            strokeWidth={0.5}
                        />
                    </g>
                );
            })}
            {!still && (
                <g data-testid={testId ? `${testId}-pointer` : undefined}>
                    <animateTransform
                        attributeName="transform"
                        type="translate"
                        values={pointer
                            .map(({ at }) => `${at.x} ${at.y}`)
                            .join(";")}
                        keyTimes={pointer
                            .map(({ t }) => t.toFixed(4))
                            .join(";")}
                        dur={`${LOOP_S}s`}
                        repeatCount="indefinite"
                    />
                    {/* Pressed: a ring at the pointer's tip as it clicks */}
                    <circle r={4} fill={shape} opacity={0}>
                        <Animate
                            attr="opacity"
                            values={[
                                0,
                                ...MARCHERS.flatMap(() => [0, 0.35, 0.35, 0]),
                                0,
                            ]}
                            times={[
                                0,
                                ...MARCHERS.flatMap((_, i) => [
                                    clickAt(i) - 0.005,
                                    clickAt(i),
                                    clickAt(i) + 0.015,
                                    clickAt(i) + 0.02,
                                ]),
                                1,
                            ]}
                        />
                    </circle>
                    {/* An arrow pointer, its tip at the point */}
                    <path
                        d="M0 0 L0 11 L3 8.2 L5.2 12.6 L7 11.8 L4.9 7.5 L8.6 7.3 Z"
                        fill="black"
                        stroke="white"
                        strokeWidth={0.9}
                        strokeLinejoin="round"
                    >
                        <Animate
                            attr="opacity"
                            values={[0, 0, 1, 1, 0, 0]}
                            times={[0, 0.005, T.show, T.walk, T.walk + 0.03, 1]}
                        />
                    </path>
                </g>
            )}
        </svg>
    );
}
