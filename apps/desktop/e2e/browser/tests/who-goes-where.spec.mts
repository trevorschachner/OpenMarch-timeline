import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures.mjs";
import {
    drawnMarchers,
    expectCanvasMatchesShow,
    readField,
    selectPage,
    tap,
    touchDrag,
    waitForIdle,
} from "../app.mjs";
import { fieldGrid, savedPositions } from "../positions.mjs";
import { seedShowSql, type SeedPosition } from "../seed.mjs";
import type { FieldTestShapeOverlay } from "../../../src/field/fieldTestApi";

// Who goes where (docs/timeline/research/shapes/09-who-goes-where.md): the
// menu lists every option and greys out the ones that don't fit with the
// reason. By hand (W) corrects the walks the option drew: one spot is
// marked, a click on a marcher sends them there, a drag from a marcher onto a
// spot trades (Shift slides), Tab takes the run guessed after two clicks,
// Backspace takes a change back, the menu starts over from an option, and
// Enter ends picking and then places.

// Six trumpets in a column, all in view.
const HOME: SeedPosition[] = [
    [1, 600, 200],
    [2, 600, 240],
    [3, 600, 280],
    [4, 600, 320],
    [5, 600, 360],
    [6, 600, 400],
];
const ALL = HOME.map(([id]) => id);

test.use({
    seedSql: seedShowSql({
        beats: 48,
        pageStarts: [16, 32],
        measureStarts: Array.from({ length: 12 }, (_, i) => 1 + i * 4),
        marchers: HOME.map(([id]) => ({
            id,
            section: "Trumpet",
            prefix: "T",
            order: id,
        })),
        positions: [HOME, HOME, HOME],
    }),
    allowedPageErrors: [/Audio worklet error/],
});

test.beforeEach(async ({ show }) => {
    await expectCanvasMatchesShow(show);
});

type Point = { x: number; y: number };
const CLOSE = 1e-3;

async function toScreen(page: Page, p: Point): Promise<Point> {
    const [marcher] = await drawnMarchers(page);
    const { zoom } = (await readField(page)).viewport;
    return {
        x: marcher.screen.x + (p.x - marcher.x) * zoom,
        y: marcher.screen.y + (p.y - marcher.y) * zoom,
    };
}

async function shapeOverlay(page: Page): Promise<FieldTestShapeOverlay> {
    await page.waitForFunction(
        () => window.fieldTest!.shapeOverlay!()?.gliding !== true,
    );
    return (await page.evaluate(() => window.fieldTest!.shapeOverlay!()))!;
}

async function drag(page: Page, from: Point, to: Point, steps = 12) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps });
    await page.mouse.up();
}

async function clickAt(page: Page, p: Point) {
    const s = await toScreen(page, p);
    await page.mouse.click(s.x, s.y);
}

const home = (id: number): Point => {
    const [, x, y] = HOME.find(([m]) => m === id)!;
    return { x, y };
};

type Walk = { from: Point; to: Point; hand: boolean };
const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < CLOSE;

/** Every walk drawn while picking by hand, in field units, and whether it's set by hand */
const pickWalks = (page: Page): Promise<Walk[]> =>
    page.getByTestId("fieldShapePickWalk").evaluateAll((els) =>
        els.map((e) => ({
            from: {
                x: Number(e.getAttribute("x1")),
                y: Number(e.getAttribute("y1")),
            },
            to: {
                x: Number(e.getAttribute("x2")),
                y: Number(e.getAttribute("y2")),
            },
            hand: e.getAttribute("data-hand") === "true",
        })),
    );

/** Which of `spots` each marcher walks to while picking, by id; -1 for a walk not drawn */
async function spotsNow(page: Page, spots: Point[]) {
    const walks = await pickWalks(page);
    return new Map(
        ALL.map((id) => {
            const walk = walks.find((w) => near(w.from, home(id)));
            return [
                id,
                walk ? spots.findIndex((s) => near(s, walk.to)) : -1,
            ] as const;
        }),
    );
}

