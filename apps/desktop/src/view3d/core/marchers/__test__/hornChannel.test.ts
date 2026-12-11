// @vitest-environment node
import { describe, expect, it } from "vitest";
import { compileCues, type CueInput } from "@openmarch/core";
import {
    hornHoldOf,
    planHornChannel,
    sectionCueCarry,
    type HornEvent,
} from "../hornChannel";

const COUNTS = 24;

/** A Position cue for marcher 1 on show count `count`. */
const cue = (
    id: number,
    count: number,
    value: string,
    extra: Partial<CueInput> = {},
): CueInput => ({
    id,
    type: "position",
    beatId: 100 + count,
    value,
    marcherIds: [1],
    ...extra,
});
const toss = (id: number, count: number, length = 2) =>
    cue(id, count, "builtin:rifle.toss1", { length });

/** Marcher 1 of `section`'s Position segments over the show's cues. */
const segmentsOf = (section: string, cues: CueInput[]) =>
    compileCues({
        beats: Array.from({ length: COUNTS }, (_, i) => ({
            id: 100 + i,
            duration: 0.5,
        })),
        marchers: [{ id: 1, section, carries: sectionCueCarry(section) }],
        cues,
        sections: [],
    }).segments(1, "position");

const eventsOf = (
    cues: CueInput[],
    section = "Rifle",
    secondsPerCount: (k: number) => number = () => 0.5,
) =>
    planHornChannel(segmentsOf(section, cues), {
        defaultState: "up",
        secondsPerCount,
    });

const works = (events: readonly HornEvent[]) => events.filter((e) => e.work);

/** No event ends before it starts, and they start in order. */
const wellFormed = (events: readonly HornEvent[]) => {
    for (const [i, e] of events.entries()) {
        expect(e.to).toBeGreaterThanOrEqual(e.from);
        if (i > 0) expect(e.from).toBeGreaterThan(events[i - 1].from);
    }
};

describe("hornHoldOf", () => {
    it("names a guard position by its id, besides the three horn states", () => {
        expect(hornHoldOf("builtin:horn.up")).toBe("up");
        expect(hornHoldOf("builtin:horn.down")).toBe("carry");
        expect(hornHoldOf("builtin:horn.trail")).toBe("trail");
        expect(hornHoldOf("builtin:rifle.present")).toBe("rifle.present");
        expect(hornHoldOf("builtin:rifle.portArms")).toBe("rifle.portArms");
    });

    it("gives no hold for a toss, a spin or a value without one", () => {
        expect(hornHoldOf("builtin:rifle.toss1")).toBeNull();
        expect(hornHoldOf("builtin:flag.dropSpin")).toBeNull();
        expect(hornHoldOf("builtin:sabre.toss1")).toBeNull();
        expect(hornHoldOf("builtin:flag.set")).toBeNull();
        expect(hornHoldOf(null)).toBeNull();
    });
});

describe("planHornChannel: guard positions", () => {
    it("plays a lasting present on count 4 with a 2-count transition", () => {
        const events = eventsOf([
            cue(1, 4, "builtin:rifle.present", { transition: 2 }),
        ]);
        expect(events).toEqual([
            { from: 0, to: 0, state: "up", fromState: null },
            { from: 3, to: 4, state: "rifle.present", fromState: "up" },
            { from: 4, to: 4, state: "rifle.present", fromState: null },
        ]);
    });
});

