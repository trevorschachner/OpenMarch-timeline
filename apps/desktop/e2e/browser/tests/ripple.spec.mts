import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import {
    clickMarcher,
    drawnMarchers,
    expectCanvasMatchesShow,
    readField,
    selectPage,
    selectedDrillNumbers,
    touchDrag,
    waitForIdle,
} from "../app.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// The Ripple tool (docs/timeline/ui.md UI-29): Ripple (I) on, the field shows where the page's
// performers leave from. A box drawn over them, and a side of it pulled across, sends each off as it
// hits them, a count apart and four counts each, and plays it. The bar on the field changes those two
// counts and how many leave at a time, Shuffle deals them out again, pulling the other side turns it round, Remove ripple puts everyone back with the page, and
// each is one undo step. Circling some, or a click on one, is about their counts alone. The box turns
// by its knob, a shape drawn by hand sends them off along its own edge, and a drag from performer to
// performer draws the order itself. From a point it goes out in rings. A finger does the same.

const PAGE_2_START = 32;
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

/** Each performer's counts on Page 2, from its first, in the order of their ids */
const counts = async (show: Show) => {
    // In the middle of a count too (spec R-5″), as ticks of 480 to one
    const rows = await show.query<{ id: number; s: number; e: number }>(
        `SELECT a.marcher_id AS id,
            a.start_beat + coalesce(json_extract(a.path_timing, '$.late'), 0) / 480.0 AS s,
            a.end_beat - coalesce(json_extract(a.path_timing, '$.early'), 0) / 480.0 AS e
         FROM timeline_assignments a
         WHERE a.path_timing IS NOT NULL ORDER BY a.marcher_id`,
    );
    return rows.map((r) => [r.s - PAGE_2_START, r.e - PAGE_2_START]);
};

const rippled = (gap: number, each: number, ids = LINE) =>
    LINE.map((id) => {
        const leave = ids.indexOf(id) * gap;
        return [leave, leave + each];
    });

type Point = { x: number; y: number };

const drag = async (page: Page, from: Point, to: Point) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.mouse.up();
};

/** One of a ripple's options (`ripple-…`), behind the bar's button */
const option = async (page: Page, name: string) => {
    const panel = page.getByTestId("ripple-options-content");
    if (!(await panel.isVisible()))
        await page.getByTestId("ripple-options").click();
    await expect(panel).toBeVisible();
    return panel.getByTestId(`ripple-${name}`);
};

/** Two corners of a box over performers `ids`, as drawn now */
const cornersOver = async (page: Page, ids: readonly number[] = LINE) => {
    await expect(page.getByTestId("ripple-bar")).toBeVisible();
    const at = (await drawnMarchers(page))
        .filter((m) => ids.includes(m.id))
        .map((m) => m.screen);
    const x = at.map((p) => p.x);
    const y = at.map((p) => p.y);
    return {
        from: { x: Math.min(...x) - 22, y: Math.min(...y) - 30 },
        to: { x: Math.max(...x) + 22, y: Math.max(...y) + 30 },
    };
};

/** The grip of a side or corner of the box */
const grip = async (page: Page, side: string): Promise<Point> => {
    const handle = page.getByTestId(`ripple-side-${side}`);
    await expect(handle).toBeVisible();
    const box = (await handle.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** Pulls `from` all the way over to `to` */
const pull = async (page: Page, from: string, to: string) =>
    await drag(page, await grip(page, from), await grip(page, to));

/** Draws a box over performers `ids` and pulls its left side across */
const rippleRight = async (page: Page, ids: readonly number[] = LINE) => {
    const { from, to } = await cornersOver(page, ids);
    await drag(page, from, to);
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual(ids);
    await pull(page, "left", "right");
    // Its numbers are on the bar once it's saved
    await expect(page.getByTestId("ripple-gap")).toBeVisible();
};

/** The playback the pull starts has ended, back on the page */
const played = (page: Page) =>
    expect
        .poll(() => page.locator('[data-testid="ripple-count"]').count(), {
            timeout: 20_000,
        })
        .toBeGreaterThan(0);

/** The ripple's bar in the timeline */
const clip = (page: Page) => page.getByTestId("timeline-clip").last();

test("change: a box pulled across a line sends it off one count after another; the bar changes the counts, the other side turns it round, and Remove ripple takes it out", async ({
    show,
}) => {
    const { page } = show;
    // With reduced motion nothing plays by itself; the finger's test below waits for the playback
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);

    await page.keyboard.press("i");
    await expect(page.getByTestId("ripple-hint")).toBeVisible();
    await rippleRight(page);
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
    await played(page);
    // 8 performers, a count apart, 4 each
    await expect(clip(page)).toContainText("Ripple, 11 counts");

    // Two counts apart, five counts each: each press shows at once, and they are one undo step
    await page.getByTestId("ripple-gap-more").click();
    await (await option(page, "counts-more")).click();
    await expect.poll(() => counts(show)).toEqual(rippled(2, 5));
    await played(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));

    // Back the other way
    await waitForIdle(page);
    await pull(page, "right", "left");
    await expect
        .poll(() => counts(show))
        .toEqual(rippled(1, 4, [...LINE].reverse()));
    await played(page);

    await page.getByTestId("ripple-remove").click();
    await expect.poll(() => counts(show)).toEqual([]);
    await expect(page.getByTestId("ripple-hint")).toBeVisible();
    await page.getByTestId("ripple-done").click();
    await expect(page.getByTestId("ripple-bar")).toHaveCount(0);
    expect(await selectedDrillNumbers(page)).toHaveLength(LINE.length);
});

test("change: on the ands it takes the counts it needs, and with a number typed for the counts in all everyone is there by then", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("i");
    await expect(page.getByTestId("ripple-hint")).toBeVisible();
    await rippleRight(page);
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
    await expect(page.getByTestId("ripple-in-all")).toContainText(
        /11\s*in all/,
    );

    // Half a count apart: 1 and 2 and
    await page.getByTestId("ripple-gap-less").click();
    await expect(page.getByTestId("ripple-gap")).toContainText(/½\s*apart/);
    await expect.poll(() => counts(show)).toEqual(rippled(0.5, 4));
    await played(page);
    await expect(page.getByTestId("ripple-in-all")).toContainText("7½");
    await expect(page.getByTestId("ripple-count")).toHaveText([
        "1",
        "1&",
        "2",
        "2&",
        "3",
        "3&",
        "4",
        "4&",
    ]);

    // All there in 6: Enter keeps the number, and Ripple stays on
    const type = async (which: string, text: string) => {
        await page.getByTestId(`ripple-${which}-value`).click();
        await page.getByTestId(`ripple-${which}-value-input`).fill(text);
        await page.keyboard.press("Enter");
    };
    await type("in-all", "6");
    const arriveBy = (windows: number[][], last: number) => {
        expect(windows[0]).toEqual([0, 4]);
        expect(Math.max(...windows.map((w) => w[1]!))).toBe(last);
        const leave = windows.map((w) => w[0]!);
        for (let i = 1; i < leave.length; i++)
            expect(leave[i]! - leave[i - 1]!).toBeCloseTo((last - 4) / 7, 2);
    };
    await expect(async () => arriveBy(await counts(show), 6)).toPass();
    await expect(page.getByTestId("ripple-gap")).toContainText("0.3");
    await expect(clip(page)).toContainText("Ripple, 6 counts");

    // It holds as they go by twos, till counts apart are set
    await (await option(page, "together-more")).click();
    await expect(page.getByTestId("ripple-in-all")).toContainText("6");
    await expect(page.getByTestId("ripple-gap")).toContainText("0.7");
    await page.getByTestId("ripple-gap-more").click();
    await expect(page.getByTestId("ripple-in-all")).toContainText("7");
    await expect
        .poll(() => counts(show))
        .toEqual(
            LINE.map((_, i) => [Math.floor(i / 2), Math.floor(i / 2) + 4]),
        );

    // Escape in the box leaves the number, and the tool, as they were
    await page.getByTestId("ripple-in-all-value").click();
    await page.keyboard.type("20");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("ripple-in-all")).toContainText("7");
    await expect(page.getByTestId("ripple-bar")).toBeVisible();
});