/** Where the marked spot's ring is, in field units */
const markAt = (page: Page): Promise<Point> =>
    page.getByTestId("fieldShapePickMark").evaluate((e) => ({
        x: Number(e.getAttribute("cx")),
        y: Number(e.getAttribute("cy")),
    }));

/** Selects everyone and draws a line of six spots, left to right; the spots, left to right */
async function drawLine(page: Page, cf: Point, S: number): Promise<Point[]> {
    await page.keyboard.press("ControlOrMeta+a");
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual(ALL);
    await page.keyboard.press("l");
    const y = cf.y - 10 * S;
    await drag(
        page,
        await toScreen(page, { x: cf.x - 12 * S, y }),
        await toScreen(page, { x: cf.x - 2 * S, y }),
    );
    const drawn = await shapeOverlay(page);
    expect(drawn.spots).toHaveLength(ALL.length);
    return [...drawn.spots].sort((a, b) => a.x - b.x);
}

test("change: the menu greys out what doesn't fit; by hand, a click sends a marcher to the marked spot, Tab takes the guessed run, a drag trades, Shift slides, and Enter places", async ({
    show,
}) => {
    const { page } = show;
    const grid = await fieldGrid(show);
    const S = grid.pixelsPerStep;
    const spots = await drawLine(page, grid.centerFront, S);

    // Every option is listed; with no order set, Keep order and Inside out are
    // greyed out, and one section greys out Within sections: each says what it
    // does and why it doesn't fit in a tip behind its ?, and no option has
    // words under its name
    await page.getByTestId("shape-order").click();
    await expect(
        page
            .getByTestId("shape-order-content")
            .getByRole("menuitemradio")
            .locator("[data-label]"),
    ).toHaveText([
        "Best fit",
        "Least travel",
        "Keep order",
        "Reverse order",
        "Inside out",
        "Zipper",
        "Within sections",
        "By hand",
    ]);
    await expect(page.getByTestId("shape-order-keep")).toHaveAttribute(
        "aria-disabled",
        "true",
    );
    await expect(page.getByTestId("shape-order-inside-note")).toHaveCount(0);
    await expect(page.getByTestId("shape-order-keep-tip-icon")).toBeVisible();
    await page.getByTestId("shape-order-keep").hover();
    await expect(page.getByTestId("shape-order-keep-tip")).toContainText(
        "These marchers have no order yet",
    );
    await page.getByTestId("shape-order-sections").hover();
    await expect(page.getByTestId("shape-order-keep-tip")).toBeHidden();
    await expect(page.getByTestId("shape-order-sections-tip")).toContainText(
        "Everyone here is in one section",
    );
    // By hand is an option of its own, its tip a pointer clicking marchers
    // onto the marked spot
    await page.getByTestId("shape-order-hand").hover();
    await expect(page.getByTestId("shape-order-hand-tip")).toContainText(
        "Manually defined",
    );
    // (the tip's content is there twice: once for screen readers)
    await expect(
        page.getByTestId("shape-order-hand-animation-pointer").first(),
    ).toBeVisible();
    await expect(page.getByTestId("shape-order-readout")).toBeVisible();
    // Under the biggest step and crossing paths: who passes within a step
    await expect(
        page.getByTestId("shape-order-readout-collisions"),
    ).toContainText(/within a step/);
    // A new shape opens on Best fit, the first option, with a walking picture
    await expect(page.getByTestId("shape-order")).toHaveAttribute(
        "data-value",
        "fit",
    );
    await expect(page.getByTestId("shape-order-fit")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    await page.getByTestId("shape-order-fit").hover();
    await expect(page.getByTestId("shape-order-fit-tip")).toContainText(
        "Turns the form to face the new shape",
    );
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("shape-order-content")).toBeHidden();

    // W (By hand's key): picking by hand
    await page.keyboard.press("w");
    const bar = page.getByTestId("shape-pick-bar");
    await expect(bar).toBeVisible();
    // It shows up where it goes, not swinging over from the editor's place
    const shownAt = await bar.boundingBox();
    await page.waitForTimeout(400);
    expect(await bar.boundingBox()).toEqual(shownAt);
    // Its own bar in place of the editor's rows: the Who goes where menu, which
    // says By hand, Preview, Undo and Done. No Start over, no standing words.
    // The bar doesn't fade with the pointer away from the shape
    await expect(page.getByTestId("shape-tool-readout-bar")).toBeHidden();
    await expect(page.getByTestId("shape-tool-readout-fill")).toBeHidden();
    const order = bar.getByTestId("shape-order");
    await expect(order).toHaveText("By hand");
    await expect(bar.getByTestId("shape-move-preview-play")).toBeVisible();
    await expect(page.getByTestId("shape-pick-start-over")).toHaveCount(0);
    await expect(page.getByTestId("shape-pick-hint")).toHaveCount(0);
    await expect(page.getByTestId("shape-tool-readout")).toHaveAttribute(
        "data-over",
        "true",
    );
    await expect(page.getByTestId("shape-pick-undo")).toHaveAttribute(
        "aria-disabled",
        "true",
    );
    // Everyone has a walk already, none set by hand; the first spot is marked;
    // drill numbers show where the marchers start, and at no spot yet
    expect((await pickWalks(page)).map((w) => w.hand)).toEqual(
        ALL.map(() => false),
    );
    expect(near(await markAt(page), spots[0]!)).toBe(true);
    await expect(page.getByTestId("fieldShapePickName")).toHaveText([
        "T1",
        "T2",
        "T3",
        "T4",
        "T5",
        "T6",
    ]);
    await expect(page.getByTestId("fieldShapePickSpotName")).toHaveCount(0);
    await expect(page.getByTestId("fieldShapeSpotLabel")).toHaveCount(0);
    await expect(page.getByTestId("fieldShapePickGuess")).toHaveCount(0);

    // Pointing at a marcher who isn't going to the marked spot shows where a
    // click would send them, and their number at the spot they go to now
    const start = await spotsNow(page, spots);
    const other = ALL.find((id) => start.get(id) !== 0)!;
    const overOther = await toScreen(page, home(other));
    await page.mouse.move(overOther.x, overOther.y);
    await expect(page.getByTestId("fieldShapePickPreview")).toHaveCount(1);
    await expect(page.getByTestId("fieldShapePickSpotName")).toHaveText([
        `T${other}`,
    ]);

    // T1 clicked: T1 takes the marked spot, whoever stood there takes T1's, and
    // the mark moves on
    const heldFirst = ALL.find((id) => start.get(id) === 0)!;
    await clickAt(page, home(1));
    await expect(order).toHaveText("By hand · 1 set");
    let now = await spotsNow(page, spots);
    expect(now.get(1)).toBe(0);
    if (heldFirst !== 1) expect(now.get(heldFirst)).toBe(start.get(1));
    expect(near(await markAt(page), spots[1]!)).toBe(true);
    expect((await pickWalks(page)).filter((w) => w.hand)).toHaveLength(1);
    await expect(
        page.locator('[data-testid="fieldShapeSpot"][data-hand="true"]'),
    ).toHaveCount(1);
    await expect(page.getByTestId("shape-pick-undo")).not.toHaveAttribute(
        "aria-disabled",
        "true",
    );
    // One click is no run yet
    await expect(page.getByTestId("fieldShapePickGuess")).toHaveCount(0);

    // T2 next: two in a row, so the rest of the run is guessed, dashed, and
    // the bar says Tab takes it
    await clickAt(page, home(2));
    await expect(order).toHaveText("By hand · 2 set");
    await expect(page.getByTestId("fieldShapePickGuess")).toHaveCount(4);
    await expect(page.getByTestId("shape-pick-hint")).toHaveAttribute(
        "data-hint",
        "run",
    );
    // Tab takes the whole run: everyone down the column, along the line
    await page.keyboard.press("Tab");
    await expect(order).toHaveText("By hand · 6 set");
    await expect(page.getByTestId("fieldShapePickGuess")).toHaveCount(0);
    await expect(page.getByTestId("fieldShapePickMark")).toHaveCount(0);
    now = await spotsNow(page, spots);
    expect(ALL.map((id) => now.get(id))).toEqual([0, 1, 2, 3, 4, 5]);
    // Backspace takes the run back in one step, the guess showing again; the
    // bar's Undo and the undo shortcut take back a click each
    await page.keyboard.press("Backspace");
    await expect(order).toHaveText("By hand · 2 set");
    await expect(page.getByTestId("fieldShapePickGuess")).toHaveCount(4);
    await page.getByTestId("shape-pick-undo").click();
    await expect(order).toHaveText("By hand · 1 set");
    await page.keyboard.press("ControlOrMeta+z");
    await expect(order).toHaveText("By hand");
    await expect(page.getByTestId("shape-pick-undo")).toHaveAttribute(
        "aria-disabled",
        "true",
    );
    expect(await spotsNow(page, spots)).toEqual(start);
    // Backspace with nothing done this session does nothing
    await page.keyboard.press("Backspace");
    await expect(bar).toBeVisible();
    expect(await spotsNow(page, spots)).toEqual(start);

    // The arrows move the mark, and so does a click on a spot
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    expect(near(await markAt(page), spots[2]!)).toBe(true);
    await page.keyboard.press("ArrowLeft");
    expect(near(await markAt(page), spots[1]!)).toBe(true);
    await clickAt(page, spots[5]!);
    expect(near(await markAt(page), spots[5]!)).toBe(true);
    // T6 onto the marked spot, the last one
    await clickAt(page, home(6));
    expect((await spotsNow(page, spots)).get(6)).toBe(5);
    await expect(order).toHaveText("By hand · 1 set");

    // An option chosen in the menu starts over from it: laid out again, nothing
    // set by hand, still picking, still By hand
    await order.click();
    await page.getByTestId("shape-order-reverse").click();
    await expect(order).toHaveText("By hand");
    await expect(bar).toBeVisible();
    expect((await pickWalks(page)).map((w) => w.hand)).toEqual(
        ALL.map(() => false),
    );
    expect(near(await markAt(page), spots[0]!)).toBe(true);

    // A drag from T1 onto another spot trades the two; mid-drag a line follows
    // the pointer and the bar says what Shift does
    const before = await spotsNow(page, spots);
    const target = (before.get(1)! + 3) % ALL.length;
    const traded = ALL.find((id) => before.get(id) === target)!;
    const from = await toScreen(page, home(1));
    const to = await toScreen(page, spots[target]!);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, {
        steps: 4,
    });
    await expect(page.getByTestId("fieldShapePickDrag")).toHaveCount(1);
    await expect(page.getByTestId("fieldShapePickDrop")).toHaveCount(0);
    await expect(page.getByTestId("shape-pick-hint")).toHaveAttribute(
        "data-hint",
        "slide",
    );
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await expect(page.getByTestId("fieldShapePickDrop")).toHaveCount(1);
    await page.mouse.up();
    await expect(page.getByTestId("fieldShapePickDrag")).toHaveCount(0);
    now = await spotsNow(page, spots);
    expect(now.get(1)).toBe(target);
    expect(now.get(traded)).toBe(before.get(1));
    await expect(order).toHaveText("By hand · 1 set");
    // A drag let go on no spot changes nothing
    await drag(page, from, { x: from.x + 60, y: from.y });
    expect(await spotsNow(page, spots)).toEqual(now);
    await expect(order).toHaveText("By hand · 1 set");

    // With Shift held at the drop, everyone between slides over one spot
    const pre = await spotsNow(page, spots);
    const mover = ALL.find((id) => pre.get(id) === 0)!;
    const moverAt = await toScreen(page, home(mover));
    const last = await toScreen(page, spots[5]!);
    await page.mouse.move(moverAt.x, moverAt.y);
    await page.mouse.down();
    await page.mouse.move(last.x, last.y, { steps: 8 });
    await page.keyboard.down("Shift");
    await page.mouse.up();
    await page.keyboard.up("Shift");
    const slid = await spotsNow(page, spots);
    for (const id of ALL)
        expect(slid.get(id)).toBe(id === mover ? 5 : pre.get(id)! - 1);
    // One Backspace takes the whole slide back
    await page.keyboard.press("Backspace");
    expect(await spotsNow(page, spots)).toEqual(pre);
    await page.keyboard.press("ControlOrMeta+Shift+z");
    expect(await spotsNow(page, spots)).toEqual(pre);

    // Enter ends picking, and Enter again places
    const final = await spotsNow(page, spots);
    await page.keyboard.press("Enter");
    await expect(bar).toBeHidden();
    // Picked by hand, the shape is By hand: its own setting, not Least travel
    // (owner), so Recalculate keeps it and says why
    await expect(page.getByTestId("shape-order")).toHaveText("By hand");
    await expect(page.getByTestId("shape-order")).toHaveAttribute(
        "data-value",
        "hand",
    );
    await expect(page.getByTestId("shape-editor-recalculate")).toBeDisabled();
    // By hand is the option checked, the last one; no Swap two
    await page.getByTestId("shape-order").click();
    await expect(page.getByTestId("shape-order-hand")).toHaveAttribute(
        "aria-checked",
        "true",
    );
    await expect(page.getByTestId("shape-swap-two")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("shape-order-content")).toBeHidden();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("shape-tool-readout")).toBeHidden();
    const saved = await savedPositions(show, 0);
    for (const id of ALL)
        expect(
            near(saved.find((p) => p.id === id)!, spots[final.get(id)!]!),
        ).toBe(true);
});

