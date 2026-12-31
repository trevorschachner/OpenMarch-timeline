import { describe, expect, it } from "vitest";
import {
    alongCurve,
    endsRead,
    fromBothEnds,
    meetFor,
    meetingSpots,
    partsOf,
    waitOf,
} from "../bothEnds";

const line = (n: number) => Array.from({ length: n }, (_, i) => [i + 1]);
/** The step each of a line of `n` leaves on, both ends meeting at `meet` */
const steps = (n: number, meet: number, outward = false) => {
    const order = fromBothEnds(line(n), { meet, outward });
    return line(n).map(([id]) => order.findIndex((s) => s.includes(id!)));
};

describe("a ripple from both ends", () => {
    it("sets both off together to meet in the middle", () => {
        expect(steps(7, 0.5)).toEqual([0, 1, 2, 3, 2, 1, 0]);
        expect(steps(8, 0.5)).toEqual([0, 1, 2, 3, 3, 2, 1, 0]);
    });

    it("has one end wait for the other to meet nearer to it", () => {
        expect(steps(8, meetFor(3, 8))).toEqual([0, 1, 2, 3, 4, 5, 4, 3]);
        expect(steps(8, meetFor(-3, 8))).toEqual([3, 4, 5, 4, 3, 2, 1, 0]);
    });

    it("always sends one from each end, on every beat between", () => {
        for (let n = 3; n < 12; n++)
            for (let meet = 0; meet <= 1; meet += 0.05) {
                const order = fromBothEnds(line(n), { meet });
                expect(order.flat().sort((a, b) => a - b)).toEqual(
                    line(n).flat(),
                );
                expect([...order].every((s) => s.length > 0)).toBe(true);
                expect(order.length).toBeLessThan(n);
            }
    });

    it("turned around, goes from where they'd meet out to both ends", () => {
        expect(steps(7, 0.5, true)).toEqual([3, 2, 1, 0, 1, 2, 3]);
    });

    it("leaves two groups or fewer as they are", () => {
        expect(fromBothEnds([[1], [2]], { meet: 0.5 })).toEqual([[1], [2]]);
        expect(fromBothEnds(line(4), undefined)).toEqual(line(4));
    });

    it("keeps the same wait through its place on the line", () => {
        for (let n = 3; n < 40; n++)
            for (let wait = 2 - n; wait <= n - 2; wait++)
                expect(waitOf({ meet: meetFor(wait, n) }, n)).toBe(wait);
    });

    it("is read back from who leaves together", () => {
        for (let n = 3; n < 10; n++)
            for (let wait = 2 - n; wait <= n - 2; wait++)
                for (const outward of [false, true]) {
                    const order = fromBothEnds(line(n), {
                        meet: meetFor(wait, n),
                        outward,
                    });
                    // Of three, one waiting for the other reads the same turned around
                    const read = endsRead(line(n), order)!;
                    expect(fromBothEnds(line(n), read)).toEqual(order);
                }
        expect(endsRead(line(6), line(6))).toBeNull();
        expect(
            endsRead(line(6), [
                [1, 4],
                [2, 5],
                [3, 6],
            ]),
        ).toBeNull();
    });

    it("parts the line where they meet, each part in the order it leaves", () => {
        expect(partsOf(line(5), { meet: 0.5 })).toEqual({
            first: [1, 2, 3],
            last: [5, 4, 3],
        });
        expect(partsOf(line(4), { meet: 0.5, outward: true })).toEqual({
            first: [2, 1],
            last: [3, 4],
        });
    });

    it("can meet at any group but the ends, or between two", () => {
        const at = new Map(line(4).map(([id]) => [id!, { x: id! * 10, y: 0 }]));
        const spots = meetingSpots(line(4), at);
        expect(spots.map((s) => s.at.x)).toEqual([15, 20, 25, 30, 35]);
        expect(spots.map((s) => s.wait)).toEqual([-2, -1, 0, 1, 2]);
        expect(spots[2]!.along).toEqual({ x: 1, y: 0 });
    });
});

describe("the order along a curve", () => {
    const mixed = (n: number) =>
        Array.from({ length: n }, (_, i) => (i * 7) % n);
    /** `curve` with its points dealt out, and the order that puts them back */
    const read = (curve: readonly { x: number; y: number }[]) => {
        const deal = mixed(curve.length);
        const order = alongCurve(deal.map((i) => curve[i]!));
        return order && order.map((i) => deal[i]!);
    };
    const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);
    const either = (order: number[] | null) =>
        order && order[0]! > order[order.length - 1]!
            ? [...order].reverse()
            : order;

    it("follows a spiral from end to end", () => {
        // Evenly spaced along it, with its turns further apart than its neighbors
        const spiral: { x: number; y: number }[] = [];
        for (let turn = 2; spiral.length < 40; turn += 10 / (5 * turn))
            spiral.push({
                x: 5 * turn * Math.cos(turn),
                y: 5 * turn * Math.sin(turn),
            });
        expect(either(read(spiral))).toEqual(upTo(40));
    });

    it("follows a horseshoe whose ends nearly meet", () => {
        const shoe = upTo(30).map((i) => {
            const a = 0.3 + (i / 29) * (2 * Math.PI - 0.6);
            return { x: 100 * Math.cos(a), y: 100 * Math.sin(a) };
        });
        expect(either(read(shoe))).toEqual(upTo(30));
    });

    it("makes no line of a block, or of two lines apart", () => {
        expect(
            read(
                upTo(16).map((i) => ({
                    x: (i % 4) * 10,
                    y: Math.floor(i / 4) * 10,
                })),
            ),
        ).toBeNull();
        expect(
            read(upTo(9).map((i) => ({ x: i * 10 + (i > 4 ? 200 : 0), y: 0 }))),
        ).toBeNull();
    });
});
