import {
    act,
    cleanup,
    fireEvent,
    screen,
    waitFor,
    within,
} from "@testing-library/react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { useEffect } from "react";
import { describeDbTests } from "@/test/base";
import { harnessQueryClient, setUpFeature } from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { getItemGeometry, getItems } from "@/db-functions/items";
import { performUndo } from "@/db-functions/history";
import { useItemDrawingStore } from "@/stores/ItemDrawingStore";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import { usePropDrawn } from "@/field/fieldPropTool";
import type { DrawnOutline } from "@/items/itemOutlines";
import { STARTER_PROPS, starterPropById } from "@/items/starterProps";
import { formatLength } from "@/view3d/core/sizes/units";
import SidebarModal from "@/components/sidebar/SidebarModal";
import { useItemActionHandlers } from "@/shortcuts/handlers/useItemActionHandlers";
import { runAction } from "@/shortcuts/registry";
import { showPropsPanel } from "../openProps";

/**
 * Starter props in the Props panel (docs/3d/starter-props.md): the Starters group, and placing
 * one as an ordinary prop whose settings open.
 */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/App", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

const PAGE = 1;
const FT = 0.3048;
const feet = (ft: number) => formatLength(ft * FT, "imperial", "en-US");

const port: { drawn: ((outline: DrawnOutline) => void) | null } = {
    drawn: null,
};
/** The field's `propDrawn` port and the item actions, as the editor has them */
function Editor() {
    const drawn = usePropDrawn();
    useItemActionHandlers();
    useEffect(() => {
        port.drawn = drawn;
    }, [drawn]);
    return null;
}

/** A click on the field while a placement is on: the prop tool's finished stamp */
const clickField = (centerX: number, centerY: number) =>
    act(() =>
        port.drawn!({
            outlineType:
                useItemDrawingStore.getState().drawingMode ?? "rectangle",
            centerX,
            centerY,
            widthPixels: 1,
            depthPixels: 1,
            rotation: 0,
        }),
    );

async function openPanel() {
    await setUpFeature(
        <>
            <SidebarModal />
            <Editor />
        </>,
        PAGE,
        [],
    );
    await act(async () => showPropsPanel());
    return screen.findByTestId("starter-props");
}

beforeAll(async () => {
    await tolgee.run();
    Element.prototype.scrollIntoView ??= () => {};
});

afterEach(() => {
    cleanup();
    stopTimelineResolver();
    useItemDrawingStore.getState().resetDrawingState();
    vi.restoreAllMocks();
});