test("on a page where nobody moves the bar says so, rather than how to draw a ripple", async ({
    show,
}) => {
    const { page } = show;
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 1");
    await waitForIdle(page);
    await page.keyboard.press("i");
    await expect(page.getByTestId("ripple-hint")).toContainText(
        "Move marchers on this page first",
    );
});

test("change: a count stepped just before going to another page is still this page's, and a box there is over nobody who stands still", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("i");
    await expect(page.getByTestId("ripple-hint")).toBeVisible();
    await rippleRight(page);
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
    await played(page);

    // Not `selectPage`, which waits for the flag's spots: with Ripple on the field shows the start
    const goTo = (name: string) =>
        page
            .getByRole("button", { name, exact: true })
            .and(page.locator("[data-timeline-range-page]"))
            .click();
    await (await option(page, "counts-more")).click();
    await goTo("Page 1");
    await expect.poll(() => counts(show)).toEqual(rippled(1, 5));

    // Nobody moves on Page 1, so there is nobody to draw a box over
    await waitForIdle(page);
    await expect(page.getByTestId("ripple-box")).toHaveCount(0);
    const there = await cornersOver(page);
    await drag(page, there.from, there.to);
    await expect(page.getByTestId("ripple-box")).toHaveCount(0);
    await goTo("Page 2");
    await expect(await option(page, "counts")).toContainText("5");
    expect(await counts(show)).toEqual(rippled(1, 5));

    // Nothing is left over to swallow the undo
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
});

test("change: Ripple is in the Paths tab beside Follow, and in the menu of the performers selected", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await page.getByTestId("toolbar-paths-tab").click();
    // The app opens at home, where nobody moves
    const button = page.getByTestId("toolbar-ripple");
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await rippleRight(page);
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
    await played(page);
    await button.click();
    await expect(page.getByTestId("ripple-bar")).toHaveCount(0);

    // Later, from those still selected: their counts are there to change
    const t1 = (await drawnMarchers(page)).find((m) => m.id === 1)!.screen;
    await page.mouse.click(t1.x, t1.y, { button: "right" });
    await page.getByTestId("field-menu-ripple").click();
    await expect(page.getByTestId("ripple-gap")).toContainText("1");
});

/** Opens Ripple with the bar `other` beside those selected: only Ripple's shows */
const openOver = async (page: Page, other: string) => {
    await expect(page.getByTestId(other)).toBeVisible();
    await page.keyboard.press("i");
    await expect(page.getByTestId("ripple-bar")).toBeVisible();
    await expect(page.getByTestId(other)).toHaveCount(0);
};

/** Puts Ripple away: the bar it stood in for is back */
const closeOver = async (page: Page, other: string) => {
    await page.getByTestId("ripple-done").click();
    await expect(page.getByTestId("ripple-bar")).toHaveCount(0);
    await expect(page.getByTestId(other)).toBeVisible();
};

test("change: the editor of a placed shape makes way for Ripple's bar, and is back once Ripple is put away", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+a");
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual(LINE);
    const at = (await drawnMarchers(page)).map((m) => m.screen);
    const x = at.map((p) => p.x);
    await page.keyboard.press("b");
    await drag(
        page,
        { x: Math.min(...x), y: at[0]!.y - 40 },
        { x: Math.max(...x), y: at[0]!.y + 40 },
    );
    await expect(page.getByTestId("shape-tool-readout")).toBeVisible();
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await openOver(page, "placed-box-readout");
    // Rippled, they are still the ones selected. Two at a time, all are in the shape by the flag
    await rippleRight(page);
    await played(page);
    await (await option(page, "together-more")).click();
    await expect(clip(page)).toContainText("Ripple, 7 counts");
    await played(page);
    await expect(page.getByTestId("placed-box-readout")).toHaveCount(0);
    await closeOver(page, "placed-box-readout");
});

test("change: a path's bar makes way for Ripple's, and is back once Ripple is put away", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+a");
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual(LINE);
    const [t1] = await drawnMarchers(page);
    await page.keyboard.press("p");
    await expect(page.getByTestId("path-pen-banner")).toBeVisible();
    await page.mouse.move(t1!.screen.x, t1!.screen.y - 60, { steps: 4 });
    await page.mouse.click(t1!.screen.x, t1!.screen.y - 60);
    await page.keyboard.press("Enter");
    await waitForIdle(page);
    await openOver(page, "path-editor");
    await closeOver(page, "path-editor");
});

/** Draws a path for the marchers selected with one corner at `corner`, and saves it */
const drawPath = async (page: Page, corner: Point) => {
    await page.keyboard.press("p");
    await expect(page.getByTestId("path-pen-banner")).toBeVisible();
    await page.mouse.move(corner.x, corner.y, { steps: 4 });
    await page.mouse.click(corner.x, corner.y);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("path-pen-banner")).toBeHidden();
    await waitForIdle(page);
};

/** Who walks a drawn path */
const onPaths = async (show: Show) =>
    (
        await show.query<{ id: number }>(
            `SELECT a.marcher_id AS id FROM timeline_lanes l
             JOIN timeline_assignments a
               ON a.transition_id = l.transition_id AND a.slot_index = l.slot_index
             ORDER BY a.marcher_id`,
        )
    ).map((r) => r.id);

test("change: performers in a ripple can be given a drawn path, alone or together, and performers on one can ripple", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("i");
    await rippleRight(page);
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
    await played(page);
    await page.keyboard.press("i");
    await expect(page.getByTestId("ripple-bar")).toBeHidden();

    // T1 is there long before the flag
    const [t1] = await drawnMarchers(page);
    await clickMarcher(page, "T1");
    await drawPath(page, { x: t1!.screen.x - 40, y: t1!.screen.y - 60 });
    await expect.poll(() => onPaths(show)).toEqual([1]);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => onPaths(show)).toEqual([]);

    // Everyone at once
    await page.keyboard.press("ControlOrMeta+a");
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual(LINE);
    await drawPath(page, { x: t1!.screen.x, y: t1!.screen.y - 60 });
    await expect.poll(() => onPaths(show)).toEqual(LINE);
    expect(await counts(show)).toEqual(rippled(1, 4));

    // Out of the ripple with their paths, and into a new one
    await page.keyboard.press("i");
    await page.getByTestId("ripple-remove").click();
    await expect.poll(() => counts(show)).toEqual([]);
    expect(await onPaths(show)).toEqual(LINE);
    await pull(page, "left", "right");
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
    expect(await onPaths(show)).toEqual(LINE);
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
});

/** Picks how the ripple is drawn: beside the marchers, or from the bar's menu once they ripple */
const drawWith = async (
    page: Page,
    way: "box" | "shape" | "point" | "order",
) => {
    const button = page.getByTestId(`ripple-way-${way}`);
    const menu = page.getByTestId("ripple-way-menu");
    await expect(menu.or(button)).toBeVisible();
    const rippled = await menu.isVisible();
    if (rippled) await menu.click();
    await button.click();
    if (rippled) await expect(button).toHaveCount(0);
    else await expect(button).toHaveAttribute("aria-pressed", "true");
};

