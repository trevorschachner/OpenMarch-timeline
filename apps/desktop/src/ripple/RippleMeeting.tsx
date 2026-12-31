/**
 * Where both ends of a ripple meet (docs/timeline/ui.md UI-29), on the field: a line across the form
 * there, and a handle that moves it along. The nearer it is to an end, the longer that end waits.
 */
import {
    useEffect,
    useRef,
    type KeyboardEvent,
    type PointerEvent,
    type RefObject,
} from "react";
import {
    ArrowsInLineHorizontalIcon,
    ArrowsOutLineHorizontalIcon,
} from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import { Tip } from "@/components/ui/Tip";
import {
    fieldToElement,
    useFieldViewStore,
    type MaybeTurnedView,
} from "@/field/three/fieldView";
import { shownBox, showRipple, useRippleStore } from "./rippleStore";
import {
    dragMeeting,
    moveMeeting,
    shownMeeting,
    writeRippleDraft,
} from "./rippleCommands";
import { middleOf, boxRound } from "./rippleBox";
import { handleAt, type MeetingHandle } from "./meetingHandle";
import type { XY } from "./rippleLoop";
import type { MeetingSpot } from "./bothEnds";

/** How far the handle stands off the box, or off the line, in pixels */
const OFF_BOX_PX = 24;
const OFF_LINE_PX = 34;

export interface PlacedMeeting {
    readonly spots: readonly MeetingSpot[];
    readonly now: number;
    readonly outward: boolean;
    readonly handles: readonly MeetingHandle[];
}

/** The place both ends meet and its handle, and those of every other place they could; `null`: one end */
export function placedMeeting(
    stepPx: number,
    zoom: number,
): PlacedMeeting | null {
    const meeting = shownMeeting();
    const { target, drawn, way } = useRippleStore.getState();
    if (!meeting || !target) return null;
    const box = shownBox({ target, drawn, way }, stepPx, zoom)?.box ?? null;
    const around = middleOf(
        boxRound(
            meeting.spots.map((s) => s.at),
            0,
        )!,
    );
    const clear = (box ? OFF_BOX_PX : OFF_LINE_PX) / zoom;
    return {
        ...meeting,
        handles: meeting.spots.map((s) => handleAt(s, box, around, clear)),
    };
}

const ARROWS: Readonly<Record<string, XY>> = {
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
};

/** The handle is let go of where it is, if it was held (`held`), and what it did is written */
function letGo(held: RefObject<XY | null>): void {
    if (!held.current) return;
    held.current = null;
    showRipple({ meeting: false });
    void writeRippleDraft();
}

export function RippleMeeting({
    view,
    stepPx,
}: {
    view: MaybeTurnedView;
    stepPx: number;
}) {
    const { t } = useTranslate();
    // Read again as a count is stepped, or the ripple drawn again
    useRippleStore();
    const zoom = useFieldViewStore((s) => s.zoom);
    /** How far the press was from the handle's middle */
    const held = useRef<XY | null>(null);
    const placed = placedMeeting(stepPx, zoom);
    const drop = () => letGo(held);
    // Gone while it's held, as when the ripple plays: it's let go of there
    const shown = placed !== null;
    useEffect(() => (shown ? () => letGo(held) : undefined), [shown]);
    if (!placed) return null;
    const { spots, now, handles, outward } = placed;
    const onScreen = (p: XY) => fieldToElement(view, p.x, p.y);
    const handle = handles[now]!;
    const at = onScreen(handle.at);
    const from = onScreen(handle.from);

    const grab = (e: PointerEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        held.current = { x: e.clientX - at.x, y: e.clientY - at.y };
        showRipple({ meeting: true });
    };
    const drag = (e: PointerEvent<HTMLButtonElement>) => {
        if (!held.current) return;
        // Let go of where it wasn't seen
        if (e.buttons === 0) return drop();
        const x = e.clientX - held.current.x;
        const y = e.clientY - held.current.y;
        const away = handles
            .map((h) => onScreen(h.at))
            .map((p) => Math.hypot(p.x - x, p.y - y));
        const nearest = away.indexOf(Math.min(...away));
        if (nearest !== now) dragMeeting(spots[nearest]!);
    };
    const step = (e: KeyboardEvent<HTMLButtonElement>) => {
        const way = ARROWS[e.key];
        const end = { Home: 0, End: spots.length - 1 }[e.key];
        if (!way && end === undefined) return;
        // The arrows are the handle's while it has them, and don't move the performers
        e.stopPropagation();
        e.preventDefault();
        if (end !== undefined) return moveMeeting(spots[end]!);
        const here = onScreen(spots[now]!.at);
        const next = [now - 1, now + 1]
            .filter((i) => spots[i])
            .map((i) => {
                const p = onScreen(spots[i]!.at);
                return {
                    i,
                    goes: (p.x - here.x) * way!.x + (p.y - here.y) * way!.y,
                };
            })
            .sort((a, b) => b.goes - a.goes)[0];
        if (next && next.goes > 0) moveMeeting(spots[next.i]!);
    };

    const a = onScreen(spots[Math.max(0, now - 1)]!.at);
    const b = onScreen(spots[Math.min(spots.length - 1, now + 1)]!.at);
    const turn = Math.atan2(b.y - a.y, b.x - a.x);
    const Icon = outward
        ? ArrowsOutLineHorizontalIcon
        : ArrowsInLineHorizontalIcon;
    const label = outward ? t("ripple.meetOut") : t("ripple.meet");
    return (
        <>
            <svg className="pointer-events-none absolute inset-0 z-[5] h-full w-full">
                <line
                    x1={from.x}
                    y1={from.y}
                    x2={at.x}
                    y2={at.y}
                    className="stroke-accent"
                    strokeWidth={1.5}
                    strokeDasharray="4 4"
                    data-testid="ripple-meeting-line"
                />
            </svg>
            <Tip label={label}>
                <button
                    type="button"
                    role="slider"
                    aria-label={label}
                    aria-valuemin={1}
                    aria-valuemax={spots.length}
                    aria-valuenow={now + 1}
                    className="border-accent text-accent touch:h-44 touch:w-44 pointer-events-auto absolute z-[6] flex h-28 w-28 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded-full border-2 bg-white active:cursor-grabbing"
                    style={{ left: at.x, top: at.y }}
                    onPointerDown={grab}
                    onPointerMove={drag}
                    onPointerUp={drop}
                    onPointerCancel={drop}
                    onLostPointerCapture={drop}
                    onKeyDown={step}
                    data-testid="ripple-meeting"
                >
                    <Icon
                        size={16}
                        weight="bold"
                        style={{ transform: `rotate(${turn}rad)` }}
                    />
                </button>
            </Tip>
        </>
    );
}