test("change: Preview walks the move, and a press on where a marcher starts begins picking on an open shape", async ({
    show,
}) => {
    const { page } = show;
    const grid = await fieldGrid(show);
    const S = grid.pixelsPerStep;
    const spots = await drawLine(page, grid.centerFront, S);

    // Preview plays the move once: the marchers walk, solid, then the shape shows as before
    const ghost = page.getByTestId("fieldShapeStartGhost").first();
    await expect(ghost).not.toHaveAttribute("opacity", "1");
    await page.getByTestId("shape-move-preview-play").click();
    await expect(ghost).toHaveAttribute("opacity", "1");
    await expect(page.getByTestId("shape-move-preview-play")).toHaveAttribute(
        "data-playing",
        "false",
        { timeout: 5000 },
    );
    await expect(ghost).not.toHaveAttribute("opacity", "1", { timeout: 5000 });
    // A click on the slider holds it part way, and hands the keys back to the shape
    const slider = page.getByTestId("shape-move-preview-scrub");
    const box = (await slider.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(ghost).toHaveAttribute("opacity", "1");
    expect(
        await slider.evaluate((el) => el.contains(document.activeElement)),
    ).toBe(false);

    // Not picking yet: a drag from where T1 starts that ends on no spot
    // changes nothing, and leaves no picking behind
    const bar = page.getByTestId("shape-pick-bar");
    const t1 = await toScreen(page, home(1));
    await drag(page, t1, { x: t1.x + 60, y: t1.y });
    await expect(bar).toBeHidden();
    await expect(page.getByTestId("shape-order")).toHaveAttribute(
        "data-value",
        "fit",
    );
    expect((await shapeOverlay(page)).spots).toHaveLength(ALL.length);
    // A click there starts picking: T1 takes the marked spot, the first
    await clickAt(page, home(1));
    await expect(bar).toBeVisible();
    await expect(bar.getByTestId("shape-order")).toHaveText("By hand · 1 set");
    expect((await spotsNow(page, spots)).get(1)).toBe(0);
    // While picking, Space plays the preview instead of the show
    const play = bar.getByTestId("shape-move-preview-play");
    await page.keyboard.press("Space");
    await expect(play).toHaveAttribute("data-playing", "true");
    await page.keyboard.press("Space");
    await expect(play).toHaveAttribute("data-playing", "false");

    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("shape-tool-readout")).toBeHidden();
    const saved = await savedPositions(show, 0);
    expect(near(saved.find((p) => p.id === 1)!, spots[0]!)).toBe(true);
});