test("change: the ways to draw a ripple come with the tool, in its bar on the field, and only Ripple is in the Paths tab", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await page.getByTestId("toolbar-paths-tab").click();
    const ripple = page.getByTestId("toolbar-ripple");
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await expect(page.getByTestId(/^toolbar-ripple-/)).toHaveCount(0);
    await expect(page.getByTestId(/^ripple-way-/)).toHaveCount(0);

    await ripple.click();
    await drawWith(page, "order");
    await expect(ripple).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("ripple-hint")).toContainText(
        "marcher to marcher",
    );

    // A drag from a performer is then a box
    await drawWith(page, "box");
    await waitForIdle(page);
    const [t1, t4] = await dotsOf(page, [1, 4]);
    await drag(page, t1!, { x: t4!.x + 6, y: t4!.y + 30 });
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual([1, 2, 3, 4]);
    expect(await counts(show)).toEqual([]);

    // The bar comes beside the box, over none of the marchers
    const boxOf = async (id: string) =>
        (await page.getByTestId(id).boundingBox())!;
    const gap = async () => {
        const [bar, box] = [
            await boxOf("ripple-bar"),
            await boxOf("ripple-box"),
        ];
        return Math.max(bar.y - box.y - box.height, box.y - bar.y - bar.height);
    };
    await expect.poll(gap).toBeLessThan(100);
    expect(await gap()).toBeGreaterThan(0);
    const bar = await boxOf("ripple-bar");
    for (const p of await dotsOf(page, LINE))
        expect(
            p.x > bar.x &&
                p.x < bar.x + bar.width &&
                p.y > bar.y &&
                p.y < bar.y + bar.height,
        ).toBe(false);

    // Put away, it opens the same way next time
    await drawWith(page, "shape");
    await ripple.click();
    await expect(page.getByTestId("ripple-bar")).toHaveCount(0);
    await ripple.click();
    await expect(page.getByTestId("ripple-way-shape")).toHaveAttribute(
        "aria-pressed",
        "true",
    );
});

/** A loop round performers `ids`, as screen points */
const loopRound = async (page: Page, ids: readonly number[]) => {
    const at = (await drawnMarchers(page))
        .filter((m) => ids.includes(m.id))
        .map((m) => m.screen);
    const x = at.map((p) => p.x);
    const y = at.map((p) => p.y);
    const [left, right] = [Math.min(...x) - 12, Math.max(...x) + 12];
    const [top, bottom] = [Math.min(...y) - 22, Math.max(...y) + 22];
    return [
        { x: left, y: top },
        { x: right, y: top },
        { x: right, y: bottom },
        { x: left, y: bottom },
        { x: left, y: top + 4 },
    ];
};

const circle = async (page: Page, ids: readonly number[]) => {
    await drawWith(page, "shape");
    const [first, ...rest] = await loopRound(page, ids);
    await page.mouse.move(first!.x, first!.y);
    await page.mouse.down();
    for (const p of rest) await page.mouse.move(p.x, p.y, { steps: 6 });
    await page.mouse.up();
};

test("change: they leave by twos and shuffled, and a group circled leaves and arrives on counts of its own", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("i");
    await expect(page.getByTestId("ripple-hint")).toBeVisible();
    await rippleRight(page);
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));

    // By twos, and back: the order inside each two isn't lost
    await (await option(page, "together-more")).click();
    const byTwos = LINE.map((id) => {
        const leave = Math.floor((id - 1) / 2);
        return [leave, leave + 4];
    });
    await expect.poll(() => counts(show)).toEqual(byTwos);
    await expect(await option(page, "together")).toContainText("2");
    await (await option(page, "together-less")).click();
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));

    // Shuffled: the same counts, given to others
    const sorted = async () =>
        (await counts(show)).sort((a, b) => a[0]! - b[0]!);
    await (await option(page, "shuffle")).click();
    await expect.poll(() => counts(show)).not.toEqual(rippled(1, 4));
    expect(await sorted()).toEqual(rippled(1, 4));
    await expect(page.getByTestId("ripple-gap")).toContainText("1");
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));

    // T3 to T5 circled: the first press has them leave together, on 3, and the next two arrive on 9
    await waitForIdle(page);
    await circle(page, [3, 4, 5]);
    await expect(page.getByTestId("ripple-picked")).toContainText("3 marchers");
    expect((await readField(page)).selection).toEqual([3, 4, 5]);
    await page.getByTestId("ripple-leave-more").click();
    await page.getByTestId("ripple-arrive-more").click();
    await page.getByTestId("ripple-arrive-more").click();
    const byHand = rippled(1, 4).map((w, i) =>
        [2, 3, 4].includes(i) ? [2, 8] : w,
    );
    await expect.poll(() => counts(show)).toEqual(byHand);
    await expect(page.getByTestId("ripple-leave")).toContainText("3");
    await expect(page.getByTestId("ripple-arrive")).toContainText("9");

    // One tapped, a count later
    const t8 = (await drawnMarchers(page)).find((m) => m.id === 8)!.screen;
    await page.mouse.click(t8.x, t8.y);
    await expect(page.getByTestId("ripple-picked")).toContainText("1 marcher");
    await page.getByTestId("ripple-leave-more").click();
    byHand[7] = [8, 12];
    await expect.poll(() => counts(show)).toEqual(byHand);

    // It goes back with the page, and the rest ripple on
    await page.getByTestId("ripple-remove").click();
    await expect.poll(() => counts(show)).toEqual(byHand.slice(0, 7));
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => counts(show)).toEqual(byHand);

    // Everyone again, their counts apart no longer one number
    await page.getByTestId("ripple-everyone").click();
    await expect(page.getByTestId("ripple-gap")).toContainText("–");
    expect((await readField(page)).selection).toEqual(LINE);
});

test("change: a group circled before anyone ripples gets counts of its own, and the next joins it", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("i");
    await expect(page.getByTestId("ripple-hint")).toBeVisible();
    await circle(page, [1, 2, 3, 4]);
    await expect(await option(page, "leave")).toContainText("1");
    await page.getByTestId("ripple-leave-more").click();
    await page.getByTestId("ripple-leave-more").click();
    await expect
        .poll(async () => (await counts(show)).map(([leave]) => leave))
        .toEqual([2, 2, 2, 2]);
    // Still about their own counts, though they are the whole ripple
    await expect(page.getByTestId("ripple-leave")).toContainText("3");

    await waitForIdle(page);
    await circle(page, [5, 6, 7, 8]);
    await (await option(page, "leave-more")).click();
    await expect
        .poll(async () => (await counts(show)).map(([leave]) => leave))
        .toEqual([2, 2, 2, 2, 1, 1, 1, 1]);
    // One ripple, so one bar in the timeline
    const moves = await show.query<{ n: number }>(
        `SELECT count(DISTINCT t.timeline_id) AS n FROM timeline_assignments a
         JOIN timeline_transitions t ON t.id = a.transition_id
         WHERE a.path_timing IS NOT NULL`,
    );
    expect(moves[0]!.n).toBe(1);
});

test("change: once the ripple has played, those circled are the ones drawn there", async ({
    show,
}) => {
    const { page } = show;
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("i");
    await expect(page.getByTestId("ripple-hint")).toBeVisible();
    await rippleRight(page);
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
    await expect(page.getByTestId("ripple-count")).toHaveCount(0);
    await played(page);
    await circle(page, [3, 4]);
    await expect(page.getByTestId("ripple-picked")).toContainText("2 marchers");
    expect((await readField(page)).selection).toEqual([3, 4]);
    expect(await counts(show)).toEqual(rippled(1, 4));
});

