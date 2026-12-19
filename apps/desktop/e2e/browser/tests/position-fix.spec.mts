import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import { goTo, longPress, tap, waitForIdle } from "../app.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// A marked Position cue's menu fixes it: one click, one undo step. Three rifles at 120 bpm over
// 32 beats. R1 throws a 2 on beat 5, caught on beat 7, and R1 and R2 throw again on beat 7: R1
// has no time to prepare it (no dip), R2 does.
const RIFLES = [1, 2, 3];
const MARCHERS = RIFLES.map((id) => ({
    id,
    section: "Rifle",
    prefix: "R",
    order: id,
}));
const line = (): SeedPosition[] => RIFLES.map((id) => [id, 300 + id * 80, 300]);
const base = seedShowSql({
    beats: 32,
    measureStarts: [1, 5, 9, 13, 17, 21, 25, 29],
    pageStarts: [1, 9, 17],
    marchers: MARCHERS,
    positions: Array.from({ length: 4 }, line),
});
const toss = (id: number, beat: number, length: number, who: number[]) => [
    `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label)
     VALUES (${id}, 'position', ${beat}, 'builtin:rifle.toss', '{"turns":2}', ${length}, NULL, NULL)`,
    `INSERT INTO cue_marchers (cue_id, marcher_id) VALUES ${who.map((m) => `(${id}, ${m})`).join(", ")}`,
];

/** Where the pictures of the menu go (ignored by git) */
const SHOTS = path.resolve(import.meta.dirname, "../../../../../.scratch/room");
const shoot = async (page: Page, name: string) => {
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, name) });
};

const positionCues = (show: Show) =>
    show.query<{ beat_id: number; length: number | null; who: string }>(
        `SELECT c.beat_id, c.length,
                (SELECT group_concat(marcher_id) FROM
                    (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
         FROM cues c WHERE c.type = 'position' ORDER BY c.beat_id, c.id`,
    );

/** The marked bar of cue `id`: thrown with no time to prepare */
const rushed = (page: Page, id: number) =>
    page.locator(
        `[data-testid="position-lane-cue"][data-cue-id="${id}"][data-rushed]`,
    );

test.describe("a toss thrown on the catch before it", () => {
    test.use({
        seedSql: [...base, ...toss(900, 5, 2, [1]), ...toss(901, 7, 2, [1, 2])],
    });

    test("is marked, says why, and Start it later fixes just the one who needs it", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m1");
        await waitForIdle(page);
        const bar = rushed(page, 901);
        await expect(bar).toHaveCount(1);
        await expect(bar).toHaveAttribute(
            "title",
            /no dip.*Its menu can fix it/,
        );
        await bar.click({ button: "right" });
        await expect(page.getByTestId("cue-menu-problem")).toContainText(
            "No time to prepare",
        );
        await expect(page.getByTestId("cue-menu-fix-heading")).toBeVisible();
        const later = page.getByTestId("cue-menu-fix-later");
        await expect(later).toContainText("Start it 1 count later");
        await expect(later).toContainText("the catch moves too");
        // its catch would move: the toss before is never shortened
        await expect(
            page.getByTestId("cue-menu-fix-shortenBefore"),
        ).toHaveCount(0);
        await shoot(page, "fix-menu.png");

        await later.click();
        await expect
            .poll(() => positionCues(show))
            .toEqual([
                { beat_id: 5, length: 2, who: "1" },
                { beat_id: 7, length: 2, who: "2" },
                { beat_id: 8, length: 2, who: "1" },
            ]);
        await waitForIdle(page);
        await expect(page.locator("[data-rushed]")).toHaveCount(0);
        await shoot(page, "fix-after.png");

        await page.keyboard.press("ControlOrMeta+z");
        await expect
            .poll(() => positionCues(show))
            .toEqual([
                { beat_id: 5, length: 2, who: "1" },
                { beat_id: 7, length: 2, who: "1,2" },
            ]);
    });

    test.describe("with a finger", () => {
        test.use({
            touchScreen: true,
            initScript: "localStorage.setItem('openmarch:inputMode', 'touch');",
        });

        const center = async (locator: Locator) => {
            await locator.scrollIntoViewIfNeeded();
            const box = (await locator.boundingBox())!;
            return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        };

        test("a long press opens the fixes, and a tap makes one", async ({
            show,
        }) => {
            const { page } = show;
            await goTo(page, "m1");
            await waitForIdle(page);
            await longPress(page, await center(rushed(page, 901)));
            const later = page.getByTestId("cue-menu-fix-later");
            await expect(later).toBeVisible();
            expect((await later.boundingBox())!.height).toBeGreaterThanOrEqual(
                43.5,
            );
            await shoot(page, "fix-menu-touch.png");
            await tap(page, await center(later));
            await expect.poll(() => positionCues(show)).toHaveLength(3);
        });
    });
});