test("change: a placed shape shows its walks when selected, a press on where a marcher starts begins picking, each change is one undo step, and at Home it's greyed", async ({
    show,
}) => {
    const { page } = show;
    const grid = await fieldGrid(show);
    const S = grid.pixelsPerStep;
    const cf = grid.centerFront;
    const placeLine = async (pageId: number) => {
        const spots = await drawLine(page, cf, S);
        await page.keyboard.press("Enter");
        await expect(page.getByTestId("shape-tool-readout")).toBeHidden();
        await expect
            .poll(async () =>
                (await savedPositions(show, pageId)).every((p) =>
                    spots.some((s) => near(s, p)),
                ),
            )
            .toBe(true);
        await waitForIdle(page);
        await page.keyboard.press("Escape");
        await expect
            .poll(async () => (await readField(page)).selection)
            .toEqual([]);
        return spots;
    };
    const selectShape = async () => {
        const [t1] = (await drawnMarchers(page)).filter((m) => m.id === 1);
        await page.mouse.click(t1!.screen.x, t1!.screen.y);
        await expect(page.getByTestId("placed-box-readout")).toBeVisible();
    };

    // At Home nobody walks into the shape: By hand and Preview are greyed,
    // saying why, and no walks or starts are drawn
    await placeLine(0);
    await selectShape();
    const pickButton = page.getByTestId("shape-order-hand");
    await page.getByTestId("shape-order").click();
    await expect(pickButton).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("shape-order-content")).toBeHidden();
    await expect(page.getByTestId("shape-move-preview-play")).toHaveAttribute(
        "aria-disabled",
        "true",
    );
    await expect(page.getByTestId("fieldShapeStartGhost")).toHaveCount(0);
    expect((await shapeOverlay(page)).walks).toEqual([]);
    await page.keyboard.press("Escape");

    // On Page 2 the marchers walk in from where Page 1 left them: selected, the
    // shape shows where they start and their walks, faintly
    await selectPage(show, "Page 2");
    const spots = await placeLine(2);
    await selectShape();
    await expect(page.getByTestId("fieldShapeStartGhost")).toHaveCount(
        ALL.length,
    );
    const resting = (await shapeOverlay(page)).walks;
    expect(resting).toHaveLength(ALL.length);
    for (const id of ALL)
        expect(resting.some((w) => near(w.from, home(id)))).toBe(true);
    await page.getByTestId("shape-order").click();
    await expect(pickButton).not.toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("shape-order-content")).toBeHidden();
    const before = await savedPositions(show, 2);
    const at = (ps: typeof before, id: number) => ps.find((p) => p.id === id)!;
    const spotOf = (ps: typeof before, id: number) =>
        spots.findIndex((s) => near(s, at(ps, id)));

    // Preview walks them, solid
    await page.getByTestId("shape-move-preview-play").click();
    await expect(
        page.getByTestId("fieldShapeStartGhost").first(),
    ).toHaveAttribute("opacity", "1");
    await expect(page.getByTestId("shape-move-preview-play")).toHaveAttribute(
        "data-playing",
        "false",
        { timeout: 5000 },
    );

    // A click on where a marcher starts begins picking with that click: they
    // take the marked spot, the first, and whoever stood there takes theirs
    const bar = page.getByTestId("shape-pick-bar");
    await expect(bar).toBeHidden();
    const mover = ALL.find((id) => spotOf(before, id) === 5)!;
    const bumped = ALL.find((id) => spotOf(before, id) === 0)!;
    await clickAt(page, home(mover));
    await expect(bar).toBeVisible();
    await expect(bar.getByTestId("shape-order")).toHaveText("By hand · 1 set");
    await expect
        .poll(async () => {
            const now = await savedPositions(show, 2);
            return (
                spotOf(now, mover) === 0 &&
                spotOf(now, bumped) === 5 &&
                ALL.filter((id) => id !== mover && id !== bumped).every((id) =>
                    near(at(now, id), at(before, id)),
                )
            );
        })
        .toBe(true);
    await waitForIdle(page);
    // While picking, Space plays the preview instead of the show; again stops it
    const play = bar.getByTestId("shape-move-preview-play");
    const walking = page.getByTestId("fieldShapeStartGhost").first();
    await page.keyboard.press("Space");
    await expect(play).toHaveAttribute("data-playing", "true");
    await expect(walking).toHaveAttribute("opacity", "1");
    await page.keyboard.press("Space");
    await expect(play).toHaveAttribute("data-playing", "false");
    await expect(walking).not.toHaveAttribute("opacity", "1");

    // Backspace takes it back, as one of the show's undo steps, and picking
    // goes on: the shape stays the one selected, not the marchers the undo moved
    await page.keyboard.press("Backspace");
    await expect.poll(() => savedPositions(show, 2)).toEqual(before);
    await waitForIdle(page);
    await expect(bar).toBeVisible();
    await expect(bar.getByTestId("shape-order")).toHaveText("By hand");
    expect((await readField(page)).selection).toEqual(ALL);

    // A drag from where a marcher starts onto a spot trades; the undo shortcut
    // takes it back the same way
    const second = ALL.find((id) => spotOf(before, id) === 2)!;
    await drag(
        page,
        await toScreen(page, home(mover)),
        await toScreen(page, spots[2]!),
    );
    await expect
        .poll(async () => {
            const now = await savedPositions(show, 2);
            return spotOf(now, mover) === 2 && spotOf(now, second) === 5;
        })
        .toBe(true);
    await waitForIdle(page);
    await page.keyboard.press("ControlOrMeta+z");
    await expect.poll(() => savedPositions(show, 2)).toEqual(before);
    await waitForIdle(page);
    await expect(bar).toBeVisible();

    // Two clicks and Tab: the run is saved as one step, which one Backspace undoes
    const ordered = [...ALL].sort((a, b) => home(a).y - home(b).y);
    await clickAt(page, home(ordered[0]!));
    await waitForIdle(page);
    await clickAt(page, home(ordered[1]!));
    await waitForIdle(page);
    const twoIn = await savedPositions(show, 2);
    await expect(page.getByTestId("fieldShapePickGuess")).toHaveCount(4);
    await page.keyboard.press("Tab");
    await expect
        .poll(async () => {
            const now = await savedPositions(show, 2);
            return ordered.every((id, i) => spotOf(now, id) === i);
        })
        .toBe(true);
    await waitForIdle(page);
    await page.keyboard.press("Backspace");
    await expect.poll(() => savedPositions(show, 2)).toEqual(twoIn);
    await waitForIdle(page);

    // Done: saved By hand, so Recalculate keeps it and says why
    await page.keyboard.press("Enter");
    await expect(bar).toBeHidden();
    await expect(page.getByTestId("shape-order")).toHaveText("By hand");
    await expect(page.getByTestId("shape-editor-recalculate")).toBeDisabled();
});