test("change: they stand where they leave from, go as the side hits them, and are back at the flag when Ripple is put away", async ({
    show,
}) => {
    const { page } = show;
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    const down = async () =>
        (await drawnMarchers(page)).map((m) => Math.round(m.y));
    const [start, flag] = [LINE.map(() => 300), LINE.map(() => 450)];
    await expect.poll(down).toEqual(flag);
    await page.keyboard.press("i");
    await expect.poll(down).toEqual(start);
    const { from, to } = await cornersOver(page);
    await drag(page, from, to);

    // Held halfway: the first four have gone, and the rest wait for it
    const [left, right] = [await grip(page, "left"), await grip(page, "right")];
    await expect(page.getByTestId("ripple-arrival")).toHaveCount(LINE.length);
    await page.mouse.move(left.x, left.y);
    await page.mouse.down();
    await page.mouse.move((left.x + right.x) / 2, left.y, { steps: 6 });
    await expect(page.getByTestId("ripple-count")).toHaveCount(4);
    await expect.poll(down).toEqual([...flag.slice(4), ...start.slice(4)]);
    // Put back, nobody has gone and nothing is written
    await page.mouse.move(left.x, left.y, { steps: 6 });
    await expect.poll(down).toEqual(start);
    await page.mouse.up();
    expect(await counts(show)).toEqual([]);

    // Let go halfway, the rest go on after them. The side sweeps again as it plays
    await drag(page, left, { x: (left.x + right.x) / 2, y: left.y });
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
    await expect(page.getByTestId("ripple-count")).toHaveCount(0);
    await expect(page.getByTestId("ripple-marker")).toHaveCount(1);
    await played(page);
    await expect.poll(down).toEqual(start);
    await page.getByTestId("ripple-done").click();
    await expectCanvasMatchesShow(show);
});

/** Where performers `ids` are drawn now, in that order */
const dotsOf = async (page: Page, ids: readonly number[]): Promise<Point[]> => {
    const all = await drawnMarchers(page);
    return ids.map((id) => all.find((m) => m.id === id)!.screen);
};

/** Drags from performer to performer through `ids` */
const drawThrough = async (page: Page, ids: readonly number[]) => {
    await drawWith(page, "order");
    const [first, ...rest] = await dotsOf(page, ids);
    await page.mouse.move(first!.x, first!.y);
    await page.mouse.down();
    for (const p of rest) await page.mouse.move(p.x, p.y, { steps: 8 });
    await page.mouse.up();
};

/** The line through them in order: Set order's own */
const orderLine = (page: Page) => page.getByTestId("marcherOrderOverlay");

const leavesOf = async (show: Show) =>
    (await counts(show)).map(([leave]) => leave!);

test("change: the order suggested is taken with a button and turned around, and a drag through some of them sends those first", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("i");
    const { from, to } = await cornersOver(page);
    await drag(page, from, to);
    await expect(page.getByTestId("ripple-side-left")).toBeVisible();
    await expect(page.getByTestId("ripple-suggested")).toHaveCount(0);
    // An order needs no box
    await drawWith(page, "order");
    await expect(page.getByTestId("ripple-box")).toHaveCount(0);
    await expect(page.getByTestId("ripple-suggested")).toHaveCount(LINE.length);
    await expect(orderLine(page)).toHaveAttribute("data-guessed", "true");
    await page.getByTestId("ripple-in-order").click();
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
    await played(page);
    await expect(orderLine(page)).toHaveAttribute("data-lines", "1");
    await expect(orderLine(page)).not.toHaveAttribute("data-guessed", "true");

    await (await option(page, "reverse")).click();
    await expect
        .poll(() => counts(show))
        .toEqual(rippled(1, 4, [...LINE].reverse()));
    await (await option(page, "reverse")).click();
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));

    // Up over the line and down onto T8, then T6: as in Set order they go first, and the rest
    // follow in the order they had
    await waitForIdle(page);
    const [t3, t8, t6] = await dotsOf(page, [3, 8, 6]);
    await page.mouse.move(t3!.x, t3!.y);
    await page.mouse.down();
    for (const p of [
        { x: t3!.x, y: t3!.y - 40 },
        { x: t8!.x, y: t8!.y - 40 },
        t8!,
        { x: t8!.x, y: t8!.y - 40 },
        { x: t6!.x, y: t6!.y - 40 },
        t6!,
    ])
        await page.mouse.move(p.x, p.y, { steps: 6 });
    await expect(page.getByTestId("ripple-count")).toHaveCount(3);
    await page.mouse.up();
    await expect
        .poll(() => counts(show))
        .toEqual(rippled(1, 4, [3, 8, 6, 1, 2, 4, 5, 7]));
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
});

/** The middle of the handle where both ends meet */
const meeting = async (page: Page): Promise<Point> => {
    const box = (await page.getByTestId("ripple-meeting").boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test("change: it goes from both ends to meet in the middle, or where the handle is dragged to, and is still so when opened again", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("i");
    await rippleRight(page);
    await expect.poll(() => leavesOf(show)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    await expect(page.getByTestId("ripple-meeting")).toHaveCount(0);

    await (await option(page, "both-ends")).click();
    await expect.poll(() => leavesOf(show)).toEqual([0, 1, 2, 3, 3, 2, 1, 0]);
    await played(page);
    await expect(page.getByTestId("ripple-in-all")).toContainText("7");

    // Over T7: the first end goes on to it, and the last waits
    const [t7] = await dotsOf(page, [7]);
    const from = await meeting(page);
    await drag(page, from, { x: t7!.x, y: from.y });
    await expect.poll(() => leavesOf(show)).toEqual([0, 1, 2, 3, 4, 5, 6, 5]);
    // One undo step for the whole drag
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => leavesOf(show)).toEqual([0, 1, 2, 3, 3, 2, 1, 0]);
    await waitForIdle(page);

    // The arrows move it by halves of a place, and nobody on the field
    await page.getByTestId("ripple-meeting").focus();
    await page.keyboard.press("ArrowLeft");
    await expect.poll(() => leavesOf(show)).toEqual([1, 2, 3, 4, 3, 2, 1, 0]);

    // Put away and opened again, it's read back from the line they stand in
    await page.getByTestId("ripple-done").click();
    await page.keyboard.press("i");
    await expect(page.getByTestId("ripple-meeting")).toBeVisible();
    await expect(await option(page, "together")).toContainText("1");

    // Turned around, out from where they'd meet
    await (await option(page, "reverse")).click();
    await expect.poll(() => leavesOf(show)).toEqual([3, 2, 1, 0, 1, 2, 3, 4]);

    // And from one end again
    await (await option(page, "both-ends")).click();
    await expect.poll(() => leavesOf(show)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    await expect(page.getByTestId("ripple-meeting")).toHaveCount(0);
});

test.describe("two lines", () => {
    // One across, and a shorter one well off to its right
    const twoAt = (y: number): SeedPosition[] =>
        LINE.map((id) =>
            id <= 5 ? [id, 420 + id * 40, y] : [id, 860, y - 240 + id * 40],
        );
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
            positions: [twoAt(300), twoAt(300), twoAt(520)],
        }),
    });
    test("change: go one after the other, then at once, and an arrow turns one of them round", async ({
        show,
    }) => {
        const { page } = show;
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expectCanvasMatchesShow(show);
        await selectPage(show, "Page 2");
        await waitForIdle(page);
        await page.keyboard.press("i");
        await rippleRight(page);
        await expect
            .poll(() => leavesOf(show))
            .toEqual([0, 1, 2, 3, 4, 5, 5, 5]);
        await expect(page.getByTestId("ripple-line")).toHaveCount(0);

        await (await option(page, "each-line")).click();
        await expect
            .poll(() => leavesOf(show))
            .toEqual([0, 1, 2, 3, 4, 0, 1, 2]);
        await expect(page.getByTestId("ripple-line")).toHaveCount(2);
        await expect(await option(page, "together")).toContainText("1");
        await expect(page.getByTestId("ripple-options-content")).toContainText(
            "At a time per line",
        );
        await played(page);

        await page.getByTestId("ripple-line").nth(1).click();
        await expect
            .poll(() => leavesOf(show))
            .toEqual([0, 1, 2, 3, 4, 2, 1, 0]);

        // Read back from the counts when opened again; one undo step each
        await page.getByTestId("ripple-done").click();
        await page.keyboard.press("i");
        await expect(page.getByTestId("ripple-line")).toHaveCount(2);
        await waitForIdle(page);
        await page.keyboard.press("ControlOrMeta+z");
        await expect
            .poll(() => leavesOf(show))
            .toEqual([0, 1, 2, 3, 4, 0, 1, 2]);
        await waitForIdle(page);
        await (await option(page, "each-line")).click();
        await expect(page.getByTestId("ripple-line")).toHaveCount(0);
        await expect
            .poll(() => leavesOf(show))
            .toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    });
});

