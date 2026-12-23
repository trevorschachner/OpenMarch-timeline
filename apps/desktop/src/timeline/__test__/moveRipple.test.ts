import { describe, expect, it } from "vitest";
import {
    countOn,
    readRipple,
    ripplePages,
    rippleWindows,
    taughtCount,
} from "../moveRipple";

// Home, then three pages of 8 counts
const BOXES = [
    { start: 1, end: 9 },
    { start: 9, end: 17 },
    { start: 17, end: 25 },
];

describe("counts as they are taught", () => {
    it("leaves on 1 with the page, and arrives on 5 after moving 4", () => {
        const [first, second] = [
            ...rippleWindows([[7], [8]], {
                start: 9,
                gap: 1,
                counts: 4,
            }).values(),
        ];
        const said = (w: { start: number; end: number }) => [
            taughtCount(w.start, BOXES[1]!),
            taughtCount(w.end, BOXES[1]!),
        ];
        expect(said(first!)).toEqual([1, 5]);
        expect(said(second!)).toEqual([2, 6]);
    });

    it("starts at 1 on a page that starts with the show, though beat 0 has no length", () => {
        expect(taughtCount(1, { start: 0 })).toBe(1);
    });

    it("counts on the page a beat falls in, and goes on past the last", () => {
        expect([8, 9, 17, 25, 27].map((b) => countOn(b, BOXES))).toEqual([
            8, 1, 1, 9, 11,
        ]);
    });
});

describe("readRipple", () => {
    it("reads the counts apart and each back from the rows", () => {
        const timing = { start: 9, gap: 2, counts: 5 };
        const windows = rippleWindows([[3], [1, 2]], timing);
        const rows = [...windows].map(([marcherId, w]) => ({
            marcherId,
            ...w,
        }));
        expect(readRipple(rows)).toMatchObject({
            ...timing,
            order: [[3], [1, 2]],
            end: 16,
        });
    });

    it("has no one gap or length where they differ", () => {
        expect(
            readRipple([
                { marcherId: 1, start: 9, end: 13 },
                { marcherId: 2, start: 10, end: 14 },
                { marcherId: 3, start: 13, end: 18 },
            ]),
        ).toMatchObject({ gap: null, counts: null });
    });
});

describe("ripplePages", () => {
    const whole = (id: number, start: number, end: number) => ({
        id,
        start,
        end,
        whole: true,
    });
    const move = (id: number, start: number, end: number) => ({
        id,
        start,
        end,
        whole: false,
    });

    it("keeps a ripple that runs mostly over the next page on its own", () => {
        // Page 3 has the page's own move, so the ripple finishing over it is page 2's
        expect(ripplePages([whole(1, 15, 23), move(2, 17, 25)], BOXES)).toEqual(
            new Map([[1, 1]]),
        );
    });

    it("takes pages in order when ripples run into each other", () => {
        expect(ripplePages([whole(1, 9, 19), whole(2, 19, 24)], BOXES)).toEqual(
            new Map([
                [1, 1],
                [2, 2],
            ]),
        );
    });
});
