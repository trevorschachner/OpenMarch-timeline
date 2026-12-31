import { describe, expect, it } from "vitest";
import { inWaves, wavesRead } from "../waves";

const singles = (n: number) => Array.from({ length: n }, (_, i) => [i + 1]);

describe("inWaves", () => {
    it("starts a new wave every few turns, the last as short as is left", () => {
        expect(inWaves(singles(7), 3)).toEqual([
            [1, 4, 7],
            [2, 5],
            [3, 6],
        ]);
        // Rings, or ranks, go whole
        expect(inWaves([[1], [2, 3], [4, 5, 6], [7]], 2)).toEqual([
            [1, 4, 5, 6],
            [2, 3, 7],
        ]);
    });

    it("is one wave with none asked for, or as long as they are", () => {
        const steps = singles(4);
        expect(inWaves(steps, undefined)).toBe(steps);
        expect(inWaves(steps, 4)).toBe(steps);
    });
});

describe("wavesRead", () => {
    it("reads back any number in a wave and at a time", () => {
        for (const n of [5, 8, 13, 24])
            for (const size of [1, 2, 3])
                for (let every = 2; every < Math.ceil(n / size); every++) {
                    const groups = Array.from(
                        { length: Math.ceil(n / size) },
                        (_, i) =>
                            singles(n)
                                .flat()
                                .slice(i * size, (i + 1) * size),
                    );
                    const read = wavesRead(singles(n), inWaves(groups, every))!;
                    const again = Array.from(
                        { length: Math.ceil(n / (read.together ?? 1)) },
                        (_, i) =>
                            singles(n)
                                .flat()
                                .slice(
                                    i * (read.together ?? 1),
                                    (i + 1) * (read.together ?? 1),
                                ),
                    );
                    const key = (steps: readonly (readonly number[])[]) =>
                        steps.map((s) => [...s].sort((a, b) => a - b));
                    expect(key(inWaves(again, read.every))).toEqual(
                        key(inWaves(groups, every)),
                    );
                }
    });

    it("isn't one wave, or another order", () => {
        expect(wavesRead(singles(6), singles(6))).toBeNull();
        expect(
            wavesRead(singles(6), [
                [1, 5],
                [2, 4],
                [3, 6],
            ]),
        ).toBeNull();
    });
});