test("change: a second wave sets off halfway down the line, and by as many as each wave has; a quick one is a sight ripple", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("i");
    await rippleRight(page);
    await expect.poll(() => leavesOf(show)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    await expect(await option(page, "every")).toHaveCount(0);
    await (await option(page, "waves")).click();
    await expect.poll(() => leavesOf(show)).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
    await expect(await option(page, "every-value")).toHaveText("4");
    await (await option(page, "every-less")).click();
    await expect.poll(() => leavesOf(show)).toEqual([0, 1, 2, 0, 1, 2, 0, 1]);
    await waitForIdle(page);

    // Still so when opened again
    await page.getByTestId("ripple-done").click();
    await page.keyboard.press("i");
    await expect(await option(page, "every-value")).toHaveText("3");
    await waitForIdle(page);
    await (await option(page, "waves")).click();
    await expect.poll(() => leavesOf(show)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);

    await expect(page.getByTestId("ripple-sight")).toHaveCount(0);
    await page.getByTestId("ripple-in-all-value").click();
    await page.getByTestId("ripple-in-all-value-input").fill("5");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("ripple-sight")).toBeVisible();
});

test("change: two who swap spots where the ripple leaves from trade their counts, and undo takes both back", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("i");
    await rippleRight(page);
    await expect.poll(() => leavesOf(show)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    await page.getByTestId("ripple-done").click();

    await selectPage(show, "Page 1");
    await waitForIdle(page);
    await clickMarcher(page, "T2");
    await clickMarcher(page, "T7", { add: true });
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual([2, 7]);
    await page.keyboard.press("ControlOrMeta+Shift+s");
    await expect.poll(() => leavesOf(show)).toEqual([0, 6, 2, 3, 4, 5, 1, 7]);
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => leavesOf(show)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    await expectCanvasMatchesShow(show);
});

test.describe("three pages", () => {
    test.use({
        seedSql: seedShowSql({
            beats: 48,
            pageStarts: [16, 24, 32],
            measureStarts: Array.from({ length: 12 }, (_, i) => 1 + i * 4),
            marchers: LINE.map((id) => ({
                id,
                section: "Trumpet",
                prefix: "T",
                order: id,
            })),
            positions: [lineAt(300), lineAt(300), lineAt(400), lineAt(500)],
        }),
    });
    test("change: the next page ripples the same way, setting off before the last one is there", async ({
        show,
    }) => {
        const { page } = show;
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expectCanvasMatchesShow(show);
        await selectPage(show, "Page 2");
        await waitForIdle(page);
        await page.keyboard.press("i");
        await rippleRight(page);
        await expect(await option(page, "next-page")).toBeVisible();
        await waitForIdle(page);
        await (await option(page, "next-page")).click();
        const wave = LINE.map((_, i) => i);
        const start = PAGE_2_START - 8;
        await expect
            .poll(async () =>
                (
                    await show.query<{ s: number }>(
                        `SELECT start_beat AS s FROM timeline_assignments
                         WHERE path_timing IS NOT NULL
                         ORDER BY start_beat, marcher_id`,
                    )
                ).map((r) => r.s),
            )
            .toEqual([
                ...wave.map((i) => start + i),
                ...wave.map((i) => PAGE_2_START + i),
            ]);
        // The tool went along, to the last page: there's no other to repeat it on
        await expect(page.getByTestId("ripple-gap-value")).toHaveText("1");
        await expect(await option(page, "next-page")).toHaveCount(0);
        await waitForIdle(page);
        await page.getByTestId("ripple-done").click();
        await expectCanvasMatchesShow(show);
    });
});

test("change: they leave in turn and arrive together, or leave together and arrive in turn, and it's still so when opened again", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("i");
    await rippleRight(page);
    await expect.poll(() => leavesOf(show)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);

    await option(page, "arrive-together");
    // Beside the bar or under it, and never over those it's about
    const boxOf = async (id: string) =>
        (await page.getByTestId(id).boundingBox())!;
    const panel = await boxOf("ripple-options-content");
    const bar = await boxOf("ripple-bar");
    const off = Math.max(
        panel.x - bar.x - bar.width,
        bar.x - panel.x - panel.width,
        panel.y - bar.y - bar.height,
    );
    expect(off).toBeGreaterThan(0);
    expect(off).toBeLessThan(20);
    const them = await boxOf("ripple-box");
    expect(
        panel.x >= them.x + them.width ||
            panel.x + panel.width <= them.x ||
            panel.y >= them.y + them.height ||
            panel.y + panel.height <= them.y,
    ).toBe(true);

    await (await option(page, "arrive-together")).click();
    await expect
        .poll(() => counts(show))
        .toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((leave) => [leave, 11]));
    await expect(page.getByTestId("ripple-options-content")).toContainText(
        "Counts for the last",
    );
    await expect(page.getByTestId("ripple-in-all")).toContainText("11");
    await played(page);
    await page.getByTestId("ripple-done").click();
    await page.keyboard.press("i");
    await expect(await option(page, "arrive-together")).toHaveAttribute(
        "aria-pressed",
        "true",
    );

    await (await option(page, "leave-together")).click();
    await expect
        .poll(() => counts(show))
        .toEqual([4, 5, 6, 7, 8, 9, 10, 11].map((arrive) => [0, arrive]));
    await expect(await option(page, "arrive-together")).toHaveAttribute(
        "aria-pressed",
        "false",
    );
    await played(page);

    await (await option(page, "leave-together")).click();
    await expect
        .poll(() => counts(show))
        .toEqual([0, 1, 2, 3, 4, 5, 6, 7].map((leave) => [leave, leave + 4]));
});

/** Turns Ripple on at Page 2, with nothing playing by itself */
const startRipple = async (show: Show) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("i");
    await expect(page.getByTestId("ripple-hint")).toBeVisible();
};

for (const ids of [[1, 2, 3, 4], [3]])
    test(`change: Leave is pressed again and again in the same spot for ${ids.length} in no ripple yet, though the first press makes one`, async ({
        show,
    }) => {
        const { page } = show;
        await startRipple(show);
        await circle(page, ids);
        const more = await (await option(page, "leave-more")).boundingBox();
        const at = {
            x: more!.x + more!.width / 2,
            y: more!.y + more!.height / 2,
        };
        for (const leave of [1, 2, 3]) {
            await page.mouse.click(at.x, at.y);
            // Written, and read again, before the next press
            await expect
                .poll(async () => (await counts(show)).map(([l]) => l))
                .toEqual(ids.map(() => leave));
            await waitForIdle(page);
        }
        expect((await readField(page)).selection).toEqual(ids);
        // Then they're some of a ripple, as any other
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("ripple-options-content")).toHaveCount(0);
        await expect(page.getByTestId("ripple-picked")).toBeVisible();
    });

test("change: a number typed on the bar is kept by Done, and by − and + beside it", async ({
    show,
}) => {
    const { page } = show;
    await startRipple(show);
    await rippleRight(page);
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
    const type = async (text: string) => {
        await page.getByTestId("ripple-gap-value").click();
        await page.getByTestId("ripple-gap-value-input").fill(text);
    };
    await type("3");
    await page.getByTestId("ripple-gap-less").click();
    await expect.poll(() => counts(show)).toEqual(rippled(2, 4));
    // From one number straight to the other
    await type("1");
    await page.getByTestId("ripple-in-all-value").click();
    await expect(page.getByTestId("ripple-in-all-value-input")).toBeFocused();
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
    await page.keyboard.press("Escape");
    await type("2");
    await page.getByTestId("ripple-done").click();
    await expect(page.getByTestId("ripple-bar")).toHaveCount(0);
    await expect.poll(() => counts(show)).toEqual(rippled(2, 4));
});