test("change: while picking by hand everyone outside the shape steps back and can't be picked, and Done brings them back", async ({
    show,
}) => {
    const { page } = show;
    const grid = await fieldGrid(show);
    const S = grid.pixelsPerStep;
    const cf = grid.centerFront;
    const MOVED = [1, 2, 3, 4];
    const OTHERS = [5, 6];
    // How the field draws the marchers outside the shape (T5 and T6)
    const others = async () =>
        (await drawnMarchers(page))
            .filter((m) => OTHERS.includes(m.id))
            .map((m) => ({ opacity: m.opacity, dimmed: m.dimmed }));
    const selectMoved = async () => {
        const first = await toScreen(page, home(MOVED[0]!));
        await page.mouse.click(first.x, first.y);
        await page.keyboard.down("Shift");
        for (const id of MOVED.slice(1)) {
            const at = await toScreen(page, home(id));
            await page.mouse.click(at.x, at.y);
        }
        await page.keyboard.up("Shift");
        await expect
            .poll(async () => (await readField(page)).selection)
            .toEqual(MOVED);
    };

    // On Page 2, so the placed shape has a move into it to pick for
    await selectPage(show, "Page 2");
    await selectMoved();
    await page.keyboard.press("l");
    const y = cf.y - 10 * S;
    await drag(
        page,
        await toScreen(page, { x: cf.x - 12 * S, y }),
        await toScreen(page, { x: cf.x - 4 * S, y }),
    );
    const spots = [...(await shapeOverlay(page)).spots].sort(
        (a, b) => a.x - b.x,
    );
    expect(spots).toHaveLength(MOVED.length);
    // An open shape fades the others, still readable
    const faded = { opacity: 0.4, dimmed: true };
    expect(await others()).toEqual([faded, faded]);

    // Picking by hand: they step back further
    await page.keyboard.press("w");
    const bar = page.getByTestId("shape-pick-bar");
    const order = bar.getByTestId("shape-order");
    await expect(bar).toBeVisible();
    const steppedBack = { opacity: 0.25, dimmed: true };
    await expect.poll(others).toEqual([steppedBack, steppedBack]);
    // A press on one of them picks nothing and selects nothing
    await clickAt(page, home(5));
    await expect(order).toHaveText("By hand");
    expect((await readField(page)).selection).toEqual(MOVED);
    // The shape's own still pick
    await clickAt(page, home(1));
    await expect(order).toHaveText("By hand · 1 set");

    // Done: back to the open shape's fade, then to full strength once it's placed
    await page.keyboard.press("Enter");
    await expect(bar).toBeHidden();
    await expect.poll(others).toEqual([faded, faded]);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("shape-tool-readout")).toBeHidden();
    await waitForIdle(page);
    const full = { opacity: 1, dimmed: false };
    await expect.poll(others).toEqual([full, full]);

    // The placed shape: selecting it fades nobody; picking on it steps the others back
    await page.keyboard.press("Escape");
    await expect
        .poll(async () => (await readField(page)).selection)
        .toEqual([]);
    const [t1] = (await drawnMarchers(page)).filter((m) => m.id === 1);
    await page.mouse.click(t1!.screen.x, t1!.screen.y);
    await expect(page.getByTestId("placed-box-readout")).toBeVisible();
    expect(await others()).toEqual([full, full]);
    await page.keyboard.press("w");
    await expect(bar).toBeVisible();
    await expect.poll(others).toEqual([steppedBack, steppedBack]);
    // A press on one of them neither picks nor selects it: the shape stays the one edited
    await clickAt(page, home(6));
    await expect(order).toHaveText("By hand");
    await expect(bar).toBeVisible();
    expect((await readField(page)).selection).toEqual(MOVED);
    // Escape ends picking, and they're back at once
    await page.keyboard.press("Escape");
    await expect(bar).toBeHidden();
    await expect.poll(others).toEqual([full, full]);
});

