import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TolgeeProvider } from "@tolgee/react";
import { TransportTooltipProvider } from "@/components/timeline/ShortcutTooltip";
import tolgee from "@/global/singletons/Tolgee";
import type { TurnedView } from "@/field/three/fieldView";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { readRipple, rippleWindows } from "@/timeline/moveRipple";
import { RippleMeeting } from "../RippleMeeting";
import {
    dropRippleDraft,
    shownMeeting,
    toggleBothEnds,
} from "../rippleCommands";
import {
    closeRipple,
    openRipple,
    setRippleTarget,
    useRippleStore,
    type RippleTarget,
} from "../rippleStore";

const { rippleMoves } = vi.hoisted(() => ({ rippleMoves: vi.fn() }));
vi.mock("@/db-functions/moveRipple", () => ({
    rippleMoves,
    removeRipple: vi.fn(),
    readRippleCandidates: vi.fn(),
}));

/** Eight in a line, a count apart, on a page of 16 counts */
const target = (): RippleTarget => {
    const eight = Array.from({ length: 8 }, (_, i) => [i + 1]);
    const windows = rippleWindows(eight, { start: 9, gap: 1, counts: 4 });
    const at = new Map(eight.map(([id], i) => [id!, { x: i * 40, y: 0 }]));
    return {
        box: { start: 9, end: 25 } as RippleTarget["box"],
        at,
        to: at,
        ids: [],
        noneCan: false,
        suggested: null,
        along: eight,
        lines: null,
        join: null,
        ripple: {
            ...readRipple(
                [...windows].map(([marcherId, w]) => ({ marcherId, ...w })),
            )!,
            timelineId: 1,
        },
        windows: new Map(
            [...windows].map(([id, w]) => [id, { ...w, rippled: true }]),
        ),
    };
};

const view = {
    width: 1000,
    height: 600,
    zoom: 1,
    panX: 0,
    panY: 0,
    turn: 0,
    angle: 0,
    field: null,
} as unknown as TurnedView;

const Shown = () => (
    <TolgeeProvider tolgee={tolgee}>
        <TransportTooltipProvider>
            <RippleMeeting view={view} stepPx={12} />
        </TransportTooltipProvider>
    </TolgeeProvider>
);

const handle = () => screen.getByTestId("ripple-meeting");
/** jsdom's pointer events carry no place */
const point = (type: string, clientX: number, buttons: number) =>
    fireEvent(
        handle(),
        new MouseEvent(type, { bubbles: true, buttons, clientX, clientY: 0 }),
    );
const grab = () => {
    const { left, top } = handle().style;
    fireEvent(
        handle(),
        new MouseEvent("pointerdown", {
            bubbles: true,
            button: 0,
            buttons: 1,
            clientX: parseFloat(left),
            clientY: parseFloat(top),
        }),
    );
};

describe("the handle where both ends meet", () => {
    beforeAll(async () => {
        await tolgee.run();
        Element.prototype.setPointerCapture = () => {};
    });
    beforeEach(() => {
        rippleMoves.mockReset().mockResolvedValue(null);
        useTimelineSelectionStore.setState({
            selection: { kind: "range", start: 9, end: 25 },
        });
        openRipple();
        setRippleTarget(target());
        toggleBothEnds();
    });
    afterEach(() => {
        cleanup();
        dropRippleDraft();
        closeRipple();
    });

    it("is let go of, and what it did written, when it goes away while held", () => {
        const { unmount } = render(<Shown />);
        grab();
        expect(useRippleStore.getState().meeting).toBe(true);
        unmount();
        expect(useRippleStore.getState().meeting).toBe(false);
        expect(useRippleStore.getState().writing).not.toBeNull();
    });

    it("doesn't follow a mouse with no button down, let go of where it wasn't seen", () => {
        render(<Shown />);
        grab();
        const { now } = shownMeeting()!;
        point("pointermove", 900, 0);
        expect(useRippleStore.getState().meeting).toBe(false);
        expect(shownMeeting()!.now).toBe(now);
    });

    it("goes to either end of the line with Home and End", () => {
        render(<Shown />);
        fireEvent.keyDown(handle(), { key: "Home" });
        expect(shownMeeting()!.now).toBe(0);
        fireEvent.keyDown(handle(), { key: "End" });
        const { now, spots } = shownMeeting()!;
        expect(now).toBe(spots.length - 1);
    });
});