test("change: an option that can't apply isn't there, and is on again once it can", async ({
    show,
}) => {
    const { page } = show;
    await startRipple(show);
    await rippleRight(page);
    await (await option(page, "both-ends")).click();
    await expect(await option(page, "both-ends")).toHaveAttribute(
        "aria-pressed",
        "true",
    );
    await page.getByTestId("ripple-gap-less").click();
    await page.getByTestId("ripple-gap-less").click();
    await expect(page.getByTestId("ripple-gap-value")).toHaveText("0");
    await expect(await option(page, "both-ends")).toHaveCount(0);
    await page.getByTestId("ripple-gap-more").click();
    await expect(await option(page, "both-ends")).toHaveAttribute(
        "aria-pressed",
        "true",
    );
});

test("change: from the keyboard, Escape in an option's number leaves only the number, and Enter goes back to it", async ({
    show,
}) => {
    const { page } = show;
    await startRipple(show);
    await rippleRight(page);
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
    await page.getByTestId("ripple-options").focus();
    await page.keyboard.press("Enter");
    const panel = page.getByTestId("ripple-options-content");
    const number = panel.getByTestId("ripple-counts-value");
    await expect(panel).toBeVisible();
    await expect(panel.getByTestId("ripple-together-less")).toBeFocused();
    await number.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.type("7");
    await page.keyboard.press("Escape");
    await expect(number).toHaveText("4");
    await expect(number).toBeFocused();
    await expect(panel).toBeVisible();
    await page.keyboard.press("Enter");
    await page.keyboard.type("5");
    await page.keyboard.press("Enter");
    await expect.poll(() => counts(show)).toEqual(rippled(1, 5));
    await expect(number).toBeFocused();
    await expect(panel).toBeVisible();
});

test("change: with nobody selected, a drag from performer to performer ripples those it goes through", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("i");
    await expect(page.getByTestId("ripple-hint")).toBeVisible();
    await drawThrough(page, [6, 3]);
    await expect
        .poll(() => counts(show))
        .toEqual([
            [3, 7],
            [2, 6],
            [1, 5],
            [0, 4],
        ]);
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual([3, 4, 5, 6]);
});

test("change: a click picks who leaves first and the order follows the mouse to the next click, as in Set order; Backspace, Escape and undo let go of picks before anything else", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("i");
    await drawWith(page, "order");
    const at = await dotsOf(page, LINE);
    const begin = async () => {
        await page.mouse.click(at[5]!.x, at[5]!.y);
        await expect(page.getByTestId("ripple-remove-last")).toBeVisible();
        await page.mouse.move(at[3]!.x, at[3]!.y, { steps: 10 });
        await expect(page.getByTestId("ripple-count")).toHaveCount(3);
    };
    const below = { x: at[3]!.x, y: at[3]!.y + 40 };
    await begin();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("ripple-count")).toHaveCount(0);
    await expect(page.getByTestId("ripple-bar")).toBeVisible();
    await begin();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(page.getByTestId("ripple-count")).toHaveCount(0);
    await expect(page.getByTestId("ripple-bar")).toBeVisible();

    await begin();
    await page.keyboard.press("Backspace");
    await expect(page.getByTestId("ripple-count")).toHaveCount(2);
    // Beside the marchers, where the bar was: it's out of the way
    await page.mouse.click(below.x, below.y);
    await expect
        .poll(() => counts(show))
        .toEqual([
            [1, 5],
            [0, 4],
        ]);
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual([5, 6]);
});

test.describe("a ring", () => {
    const RING = Array.from({ length: 12 }, (_, i) => i + 1);
    const ringAt = (y: number): SeedPosition[] =>
        RING.map((id) => [
            id,
            700 + 90 * Math.sin((id * Math.PI) / 6),
            y - 90 * Math.cos((id * Math.PI) / 6),
        ]);
    test.use({
        seedSql: seedShowSql({
            beats: 48,
            pageStarts: [16, 32],
            measureStarts: Array.from({ length: 12 }, (_, i) => 1 + i * 4),
            marchers: RING.map((id) => ({
                id,
                section: "Trumpet",
                prefix: "T",
                order: id,
            })),
            positions: [ringAt(300), ringAt(300), ringAt(460)],
        }),
    });
    test("change: goes round from wherever the drag starts, and stays an order when it comes round", async ({
        show,
    }) => {
        const { page } = show;
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expectCanvasMatchesShow(show);
        await selectPage(show, "Page 2");
        await waitForIdle(page);
        await page.keyboard.press("i");
        await expect(page.getByTestId("ripple-hint")).toBeVisible();
        const round = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];
        await drawThrough(page, [...round, 4]);
        await expect
            .poll(() => leavesOf(show))
            .toEqual(RING.map((id) => round.indexOf(id)));
        await expect(orderLine(page)).toHaveAttribute("data-lines", "1");
    });
});

test.describe("a spiral", () => {
    /** Evenly along it, dealt out so nobody stands beside the next number */
    const SPIRAL = Array.from({ length: 24 }, (_, i) => i + 1);
    const PLACE = new Map(SPIRAL.map((id) => [id, (id * 7) % 24]));
    const TURNS = SPIRAL.reduce<number[]>(
        (at) => {
            const last = at[at.length - 1]!;
            return [...at, last + 30 / (14 * last)];
        },
        [2.5],
    );
    const spiralAt = (y: number): SeedPosition[] =>
        SPIRAL.map((id) => {
            const turn = TURNS[PLACE.get(id)!]!;
            return [
                id,
                700 + 14 * turn * Math.cos(turn),
                y + 14 * turn * Math.sin(turn),
            ];
        });
    test.use({
        seedSql: seedShowSql({
            beats: 48,
            pageStarts: [16, 32],
            measureStarts: Array.from({ length: 12 }, (_, i) => 1 + i * 4),
            marchers: SPIRAL.map((id) => ({
                id,
                section: "Trumpet",
                prefix: "T",
                order: id,
            })),
            positions: [spiralAt(280), spiralAt(280), spiralAt(400)],
        }),
    });
    test("change: goes along the curve from both ends, a line from each", async ({
        show,
    }) => {
        const { page } = show;
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expectCanvasMatchesShow(show);
        await selectPage(show, "Page 2");
        await waitForIdle(page);
        await page.keyboard.press("i");
        const { from, to } = await cornersOver(page, SPIRAL);
        await drag(page, from, to);
        await expect(page.getByTestId("ripple-side-left")).toBeVisible();
        await drawWith(page, "order");
        await page.getByTestId("ripple-in-order").click();
        /** Who leaves when, by their place along the spiral */
        const along = async () => {
            const leaves = await leavesOf(show);
            return SPIRAL.map(
                (_, place) =>
                    leaves[SPIRAL.findIndex((id) => PLACE.get(id) === place)],
            );
        };
        const one = SPIRAL.map((_, i) => i);
        await expect
            .poll(async () => {
                const now = await along();
                return now[0] === 0 ? now : [...now].reverse();
            })
            .toEqual(one);
        await played(page);
        await expect(orderLine(page)).toHaveAttribute("data-lines", "1");
        await (await option(page, "both-ends")).click();
        await expect
            .poll(along)
            .toEqual(one.map((i) => Math.min(i, SPIRAL.length - 1 - i)));
        await expect(orderLine(page)).toHaveAttribute("data-lines", "2");
        await expect(page.getByTestId("ripple-meeting")).toBeVisible();
    });
});