test.describe("a toss two rifles throw with no time, each for a reason of their own", () => {
    // R1 catches a toss on beat 7, R2 ends a drop spin there; both throw again on beat 7
    test.use({
        seedSql: [
            ...base,
            ...toss(900, 5, 2, [1]),
            `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label)
             VALUES (902, 'position', 6, 'builtin:rifle.dropSpin', '{}', 1, NULL, NULL)`,
            "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (902, 2)",
            ...toss(901, 7, 2, [1, 2]),
        ],
    });

    test("fixes the row it was opened on, or everyone with the mark", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m1");
        await waitForIdle(page);
        await expect(rushed(page, 901)).toHaveCount(2);
        await rushed(page, 901).first().click({ button: "right" });
        const row = page.getByTestId("cue-menu-fix-scope-row");
        const all = page.getByTestId("cue-menu-fix-scope-all");
        await expect(row).toHaveAttribute("aria-checked", "true");
        await expect(all).toHaveText("All 2 marked");
        await all.click();
        // the menu stays open on the fixes, now for both
        await expect(all).toHaveAttribute("aria-checked", "true");
        await shoot(page, "fix-menu-scope.png");
        await page.getByTestId("cue-menu-fix-later").click();
        await expect
            .poll(() => positionCues(show))
            .toEqual([
                { beat_id: 5, length: 2, who: "1" },
                { beat_id: 6, length: 1, who: "2" },
                { beat_id: 8, length: 2, who: "1,2" },
            ]);
    });
});

test.describe("a ripple thrown on each step's catch", () => {
    // a toss ripples R1, R2, R3 a beat apart from beat 5, each caught 4 beats later; a second one
    // ripples after it, each step thrown right on that step's catch
    test.use({
        seedSql: [
            ...base,
            ...toss(900, 5, 4, [1]),
            ...toss(901, 6, 4, [2]),
            ...toss(902, 7, 4, [3]),
            ...toss(903, 9, 2, [1]),
            ...toss(904, 10, 2, [2]),
            ...toss(905, 11, 2, [3]),
        ],
    });

    test("fixes all its marked steps in one go", async ({ show }) => {
        const { page } = show;
        await goTo(page, "m1");
        await waitForIdle(page);
        await expect(page.locator("[data-rushed]")).toHaveCount(3);
        await rushed(page, 904).click({ button: "right" });
        await expect(page.getByTestId("cue-menu-fix-all-heading")).toHaveText(
            "All 3 marked steps of the ripple",
        );
        await shoot(page, "fix-menu-ripple.png");
        await page.getByTestId("cue-menu-fix-all-later").click();
        await expect
            .poll(async () => (await positionCues(show)).slice(3))
            .toEqual([
                { beat_id: 10, length: 2, who: "1" },
                { beat_id: 11, length: 2, who: "2" },
                { beat_id: 12, length: 2, who: "3" },
            ]);
        await waitForIdle(page);
        await expect(page.locator("[data-rushed]")).toHaveCount(0);
        await page.keyboard.press("ControlOrMeta+z");
        await expect
            .poll(async () => (await positionCues(show)).slice(3))
            .toEqual([
                { beat_id: 9, length: 2, who: "1" },
                { beat_id: 10, length: 2, who: "2" },
                { beat_id: 11, length: 2, who: "3" },
            ]);
    });
});
