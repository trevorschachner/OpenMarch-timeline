import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import {
    drawnMarchers,
    expectCanvasMatchesShow,
    readField,
    selectPage,
    waitForIdle,
} from "../app.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// Set order (pathways step 4g) has the field while it's on: the editor of a placed shape and a
// path's bar, which are about the same marchers, wait until it's kept or canceled. Left up, the
// shape's could land on Set order's own bar, and a press on it dropped the picks made so far.

const LINE = [1, 2, 3, 4, 5, 6, 7, 8];
const lineAt = (y: number): SeedPosition[] =>
    LINE.map((id) => [id, 500 + id * 48, y]);

test.use({
    seedSql: seedShowSql({
        beats: 48,
        pageStarts: [16, 32],
        measureStarts: Array.from({ length: 12 }, (_, i) => 1 + i * 4),
        marchers: LINE.map((id) => ({
            id,
            section: "Trumpet",
            prefix: "T",
            order: id,
        })),
        positions: [lineAt(300), lineAt(300), lineAt(450)],
    }),
});

/** Page 2 with everyone selected; where they are drawn */
const selectLine = async (show: Show) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+a");
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual(LINE);
    return (await drawnMarchers(page)).map((m) => m.screen);
};

/** With Set order on, the bar `other` is away, a pick or two in as well; canceled, it's back */
const makesWay = async (page: Page, other: string) => {
    await expect(page.getByTestId(other)).toBeVisible();
    await page.keyboard.press("Shift+O");
    const bar = page.getByTestId("order-sweep-bar");
    await expect(bar).toBeVisible();
    await expect(page.getByTestId(other)).toHaveCount(0);

    const [first, second] = (await drawnMarchers(page)).map((m) => m.screen);
    await page.mouse.click(first!.x, first!.y);
    await page.mouse.move(second!.x, second!.y, { steps: 6 });
    await expect(bar).toContainText("2 of 8");
    await expect(page.getByTestId(other)).toHaveCount(0);

    await page.getByTestId("order-sweep-cancel").click();
    await expect(bar).toHaveCount(0);
    await expect(page.getByTestId(other)).toBeVisible();
};

test("the editor of a placed shape makes way for Set order, and is back after it", async ({
    show,
}) => {
    const { page } = show;
    const at = await selectLine(show);
    const x = at.map((p) => p.x);
    await page.keyboard.press("b");
    await page.mouse.move(Math.min(...x), at[0]!.y - 40);
    await page.mouse.down();
    await page.mouse.move(Math.max(...x), at[0]!.y + 40, { steps: 12 });
    await page.mouse.up();
    await expect(page.getByTestId("shape-tool-readout")).toBeVisible();
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await makesWay(page, "placed-box-readout");
});

test("a path's bar makes way for Set order, and is back after it", async ({
    show,
}) => {
    const { page } = show;
    const [t1] = await selectLine(show);
    await page.keyboard.press("p");
    await expect(page.getByTestId("path-pen-banner")).toBeVisible();
    await page.mouse.move(t1!.x, t1!.y - 60, { steps: 4 });
    await page.mouse.click(t1!.x, t1!.y - 60);
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await makesWay(page, "path-editor");
});