test.describe("a block", () => {
    /** Four ranks of six, two steps apart */
    const BLOCK = Array.from({ length: 24 }, (_, i) => i + 1);
    const blockAt = (y: number): SeedPosition[] =>
        BLOCK.map((id) => [
            id,
            600 + ((id - 1) % 6) * 40,
            y + Math.floor((id - 1) / 6) * 40,
        ]);
    test.use({
        seedSql: seedShowSql({
            beats: 48,
            pageStarts: [16, 32],
            measureStarts: Array.from({ length: 12 }, (_, i) => 1 + i * 4),
            marchers: BLOCK.map((id) => ({
                id,
                section: "Trumpet",
                prefix: "T",
                order: id,
            })),
            positions: [blockAt(200), blockAt(200), blockAt(420)],
        }),
    });
    test("change: goes file by file, then by threes the whole way through, and rank by rank from the front", async ({
        show,
    }) => {
        const { page } = show;
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expectCanvasMatchesShow(show);
        await selectPage(show, "Page 2");
        await waitForIdle(page);
        await page.keyboard.press("i");
        await rippleRight(page, BLOCK);
        const leaves = async () =>
            (await counts(show)).map(([leave]) => leave!);
        await expect.poll(leaves).toEqual(BLOCK.map((id) => (id - 1) % 6));
        await expect(await option(page, "together")).toContainText("4");

        // Eight threes, each three standing next to each other
        await (await option(page, "together-less")).click();
        await expect.poll(async () => Math.max(...(await leaves()))).toBe(7);
        const now = await leaves();
        for (let step = 0; step < 8; step++)
            expect(now.filter((leave) => leave === step)).toHaveLength(3);

        // Three at a time still, from the front
        await waitForIdle(page);
        await pull(page, "bottom", "top");
        await expect
            .poll(async () => (await leaves()).slice(18, 24))
            .toEqual([0, 0, 0, 1, 1, 1]);
    });

    test("change: a drag out from a point sends them off ring by ring, and turned around it closes in", async ({
        show,
    }) => {
        const { page } = show;
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expectCanvasMatchesShow(show);
        await selectPage(show, "Page 2");
        await waitForIdle(page);
        await page.getByTestId("toolbar-paths-tab").click();
        await page.getByTestId("toolbar-ripple").click();
        await drawWith(page, "point");
        await expect(page.getByTestId("ripple-hint")).toContainText("drag out");
        await waitForIdle(page);

        // From the third of the second rank, a little way out: the ring goes on by itself
        const ranks = async () => {
            const now = (await counts(show)).map(([leave]) => leave!);
            return [0, 6, 12, 18].map((i) => now.slice(i, i + 6).join(""));
        };
        const [from, beside] = await dotsOf(page, [9, 10]);
        const reach = beside!.x - from!.x;
        await page.mouse.move(from!.x, from!.y);
        await page.mouse.down();
        await page.mouse.move(from!.x, from!.y + reach * 1.6, { steps: 8 });
        await expect(page.getByTestId("ripple-marker")).toBeVisible();
        await expect(page.getByTestId("ripple-box")).toHaveCount(0);
        await page.mouse.up();
        await expect
            .poll(ranks)
            .toEqual(["211123", "210123", "211123", "322234"]);
        await played(page);

        // It has no two ends, so that isn't offered
        await expect(await option(page, "both-ends")).toHaveCount(0);
        await (await option(page, "reverse")).click();
        await expect
            .poll(ranks)
            .toEqual(["233321", "234321", "233321", "122210"]);

        // Dropped again somewhere else, and one undo step
        await waitForIdle(page);
        const [corner, far] = await dotsOf(page, [1, 24]);
        await drag(page, corner!, far!);
        await expect.poll(async () => (await ranks())[0]).toBe("012345");
        await waitForIdle(page);
        await page.keyboard.press("ControlOrMeta+z");
        await expect
            .poll(ranks)
            .toEqual(["233321", "234321", "233321", "122210"]);
    });

    test("change: a box turned by its knob sends them off on that slant", async ({
        show,
    }) => {
        const { page } = show;
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expectCanvasMatchesShow(show);
        await selectPage(show, "Page 2");
        await waitForIdle(page);
        await page.keyboard.press("i");
        const { from, to } = await cornersOver(page, BLOCK);
        await drag(page, from, to);
        const left = await grip(page, "left");
        const right = await grip(page, "right");
        const middle = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
        const box = (await page
            .getByTestId("ripple-knob")
            .locator("circle")
            .first()
            .boundingBox())!;
        const knob = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        // An eighth of a turn, clockwise
        const away = middle.y - knob.y;
        await drag(page, knob, {
            x: middle.x + away * Math.SQRT1_2,
            y: middle.y - away * Math.SQRT1_2,
        });
        await expect
            .poll(async () => {
                const [l, r] = [
                    await grip(page, "left"),
                    await grip(page, "right"),
                ];
                return Math.round(
                    (Math.atan2(r.y - l.y, r.x - l.x) * 180) / Math.PI,
                );
            })
            .toBe(45);
        expect(await counts(show)).toEqual([]);
        await pull(page, "left", "right");
        // T1's corner first, then a diagonal at a time
        await expect
            .poll(() => leavesOf(show))
            .toEqual(
                BLOCK.map((id) => ((id - 1) % 6) + Math.floor((id - 1) / 6)),
            );
        // It is still turned, to pull another side of
        await played(page);
        await pull(page, "right", "left");
        await expect
            .poll(() => leavesOf(show))
            .toEqual(
                BLOCK.map(
                    (id) => 8 - ((id - 1) % 6) - Math.floor((id - 1) / 6),
                ),
            );
    });

    test("change: a shape drawn by hand sends them off along its own edge", async ({
        show,
    }) => {
        const { page } = show;
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expectCanvasMatchesShow(show);
        await selectPage(show, "Page 2");
        await waitForIdle(page);
        await page.keyboard.press("i");
        await expect(page.getByTestId("ripple-hint")).toBeVisible();
        await drawWith(page, "shape");
        // An arrow pointing left round the block
        const [front, back, rear] = await dotsOf(page, [1, 19, 24]);
        const [first, ...rest] = [
            { x: rear!.x + 30, y: front!.y - 30 },
            { x: front!.x - 20, y: front!.y - 30 },
            { x: front!.x - 100, y: (front!.y + back!.y) / 2 },
            { x: front!.x - 20, y: back!.y + 30 },
            { x: rear!.x + 30, y: back!.y + 30 },
            { x: rear!.x + 30, y: front!.y - 26 },
        ];
        await page.mouse.move(first!.x, first!.y);
        await page.mouse.down();
        for (const p of rest) await page.mouse.move(p.x, p.y, { steps: 8 });
        await page.mouse.up();
        await expect
            .poll(async () => (await readField(page)).selection)
            .toEqual(BLOCK);
        await expect(page.getByTestId("ripple-shape")).toBeVisible();
        await pull(page, "left", "right");
        await expect.poll(async () => (await leavesOf(show)).length).toBe(24);
        const now = await leavesOf(show);
        const leave = (id: number) => now[id - 1]!;
        // In each file the outer ranks go before the middle ones, alike above and below
        expect(leave(1)).toBeLessThan(leave(7));
        expect(leave(1)).toBe(leave(19));
        expect(leave(7)).toBe(leave(13));
        expect(leave(1)).toBeLessThan(leave(2));
        await expect(page.getByTestId("ripple-shape")).toBeVisible();
    });
});