describeDbTests("Starter props", (it) => {
    it("shows a tile per starter, first in the panel, with its size in the show's units", async ({
        db,
        marchersAndPages,
    }) => {
        // The db fixture is what connects the harness to the show
        expect(db).toBeDefined();
        expect(marchersAndPages).toBeDefined();
        const section = await openPanel();
        expect(section).toHaveAccessibleName("Starters");
        expect(
            within(section)
                .getAllByRole("button")
                .map((button) => button.dataset.testid),
        ).toEqual(STARTER_PROPS.map((s) => `starter-prop-${s.id}`));

        const platform = screen.getByTestId("starter-prop-platform");
        expect(platform).toHaveTextContent("Platform");
        expect(platform).toHaveTextContent(`${feet(8)} × ${feet(4)}`);
        expect(platform).toHaveTextContent(`${feet(2)} tall`);
        // A length never breaks inside itself: a narrow tile wraps at the × only
        expect(platform.textContent).toContain(
            `${feet(8).replaceAll(" ", "\u00a0")} × ${feet(4).replaceAll(" ", "\u00a0")}`,
        );
        const tarp = screen.getByTestId("starter-prop-floorTarp");
        expect(tarp).toHaveTextContent(`${feet(40)} × ${feet(30)}`);
        expect(tarp).not.toHaveTextContent("tall");

        // Above the drawing outlines
        const draw = screen.getByText("Rectangle");
        expect(
            section.compareDocumentPosition(draw) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
    });

    it("places a starter as an ordinary prop, opens its settings, and numbers the next", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        await openPanel();
        fireEvent.click(screen.getByTestId("starter-prop-platform"));
        const platform = starterPropById("platform")!;
        expect(useItemDrawingStore.getState()).toMatchObject({
            drawingMode: "rectangle",
            placing: {
                kind: "starter",
                starter: platform,
                baseName: "Platform",
            },
        });
        expect(useSidebarModalStore.getState().isOpen).toBe(false);

        clickField(300, 200);
        await waitFor(async () =>
            expect(await getItems({ db })).toHaveLength(1),
        );
        const [item] = await getItems({ db });
        expect(item).toMatchObject({
            kind: "prop",
            surface_type: "platform",
            locked: false,
            model: null,
            color: null,
            marcher: { name: "Platform 1" },
        });
        const [geometry] = await getItemGeometry({ db });
        expect(geometry).toMatchObject({
            outline_type: "rectangle",
            width: platform.size.width,
            depth: platform.size.depth,
            height: platform.size.height,
            rotation: 0,
        });
        // The tool is off, and the prop's settings are open
        expect(useItemDrawingStore.getState()).toMatchObject({
            drawingMode: null,
            placing: null,
        });
        await screen.findByDisplayValue("Platform 1");
        expect(useSidebarModalStore.getState().isOpen).toBe(true);
        expect(screen.getByLabelText<HTMLInputElement>("Height").value).toBe(
            feet(2),
        );

        // A second one is numbered after the first
        await act(async () => showPropsPanel());
        fireEvent.click(await screen.findByTestId("starter-prop-platform"));
        clickField(500, 200);
        await waitFor(async () =>
            expect(await getItems({ db })).toHaveLength(2),
        );
        expect(
            (await getItems({ db })).map((i) => i.marcher.name).sort(),
        ).toEqual(["Platform 1", "Platform 2"]);

        // One undo removes one placement
        await performUndo(db);
        expect(await getItems({ db })).toHaveLength(1);
    });

    it("leaves the field clear when the next starter is picked before the last one is made", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        await openPanel();
        fireEvent.click(screen.getByTestId("starter-prop-box"));
        clickField(300, 200);
        // Before the box is saved, the palette starts placing a platform
        await act(async () => runAction("addStarterPlatform"));
        await waitFor(async () =>
            expect(await getItems({ db })).toHaveLength(1),
        );
        await act(async () => new Promise((done) => setTimeout(done, 50)));
        expect(useItemDrawingStore.getState().placing).toMatchObject({
            kind: "starter",
            baseName: "Platform",
        });
        expect(useSidebarModalStore.getState().isOpen).toBe(false);
    });

    it("keeps a low screen's depth at the least a prop can have when it is stood nearly upright", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        await openPanel();
        fireEvent.click(screen.getByTestId("starter-prop-frontScreen"));
        clickField(300, 200);
        const height = await screen.findByLabelText<HTMLInputElement>("Height");
        fireEvent.change(height, { target: { value: "4 in" } });
        fireEvent.blur(height);
        await waitFor(async () =>
            expect((await getItemGeometry({ db }))[0].height).toBeCloseTo(
                4 * 0.0254,
                6,
            ),
        );
        const lean = screen.getByLabelText<HTMLInputElement>("Leans back");
        fireEvent.change(lean, { target: { value: "1" } });
        fireEvent.blur(lean);
        await waitFor(async () =>
            expect((await getItemGeometry({ db }))[0].depth).toBeCloseTo(
                0.01,
                6,
            ),
        );
    });

    it("places the round platform as a circle", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        await openPanel();
        fireEvent.click(screen.getByTestId("starter-prop-roundPlatform"));
        expect(useItemDrawingStore.getState().drawingMode).toBe("circle");
        clickField(300, 200);
        await waitFor(async () =>
            expect(await getItemGeometry({ db })).toHaveLength(1),
        );
        const round = starterPropById("roundPlatform")!;
        expect((await getItemGeometry({ db }))[0]).toMatchObject({
            outline_type: "circle",
            width: round.size.width,
            depth: round.size.depth,
            height: round.size.height,
        });
    });

    it("places a ramp, stairs and a front screen as props with a form", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        await openPanel();
        for (const [index, id] of ["ramp", "stairs", "frontScreen"].entries()) {
            await act(async () => showPropsPanel());
            fireEvent.click(await screen.findByTestId(`starter-prop-${id}`));
            clickField(300 + index * 100, 200);
            await waitFor(async () =>
                expect(await getItems({ db })).toHaveLength(index + 1),
            );
        }
        expect(
            (await getItems({ db })).map((i) => [
                i.marcher.name,
                i.surface_type,
                i.form,
            ]),
        ).toEqual([
            ["Ramp 1", "platform", "ramp"],
            ["Stairs 1", "platform", "stairs"],
            ["Front screen 1", "obstacle", "ramp"],
        ]);
    });

    it("shows how far a front screen leans back, and leans it by changing its depth", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        await openPanel();
        fireEvent.click(screen.getByTestId("starter-prop-frontScreen"));
        clickField(300, 200);
        // 1 ft deep and 4 ft tall leans back 14°
        const lean =
            await screen.findByLabelText<HTMLInputElement>("Leans back");
        expect(lean.value).toBe("14");
        fireEvent.change(lean, { target: { value: "30" } });
        fireEvent.blur(lean);
        const tall = 4 * FT;
        await waitFor(async () =>
            expect((await getItemGeometry({ db }))[0].depth).toBeCloseTo(
                tall * Math.tan((30 * Math.PI) / 180),
                6,
            ),
        );
        expect((await getItemGeometry({ db }))[0]).toMatchObject({
            width: 8 * FT,
            height: tall,
        });
        await waitFor(() =>
            expect(
                screen.getByLabelText<HTMLInputElement>("Leans back").value,
            ).toBe("30"),
        );
    });

    it("has no lean for a block, or for a ramp performers walk up", async ({
        db,
        marchersAndPages,
    }) => {
        expect(db).toBeDefined();
        expect(marchersAndPages).toBeDefined();
        await openPanel();
        for (const [index, id] of ["platform", "ramp"].entries()) {
            await act(async () => showPropsPanel());
            fireEvent.click(await screen.findByTestId(`starter-prop-${id}`));
            clickField(300 + index * 100, 200);
            await screen.findByLabelText("Height");
            await waitFor(async () =>
                expect(await getItems({ db })).toHaveLength(index + 1),
            );
            expect(screen.queryByLabelText("Leans back")).toBeNull();
        }
    });

    for (const [action, id, name] of [
        ["addStarterBox", "box", "Box"],
        ["addStarterPlatform", "platform", "Platform"],
        ["addStarterBackPanel", "backPanel", "Back panel"],
        ["addStarterFloorTarp", "floorTarp", "Floor tarp"],
        ["addStarterRoundPlatform", "roundPlatform", "Round platform"],
        ["addStarterColumn", "column", "Column"],
        ["addStarterRamp", "ramp", "Ramp"],
        ["addStarterStairs", "stairs", "Stairs"],
        ["addStarterFrontScreen", "frontScreen", "Front screen"],
    ] as const)
        it(`the ${action} action starts placing the ${id} starter`, async ({
            db,
            marchersAndPages,
        }) => {
            expect(db).toBeDefined();
            expect(marchersAndPages).toBeDefined();
            await openPanel();
            await act(async () => runAction(action));
            expect(useItemDrawingStore.getState().placing).toMatchObject({
                kind: "starter",
                starter: starterPropById(id),
                baseName: name,
            });
            expect(useSidebarModalStore.getState().isOpen).toBe(false);
        });
});