describe("planHornChannel: moves", () => {
    it("plays a toss from its lead to its settle, then holds the position underneath", () => {
        const events = eventsOf([toss(1, 5)]);
        // single toss: half a count of prep, 2 counts, 1 count to settle
        expect(events).toEqual([
            { from: 0, to: 0, state: "up", fromState: null },
            {
                from: 4.5,
                to: 8,
                state: "up",
                fromState: "up",
                work: {
                    move: "rifle.toss1",
                    release: 5,
                    length: 2,
                    airSeconds: 0.5,
                },
            },
            { from: 8, to: 8, state: "up", fromState: null },
        ]);
    });

    it("plays a too-short toss at its minimum length", () => {
        const [work] = works(eventsOf([toss(1, 5, 1)]));
        expect(work).toMatchObject({ from: 4.5, to: 8 });
        expect(work.work!.length).toBe(2);
    });

    it("buckets a toss's air time at the tempo of its release count", () => {
        // a 4-count toss is in the air 3 counts: 1.5 s at 0.5 s a count
        expect(works(eventsOf([toss(1, 5, 4)]))[0].work!.airSeconds).toBe(1.5);
        // faster from count 5 on: 1 count at 0.3 s is 0.25 s, bucketed
        const fast = (k: number) => (k >= 5 ? 0.3 : 0.5);
        expect(
            works(eventsOf([toss(1, 5)], "Rifle", fast))[0].work!.airSeconds,
        ).toBe(0.25);
    });

    it("gives a spin no air time and no lead", () => {
        const [work] = works(
            eventsOf(
                [cue(1, 5, "builtin:flag.dropSpin", { length: 2 })],
                "Color Guard",
            ),
        );
        expect(work).toEqual({
            from: 5,
            to: 8,
            state: "up",
            fromState: "up",
            work: {
                move: "flag.dropSpin",
                release: 5,
                length: 2,
                airSeconds: 0,
            },
        });
    });

    it("leaves the events unchanged for a toss with no move yet", () => {
        const sabre = (cues: CueInput[]) =>
            planHornChannel(
                segmentsOf("Color Guard", [
                    {
                        id: 9,
                        type: "equipment",
                        beatId: 100,
                        value: "builtin:equipment.sabre",
                        marcherIds: [1],
                    },
                    ...cues,
                ]),
                { defaultState: "up", secondsPerCount: () => 0.5 },
            );
        expect(
            sabre([cue(1, 5, "builtin:sabre.toss1", { length: 2 })]),
        ).toEqual(sabre([]));
    });

    it("cuts a toss on the count a lasting position comes in after it", () => {
        // a snap present on 6 inside a 4-count toss on 5: the compile brings it in at 9
        for (const present of [
            cue(2, 6, "builtin:rifle.present", { transition: 0 }),
            cue(2, 7, "builtin:rifle.present", { transition: 1 }),
        ]) {
            const events = eventsOf([toss(1, 5, 4), present]);
            expect(events).toEqual([
                { from: 0, to: 0, state: "up", fromState: null },
                {
                    from: 4.5,
                    to: 9,
                    state: "up",
                    fromState: "up",
                    work: {
                        move: "rifle.toss1",
                        release: 5,
                        length: 4,
                        airSeconds: 1.5,
                    },
                },
                { from: 9, to: 9, state: "rifle.present", fromState: null },
            ]);
        }
    });

    it("records the release of a toss whose prep a transition before it takes", () => {
        // present's transition runs 4 to 5, so the toss starts on its release click
        const [work] = works(
            eventsOf([
                cue(1, 5, "builtin:rifle.present", { transition: 2 }),
                toss(2, 5),
            ]),
        );
        expect(work.from).toBe(5);
        expect(work.work!.release).toBe(5);
        // with nothing before it, a toss starts its lead before its release
        const [free] = works(eventsOf([toss(1, 5)]));
        expect(free.from).toBe(free.work!.release - 0.5);
    });

    it("lets a second toss starting in the first one's settle win from its start", () => {
        const events = eventsOf([toss(1, 5), toss(2, 6)]);
        const [first, second] = works(events);
        // the second cue cuts the first to 1 count, which plays at 2
        expect(first).toMatchObject({ from: 4.5, to: 5.5 });
        expect(second).toMatchObject({ from: 5.5, to: 9 });
        expect(events[events.length - 1]).toEqual({
            from: 9,
            to: 9,
            state: "up",
            fromState: null,
        });
        wellFormed(events);
    });

    it("lets a lasting position's transition landing inside a toss win from its start", () => {
        // a 3-count toss on 5 settles until 9; present's transition runs from 8 to 9
        const events = eventsOf([
            toss(1, 5, 3),
            cue(2, 9, "builtin:rifle.present", { transition: 2 }),
        ]);
        expect(events.slice(1)).toEqual([
            {
                from: 4.5,
                to: 8,
                state: "up",
                fromState: "up",
                work: {
                    move: "rifle.toss1",
                    release: 5,
                    length: 3,
                    airSeconds: 1,
                },
            },
            { from: 8, to: 9, state: "rifle.present", fromState: "up" },
            { from: 9, to: 9, state: "rifle.present", fromState: null },
        ]);
        wellFormed(events);
    });
});
