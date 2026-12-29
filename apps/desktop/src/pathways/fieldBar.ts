/**
 * What a bar floating beside something on the field is placed by (`pathBarPlacement`): its size and
 * the field's, and where the marchers it keeps off stand. The path's bar and Ripple's use it.
 */
import {
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
    type RefObject,
} from "react";
import {
    fieldLayersIn,
    PATH_BAR_AVOIDS,
    subscribeFieldLayers,
    type Rect,
} from "@/components/canvas/fieldLayers";
import type { FieldMarchers } from "@/field/three/fieldMarchers";
import type { XY } from "@/shapes/types";

const NO_MARCHERS: readonly XY[] = [];
const noSubscribe = () => () => {};

/**
 * Where the field draws every marcher (not an item, not hidden), in field units, as the same array
 * until one of them moves.
 */
export function useMarchersAt(
    marchers: FieldMarchers | undefined,
): readonly XY[] {
    const version = useSyncExternalStore(
        marchers?.subscribe ?? noSubscribe,
        () => marchers?.version ?? 0,
    );
    const last = useRef<readonly XY[]>(NO_MARCHERS);
    return useMemo(() => {
        void version;
        if (!marchers) return NO_MARCHERS;
        const at: XY[] = [];
        const { positions, hidden, isItem } = marchers;
        for (let i = 0; i < marchers.ids.length; i++)
            if (!hidden[i] && !isItem[i])
                at.push({ x: positions[i * 2]!, y: positions[i * 2 + 1]! });
        const before = last.current;
        const same =
            before.length === at.length &&
            before.every((p, i) => p.x === at[i]!.x && p.y === at[i]!.y);
        return same ? before : (last.current = at);
    }, [marchers, version]);
}

/**
 * The bar's size and the field's, measured as they change; `measuredWhile` is the `phase` it was
 * last measured in, as the bar's contents change with it
 */
export function useBarSize(
    ref: RefObject<HTMLDivElement | null>,
    phase?: string,
) {
    const [size, setSize] = useState({
        width: 0,
        height: 0,
        fw: Infinity,
        fh: Infinity,
        measuredWhile: undefined as string | undefined,
        layers: [] as Rect[],
    });
    useLayoutEffect(() => {
        const el = ref.current;
        const field = el?.offsetParent;
        if (!el || !field) return;
        const measure = () =>
            setSize({
                width: el.offsetWidth,
                height: el.offsetHeight,
                fw: field.clientWidth,
                fh: field.clientHeight,
                measuredWhile: phase,
                layers: fieldLayersIn(field, PATH_BAR_AVOIDS, el),
            });
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        observer.observe(field);
        const off = subscribeFieldLayers(measure);
        return () => {
            observer.disconnect();
            off();
        };
    }, [ref, phase]);
    return size;
}