/** No room under the bar, so it goes over them */
test.describe("a block low on the field", () => {
    const BLOCK = Array.from({ length: 30 }, (_, i) => i + 1);
    const blockAt = (y: number): SeedPosition[] =>
        BLOCK.map((id) => [
            id,
            600 + ((id - 1) % 6) * 40,
            y + Math.floor((id - 1) / 6) * 40,
        ]);
    test.use({
        seedSql: seedShowSql({
            beats: 48,
            pageStarts: [16, 32],
            measureStarts: Array.from({ length: 12 }, (_, i) => 1 + i * 4),
            marchers: BLOCK.map((id) => ({
                id,
                section: "Trumpet",
                prefix: "T",
                order: id,
            })),
            positions: [blockAt(440), blockAt(440), blockAt(120)],
        }),
    });
    /** The panel `id` is in the window, and over which performers */
    const covered = async (page: Page, id: string) => {
        const { width, height } = page.viewportSize()!;
        const box = (await page.getByTestId(id).boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
        return (await drawnMarchers(page))
            .filter(
                ({ screen: { x, y } }) =>
                    x > box.x - 6 &&
                    x < box.x + box.width + 6 &&
                    y > box.y - 6 &&
                    y < box.y + box.height + 6,
            )
            .map((m) => m.id);
    };
    for (const [width, height] of [
        [820, 1180],
        [1280, 800],
        [1440, 900],
        [1600, 1000],
    ] as const)
        test(`change: neither the options nor the ways open over them at ${width} × ${height}`, async ({
            show,
        }) => {
            const { page } = show;
            await startRipple(show);
            await rippleRight(page, BLOCK);
            // On its side only now: there the page's name, which says it's chosen, isn't shown
            await page.setViewportSize({ width, height });
            await waitForIdle(page);
            await option(page, "together");
            expect(await covered(page, "ripple-options-content")).toEqual([]);
            await page.keyboard.press("Escape");
            await page.getByTestId("ripple-way-menu").click();
            await expect(page.getByTestId("ripple-ways-content")).toBeVisible();
            expect(await covered(page, "ripple-ways-content")).toEqual([]);
        });

    test("change: the options stay in the window, and off them, as it is turned or made smaller", async ({
        show,
    }) => {
        const { page } = show;
        await page.setViewportSize({ width: 1440, height: 900 });
        await startRipple(show);
        await rippleRight(page, BLOCK);
        await option(page, "together");
        for (const [width, height] of [
            [1100, 700],
            [820, 1180],
            [1180, 820],
        ] as const) {
            await page.setViewportSize({ width, height });
            await waitForIdle(page);
            await expect(async () => {
                const over = await covered(page, "ripple-options-content");
                // The smallest has no room off them all
                if (width > 1100 || height > 700) expect(over).toEqual([]);
            }).toPass({ timeout: 5_000 });
        }
    });
});

test.describe("by finger", () => {
    test.use({ touchScreen: true });
    test("change: a finger draws the order through them", async ({ show }) => {
        const { page } = show;
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expectCanvasMatchesShow(show);
        await selectPage(show, "Page 2");
        await waitForIdle(page);
        await page.keyboard.press("i");
        await expect(page.getByTestId("ripple-hint")).toBeVisible();
        await drawWith(page, "order");
        const [t8, t1] = await dotsOf(page, [8, 1]);
        await touchDrag(page, t8!, t1!);
        await expect
            .poll(() => counts(show))
            .toEqual(rippled(1, 4, [...LINE].reverse()));
    });
    test("change: a finger taps who leaves first, next and last, and Done sends them off", async ({
        show,
    }) => {
        const { page } = show;
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expectCanvasMatchesShow(show);
        await selectPage(show, "Page 2");
        await waitForIdle(page);
        await page.keyboard.press("i");
        await drawWith(page, "order");
        for (const p of await dotsOf(page, [4, 2, 7]))
            await page.touchscreen.tap(p.x, p.y);
        await expect(page.getByTestId("ripple-count")).toHaveCount(3);
        await page.getByTestId("ripple-done").click();
        await expect
            .poll(() => counts(show))
            .toEqual([
                [1, 5],
                [0, 4],
                [2, 6],
            ]);
        await expect(page.getByTestId("ripple-bar")).toBeVisible();
    });
    test("change: a finger drags a ring out from a point", async ({ show }) => {
        const { page } = show;
        await expectCanvasMatchesShow(show);
        await selectPage(show, "Page 2");
        await waitForIdle(page);
        await page.getByTestId("toolbar-paths-tab").tap();
        await page.getByTestId("toolbar-ripple").tap();
        await page.getByTestId("ripple-way-point").tap();
        await expect(page.getByTestId("ripple-hint")).toBeVisible();
        await waitForIdle(page);
        const [from, to] = await dotsOf(page, [3, 5]);
        await touchDrag(page, from!, to!);
        await expect
            .poll(async () => (await counts(show)).map(([leave]) => leave))
            .toEqual([2, 1, 0, 1, 2, 3, 4, 5]);
    });

    test("change: a finger draws the box and pulls it", async ({ show }) => {
        const { page } = show;
        await expectCanvasMatchesShow(show);
        await selectPage(show, "Page 2");
        await waitForIdle(page);
        await page.keyboard.press("i");
        await expect(page.getByTestId("ripple-hint")).toBeVisible();
        const { from, to } = await cornersOver(page);
        await touchDrag(page, from, to);
        await touchDrag(
            page,
            await grip(page, "left"),
            await grip(page, "right"),
        );
        await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
        // It plays once, and the counts come back when it is over
        await expect(page.getByTestId("ripple-count")).toHaveCount(0);
        await played(page);
    });
});

test.describe("in Basic", () => {
    test.use({ appSettings: { optOutAnalytics: true, editorMode: "basic" } });
    test("change: its bar is in the timeline, and dragging it moves everyone's counts", async ({
        show,
    }) => {
        const { page } = show;
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expectCanvasMatchesShow(show);
        await expect(page.getByTestId("timeline-clip")).toHaveCount(0);
        await selectPage(show, "Page 2");
        await waitForIdle(page);
        await page.keyboard.press("i");
        await rippleRight(page);
        await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
        await expect(page.getByTestId("timeline-clip")).toHaveCount(1);
        await expect(clip(page)).toContainText("Ripple, 11 counts");
        await page.getByTestId("ripple-done").click();

        const box = (await clip(page).boundingBox())!;
        const count = box.width / 11;
        const y = box.y + box.height / 2;
        // Off the lines the playhead and the flags draw through it
        const x = box.x + count * 9.5;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + count * 2, y, { steps: 10 });
        await page.mouse.up();
        await expect
            .poll(() => counts(show))
            .toEqual(rippled(1, 4).map(([s, e]) => [s! + 2, e! + 2]));
    });
});

test.describe("in Basic, running past its page", () => {
    test.use({
        appSettings: { optOutAnalytics: true, editorMode: "basic" },
        seedSql: seedShowSql({
            beats: 16,
            pageStarts: [1, 9],
            measureStarts: [1, 5, 9, 13],
            marchers: LINE.map((id) => ({
                id,
                section: "Trumpet",
                prefix: "T",
                order: id,
            })),
            positions: [lineAt(300), lineAt(450), lineAt(450)],
        }),
    });
    test("change: the next page is placed as usual, and the last one still finishes the ripple first", async ({
        show,
    }) => {
        const { page } = show;
        await page.emulateMedia({ reducedMotion: "reduce" });
        await expectCanvasMatchesShow(show);
        await selectPage(show, "Page 1");
        await waitForIdle(page);
        await page.keyboard.press("i");
        await rippleRight(page);
        // T8 leaves on the page's last count, and arrives three counts into the next
        const last = async () =>
            await show.query<{ s: number; e: number; x: number; y: number }>(
                `SELECT a.start_beat AS s, a.end_beat AS e, d.x, d.y
                 FROM timeline_assignments a
                 JOIN timeline_slot_destinations d
                   ON d.transition_id = a.transition_id
                  AND d.slot_index = a.slot_index
                 WHERE a.marcher_id = 8 AND a.path_timing IS NOT NULL`,
            );
        await expect.poll(async () => (await last()).length).toBe(1);
        const ripple = await last();
        // Page 1's flag is at 9
        expect(ripple[0]!.e).toBe(12);
        await page.getByTestId("ripple-done").click();
        await page.keyboard.press("Escape");

        await selectPage(show, "Page 2");
        await waitForIdle(page);
        const dot = async () =>
            (await drawnMarchers(page)).find((m) => m.id === 8)!.screen;
        const at = await dot();
        await drag(page, at, { x: at.x, y: at.y - 60 });
        await waitForIdle(page);
        await expect
            .poll(async () => Math.round((await dot()).y - at.y))
            .toBeLessThan(-40);
        expect(await last()).toEqual(ripple);
    });
});
