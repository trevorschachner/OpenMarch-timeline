import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import { useItemDrawingStore } from "@/stores/ItemDrawingStore";
import type { StarterProp } from "@/items/starterProps";
import { PropEditContents, PropListContents } from "./PropsModal";

/**
 * Turns the prop tool on to place one starter with a click on the field, and closes the sidebar
 * so the field is clear, as placing an imported model does. `name` is the starter's translated
 * name: its props are numbered after it ("Platform 2"). Once placed, the prop's settings open,
 * where its size, color and name are.
 */
export function placeStarterProp(starter: StarterProp, name: string) {
    useItemDrawingStore.getState().placeStarter({
        starter,
        baseName: name,
        onPlaced: showPropEditor,
    });
    useSidebarModalStore.getState().setOpen(false);
}

/** Asks again open the panel afresh, so Add flag opens each time */
let opened = 0;

/** Opens the Props panel on one prop's settings, as its row's edit button does. */
export function showPropEditor(itemId: number) {
    const { setContent, setOpen } = useSidebarModalStore.getState();
    setContent(<PropEditContents itemId={itemId} />, "props");
    setOpen(true);
}

/**
 * Opens the Props panel, with its Flags group's Add flag open for the `addFlag` action (fork
 * #985).
 */
export function showPropsPanel({ addFlag = false } = {}) {
    const { setContent, setOpen } = useSidebarModalStore.getState();
    setContent(
        <PropListContents key={++opened} addingFlag={addFlag} />,
        "props",
    );
    setOpen(true);
}
