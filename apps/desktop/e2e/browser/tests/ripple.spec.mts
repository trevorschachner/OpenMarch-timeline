import type { Page } from "@playwright/test";
import { test, expect, type Show } from "../fixtures.mjs";
import {
    drawnMarchers,
    expectCanvasMatchesShow,
    readField,
    selectPage,
    selectedDrillNumbers,
    touchDrag,
    waitForIdle,
} from "../app.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";

// The Ripple tool (docs/timeline/ui.md UI-29): Ripple (I) on, a swipe across a line of performers
// sends them to the page one after another, a count apart and four counts each, and plays it. The
// bar on the field changes those two counts, swiping the other way turns it round, Remove ripple
// puts everyone back with the page, and each is one undo step. A finger does the same.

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
    const rows = await show.query<{ id: number; s: number; e: number }>(
        `SELECT a.marcher_id AS id, a.start_beat AS s, a.end_beat AS e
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

/** The line's ends on screen, as drawn now, a little below it */
const swipeEnds = async (page: Page) => {
    const drawn = await drawnMarchers(page);
    const first = drawn.find((m) => m.id === 1)!.screen;
    const last = drawn.find((m) => m.id === 8)!.screen;
    return {
        from: { x: first.x - 12, y: first.y + 3 },
        to: { x: last.x + 12, y: last.y + 3 },
    };
};

const swipe = async (
    page: Page,
    from: { x: number; y: number },
    to: { x: number; y: number },
) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.mouse.up();
};

/** The playback the swipe starts has ended, back on the page */
const played = (page: Page) =>
    expect
        .poll(() => page.locator('[data-testid="ripple-count"]').count(), {
            timeout: 20_000,
        })
        .toBeGreaterThan(0);

/** The ripple's bar in the timeline */
const clip = (page: Page) => page.getByTestId("timeline-clip").last();

test("change: swiping across a line sends it off one count after another; the bar changes the counts, a swipe back turns it round, and Remove ripple takes it out", async ({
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
    const { from, to } = await swipeEnds(page);
    await swipe(page, from, to);
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
    // Nobody was selected: those it swiped over are now
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual(LINE);
    await played(page);
    // 8 performers, a count apart, 4 each
    await expect(clip(page)).toContainText("Ripple, 11 counts");

    // Two counts apart, five counts each: each press shows at once, and they are one undo step
    await page.getByTestId("ripple-gap-more").click();
    await page.getByTestId("ripple-counts-more").click();
    await expect.poll(() => counts(show)).toEqual(rippled(2, 5));
    await played(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));

    // Back the other way
    await waitForIdle(page);
    await swipe(page, to, from);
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

test("change: a count stepped just before going to another page is still this page's, and a swipe there ripples nobody who stands still", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await page.keyboard.press("i");
    await expect(page.getByTestId("ripple-hint")).toBeVisible();
    const { from, to } = await swipeEnds(page);
    await swipe(page, from, to);
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
    await played(page);

    await page.getByTestId("ripple-counts-more").click();
    await selectPage(show, "Page 1");
    await expect.poll(() => counts(show)).toEqual(rippled(1, 5));

    // Nobody moves on Page 1, so there is nothing for a swipe to do, here or back on Page 2
    await waitForIdle(page);
    const there = await swipeEnds(page);
    await swipe(page, there.from, there.to);
    await selectPage(show, "Page 2");
    await expect(page.getByTestId("ripple-bar")).toContainText(
        /5\s*counts each/,
    );
    expect(await counts(show)).toEqual(rippled(1, 5));

    // Nothing is left over to swallow the undo
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
});

test("change: Ripple is a button on the field, and in the menu of the performers selected", async ({
    show,
}) => {
    const { page } = show;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expectCanvasMatchesShow(show);
    // The app opens on another tab than Paths, at home, where nobody moves
    const button = page.getByTestId("field-ripple");
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
    await selectPage(show, "Page 2");
    await waitForIdle(page);
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    const { from, to } = await swipeEnds(page);
    await swipe(page, from, to);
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

test.describe("by finger", () => {
    test.use({ touchScreen: true });
    test("change: a finger's swipe ripples them", async ({ show }) => {
        const { page } = show;
        await expectCanvasMatchesShow(show);
        await selectPage(show, "Page 2");
        await waitForIdle(page);
        await page.keyboard.press("i");
        await expect(page.getByTestId("ripple-hint")).toBeVisible();
        const { from, to } = await swipeEnds(page);
        await touchDrag(page, from, to);
        await expect.poll(() => counts(show)).toEqual(rippled(1, 4));
        // It plays once, and the counts come back when it is over
        await expect(page.getByTestId("ripple-count")).toHaveCount(0);
        await played(page);
    });
});

test.describe("on a tablet", () => {
    test.use({
        touchScreen: true,
        initScript: "localStorage.setItem('openmarch:inputMode', 'touch');",
    });
    test("Ripple's button on the field gives way where the field is too short for it", async ({
        show,
    }) => {
        const { page } = show;
        const button = page.getByTestId("field-ripple");
        await page.setViewportSize({ width: 1180, height: 820 });
        await waitForIdle(page);
        await expect(button).toBeVisible();
        const box = (await button.boundingBox())!;
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
        await page.setViewportSize({ width: 744, height: 500 });
        await waitForIdle(page);
        await expect(button).toBeHidden();
        await expect(page.getByTestId("field-display-bar")).toBeVisible();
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
        const { from, to } = await swipeEnds(page);
        await swipe(page, from, to);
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
        const { from, to } = await swipeEnds(page);
        await swipe(page, from, to);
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
        await swipe(page, at, { x: at.x, y: at.y - 60 });
        await waitForIdle(page);
        await expect
            .poll(async () => Math.round((await dot()).y - at.y))
            .toBeLessThan(-40);
        expect(await last()).toEqual(ripple);
    });
});