test.describe("with a finger", () => {
    test.use({
        // A touch screen, in the touch layout; the line is drawn with the mouse
        touchScreen: true,
        initScript: "localStorage.setItem('openmarch:inputMode', 'touch');",
    });

    test("change: a tap sends a marcher to the marked spot, a tap on a spot moves the mark, and a drag trades", async ({
        show,
    }) => {
        const { page } = show;
        const grid = await fieldGrid(show);
        const S = grid.pixelsPerStep;
        const spots = await drawLine(page, grid.centerFront, S);

        await page.keyboard.press("w");
        const order = page
            .getByTestId("shape-pick-bar")
            .getByTestId("shape-order");
        await expect(order).toHaveText("By hand");
        await tap(page, await toScreen(page, home(1)));
        await expect(order).toHaveText("By hand · 1 set");
        expect((await spotsNow(page, spots)).get(1)).toBe(0);
        // The keys the hint names aren't there on a touch screen: no hint
        await expect(page.getByTestId("shape-pick-hint")).toHaveCount(0);

        // A finger's drag from where T3 starts onto a spot trades
        const before = await spotsNow(page, spots);
        const target = [2, 3, 5].find((slot) => slot !== before.get(3))!;
        const traded = ALL.find((id) => before.get(id) === target)!;
        await touchDrag(
            page,
            await toScreen(page, home(3)),
            await toScreen(page, spots[target]!),
        );
        await expect(order).toHaveText("By hand · 2 set");
        const now = await spotsNow(page, spots);
        expect(now.get(3)).toBe(target);
        expect(now.get(traded)).toBe(before.get(3));

        // A tap on a spot marks it; the next marcher tapped takes it
        await tap(page, await toScreen(page, spots[4]!));
        expect(near(await markAt(page), spots[4]!)).toBe(true);
        await tap(page, await toScreen(page, home(2)));
        expect((await spotsNow(page, spots)).get(2)).toBe(4);
    });
});
