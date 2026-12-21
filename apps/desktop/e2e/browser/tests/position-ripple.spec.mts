import type { Locator, Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import { goTo, longPress, tap, waitForIdle } from "../app.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// Ripple: one Position cue passed through its performers one step after another, the wave a
// guard plays down a form. Twenty flags in a line across the field, one four-count carve for all
// of them on beat 5, at 120 bpm over 32 beats.
const FLAGS = Array.from({ length: 20 }, (_, i) => i + 1);
const line = (): SeedPosition[] => FLAGS.map((id) => [id, 200 + id * 30, 300]);
const SHOW = [
    ...seedShowSql({
        beats: 32,
        measureStarts: [1, 5, 9, 13, 17, 21, 25, 29],
        pageStarts: [1, 9, 17],
        marchers: FLAGS.map((id) => ({
            id,
            section: "Color Guard",
            prefix: "G",
            order: id,
        })),
        positions: Array.from({ length: 4 }, line),
    }),
    `INSERT INTO cues (id, type, beat_id, value, settings_json, length, transition, label)
     VALUES (900, 'position', 5, 'builtin:flag.carve', '{}', 4, NULL, 'Color Guard')`,
    `INSERT INTO cue_marchers (cue_id, marcher_id) VALUES ${FLAGS.map((id) => `(900, ${id})`).join(", ")}`,
];
test.use({ seedSql: SHOW });

const positionCues = (show: Show) =>
    show.query<{ beat_id: number; length: number | null; who: string }>(
        `SELECT c.beat_id, c.length,
                (SELECT group_concat(marcher_id) FROM
                    (SELECT marcher_id FROM cue_marchers WHERE cue_id = c.id ORDER BY marcher_id)) AS who
         FROM cues c WHERE c.type = 'position' ORDER BY c.beat_id, c.id`,
    );

const carve = (page: Page) =>
    page
        .locator('[data-testid="position-lane-cue"][data-cue-id="900"]')
        .first();

test("a carve ripples right to left, one flag a count, as one undo step", async ({
    show,
}) => {
    const { page } = show;
    await goTo(page, "m1");
    await waitForIdle(page);
    await carve(page).click({ button: "right" });
    await page.getByTestId("cue-menu-cueRipple").click();
    const popover = page.getByTestId("ripple-popover");
    await expect(popover).toBeVisible();
    // Left to right by default: twenty steps, the field numbers every flag
    await expect(page.getByTestId("ripple-summary")).toHaveText(
        "20 steps over 23 counts",
    );
    await expect(page.getByTestId("rippleOrderMark")).toHaveCount(20);
    await expect(
        page.locator('[data-testid="rippleOrderMark"][data-marcher-id="1"]'),
    ).toHaveAttribute("data-step", "1");

    await popover.getByRole("combobox", { name: "Order" }).click();
    await page.getByTestId("ripple-order-rightToLeft").click();
    await expect(
        page.locator('[data-testid="rippleOrderMark"][data-marcher-id="20"]'),
    ).toHaveAttribute("data-step", "1");
    await expect(page.getByTestId("ripple-problems")).toHaveCount(0);
    // The lane draws the staircase it would make while the popover is open
    await expect(page.getByTestId("position-lane-cue")).toHaveCount(20);

    await page.getByTestId("ripple-commit").click();
    await expect(popover).toHaveCount(0);
    await expect.poll(() => positionCues(show)).toHaveLength(20);
    const cues = await positionCues(show);
    expect(cues.map((c) => [c.beat_id, c.who, c.length])).toEqual(
        FLAGS.map((n) => [4 + n, String(21 - n), 4]),
    );
    await expect(page.getByTestId("rippleOrderMark")).toHaveCount(0);
    await waitForIdle(page);

    await page.keyboard.press("ControlOrMeta+z");
    await expect
        .poll(() => positionCues(show))
        .toEqual([{ beat_id: 5, length: 4, who: FLAGS.join(",") }]);
});

test("Enter on Cancel closes the preview without writing the ripple", async ({
    show,
}) => {
    const { page } = show;
    await goTo(page, "m1");
    await waitForIdle(page);
    await carve(page).click({ button: "right" });
    await page.getByTestId("cue-menu-cueRipple").click();
    const popover = page.getByTestId("ripple-popover");
    await popover.getByRole("button", { name: "Cancel" }).press("Enter");
    await expect(popover).toHaveCount(0);
    await waitForIdle(page);
    expect(await positionCues(show)).toEqual([
        { beat_id: 5, length: 4, who: FLAGS.join(",") },
    ]);
});

test("a ripple made before ripples again whole, in pairs at another gap", async ({
    show,
}) => {
    const { page } = show;
    await goTo(page, "m1");
    await waitForIdle(page);
    await carve(page).click({ button: "right" });
    await page.getByTestId("cue-menu-cueRipple").click();
    await page.getByTestId("ripple-commit").click();
    await expect.poll(() => positionCues(show)).toHaveLength(20);
    await waitForIdle(page);

    // Any step of it: the palette's Ripple… acts on the picked cue
    await page.getByTestId("position-lane-cue").nth(5).click();
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox").fill("Ripple");
    await page
        .getByRole("option", { name: /^Ripple…/ })
        .first()
        .click();
    const popover = page.getByTestId("ripple-popover");
    await expect(page.getByTestId("ripple-whole")).toBeChecked();
    await page.getByTestId("ripple-group-size").fill("2");
    await page.getByTestId("ripple-gap").fill("2");
    await expect(page.getByTestId("ripple-summary")).toHaveText(
        "10 steps over 22 counts",
    );
    await popover.getByTestId("ripple-commit").click();
    await expect.poll(() => positionCues(show)).toHaveLength(10);
    expect((await positionCues(show)).map((c) => [c.beat_id, c.who])).toEqual(
        Array.from({ length: 10 }, (_, i) => [
            5 + 2 * i,
            `${2 * i + 1},${2 * i + 2}`,
        ]),
    );
});

test("a ripple that would start after the show ends says so, and waits", async ({
    show,
}) => {
    const { page } = show;
    await goTo(page, "m1");
    await waitForIdle(page);
    await carve(page).click({ button: "right" });
    await page.getByTestId("cue-menu-cueRipple").click();
    await page.getByTestId("ripple-gap").fill("2");
    await expect(page.getByTestId("ripple-problem-afterEnd")).toContainText(
        "would start after the show ends",
    );
    await expect(page.getByTestId("ripple-problem-pastEnd")).toBeVisible();
    await expect(page.getByTestId("ripple-commit")).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("ripple-popover")).toHaveCount(0);
    expect(await positionCues(show)).toHaveLength(1);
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

    test("a long press on a cue opens Ripple, and a tap makes it", async ({
        show,
    }) => {
        const { page } = show;
        await goTo(page, "m1");
        await waitForIdle(page);
        await longPress(page, await center(carve(page)));
        await tap(page, await center(page.getByTestId("cue-menu-cueRipple")));
        const commit = page.getByTestId("ripple-commit");
        await expect(commit).toBeVisible();
        expect((await commit.boundingBox())!.height).toBeGreaterThanOrEqual(
            43.5,
        );
        await tap(page, await center(commit));
        await expect.poll(() => positionCues(show)).toHaveLength(20);
    });
});
