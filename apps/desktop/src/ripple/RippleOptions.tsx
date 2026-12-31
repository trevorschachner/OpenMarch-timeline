/**
 * What's behind the bar's options button (docs/timeline/ui.md UI-29): the numbers and ways of going
 * that a ripple is less often changed by, each with its name. Only what the ripple shown can do is
 * there, and a way's own number only while it's on.
 */
import { useEffect, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import clsx from "clsx";
import {
    AlignLeftIcon,
    AlignRightIcon,
    ArrowsInLineHorizontalIcon,
    ArrowsLeftRightIcon,
    CheckIcon,
    RepeatIcon,
    RowsIcon,
    ShuffleIcon,
    SlidersHorizontalIcon,
    WavesIcon,
    type Icon,
} from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import { Tip } from "@/components/ui/Tip";
import {
    MENU_SEPARATOR_CLASS,
    POPOVER_CLASS,
} from "@/components/ui/popupClasses";
import { keepFocus } from "@/shapes/editor/keepFocus";
import { useEditorMenu, useMenuFocus } from "@/shapes/editor/menuFocus";
import { runAction } from "@/shortcuts/registry";
import type { ActionId } from "@/shortcuts/definitions";
import {
    canGoAtOnce,
    canGoEachLine,
    canGoFromBothEnds,
    canGoInWaves,
    canRepeatRipple,
    canReverseRipple,
    canShuffleRipple,
    goesFromBothEnds,
    goesInWaves,
    shownAtOnce,
    shownLines,
    wavesInGroups,
} from "./rippleCommands";
import { PickedStepper, RippleStepper, TOUCH } from "./RippleStepper";
import { usePanelPlace } from "./usePanelPlace";

/** Something the ripple can do, by its name and picture */
interface Act {
    readonly action: ActionId;
    readonly name: string;
    readonly tip: string;
    readonly icon: Icon;
    readonly can: boolean;
    readonly testId: string;
}

/** A way it can go, on or off */
interface Way extends Act {
    readonly on: boolean;
}

/** The options of a whole ripple; its button shows the pictures of those that are on */
export function RippleOptions() {
    const { t } = useTranslate();
    const atOnce = shownAtOnce();
    const every: Way[] = [
        {
            action: "rippleBothEnds",
            name: t("ripple.options.bothEnds"),
            tip: t("actions.ripple.bothEnds"),
            icon: ArrowsInLineHorizontalIcon,
            on: goesFromBothEnds(),
            can: canGoFromBothEnds(),
            testId: "ripple-both-ends",
        },
        {
            action: "rippleEachLine",
            name: t("ripple.options.eachLine"),
            tip: t("actions.ripple.eachLine"),
            icon: RowsIcon,
            on: shownLines() !== null,
            can: canGoEachLine(),
            testId: "ripple-each-line",
        },
        {
            action: "rippleWaves",
            name: t("ripple.options.waves"),
            tip: t("actions.ripple.waves"),
            icon: WavesIcon,
            on: goesInWaves(),
            can: canGoInWaves(),
            testId: "ripple-waves",
        },
        {
            action: "rippleLeaveTogether",
            name: t("ripple.options.leaveTogether"),
            tip: t("actions.ripple.leaveTogether"),
            icon: AlignLeftIcon,
            on: atOnce === "leave",
            can: canGoAtOnce(),
            testId: "ripple-leave-together",
        },
        {
            action: "rippleArriveTogether",
            name: t("ripple.options.arriveTogether"),
            tip: t("actions.ripple.arriveTogether"),
            icon: AlignRightIcon,
            on: atOnce === "arrive",
            can: canGoAtOnce(),
            testId: "ripple-arrive-together",
        },
    ];
    // One that's on while it can't apply, as with no counts apart, changes nothing till it can again
    const ways = every.filter((way) => way.can);
    const acts = (
        [
            {
                action: "reverseRipple",
                name: t("ripple.options.reverse"),
                tip: t("actions.ripple.reverse"),
                icon: ArrowsLeftRightIcon,
                can: canReverseRipple(),
                testId: "ripple-reverse",
            },
            {
                action: "shuffleRipple",
                name: t("ripple.options.shuffle"),
                tip: t("actions.ripple.shuffle"),
                icon: ShuffleIcon,
                can: canShuffleRipple(),
                testId: "ripple-shuffle",
            },
            {
                action: "rippleNextPage",
                name: t("ripple.options.nextPage"),
                tip: t("actions.ripple.nextPage"),
                icon: RepeatIcon,
                can: canRepeatRipple(),
                testId: "ripple-next-page",
            },
        ] satisfies Act[]
    ).filter((act) => act.can);
    return (
        <OptionsMenu on={ways.filter((way) => way.on)}>
            <Row
                name={
                    shownLines()
                        ? t("ripple.options.togetherEach")
                        : t("ripple.options.together")
                }
            >
                <RippleStepper which="together" />
            </Row>
            <Row
                name={
                    atOnce === "arrive"
                        ? t("ripple.options.countsLast")
                        : atOnce === "leave"
                          ? t("ripple.options.countsFirst")
                          : t("ripple.options.counts")
                }
            >
                <RippleStepper which="counts" />
            </Row>
            {ways.length > 0 && <Line />}
            {ways.map((way) => (
                <div key={way.action} className="flex flex-col">
                    <Entry act={way} on={way.on} />
                    {way.on && way.action === "rippleWaves" && (
                        <Row
                            name={
                                wavesInGroups()
                                    ? t("ripple.options.groupsInWave")
                                    : t("ripple.options.inWave")
                            }
                            inner
                        >
                            <RippleStepper which="every" />
                        </Row>
                    )}
                </div>
            ))}
            {acts.length > 0 && <Line />}
            {acts.map((act) => (
                <Entry key={act.action} act={act} />
            ))}
        </OptionsMenu>
    );
}

/** The counts those selected leave and arrive on, before they ripple; `onOpen` as it opens and closes */
export function CountsOptions({ onOpen }: { onOpen: (open: boolean) => void }) {
    const { t } = useTranslate();
    return (
        <OptionsMenu on={[]} onOpen={onOpen}>
            <Row name={t("ripple.leaveOn")}>
                <PickedStepper which="leave" />
            </Row>
            <Row name={t("ripple.arriveOn")}>
                <PickedStepper which="arrive" />
            </Row>
        </OptionsMenu>
    );
}

/** One row to press; `on` for a way that is on or off */
function Entry({ act, on }: { act: Act; on?: boolean }) {
    return (
        <Tip label={act.tip} action={act.action} side="right">
            <button
                type="button"
                aria-pressed={on}
                className={clsx(
                    "rounded-4 hover:bg-text/10 focus-visible:bg-text/10 touch:min-h-44 flex min-h-28 w-full items-center gap-8 px-8 text-left outline-hidden",
                    on && "text-accent",
                )}
                onPointerDown={keepFocus}
                onClick={() => runAction(act.action)}
                data-testid={act.testId}
            >
                <act.icon size={16} />
                <span className="grow">{act.name}</span>
                {on && <CheckIcon size={14} />}
            </button>
        </Tip>
    );
}

const Line = () => <span className={MENU_SEPARATOR_CLASS} aria-hidden />;

/** A number and its name; `inner`: of the way above it */
function Row({
    name,
    inner = false,
    children,
}: {
    name: string;
    inner?: boolean;
    children: ReactNode;
}) {
    return (
        <span
            className={clsx(
                "flex min-h-28 items-center justify-between gap-16 pr-2",
                inner ? "pl-32" : "pl-8",
            )}
        >
            <span className={inner ? "text-text-subtitle" : undefined}>
                {name}
            </span>
            {children}
        </span>
    );
}

function OptionsMenu({
    on,
    onOpen,
    children,
}: {
    on: readonly Pick<Way, "action" | "icon">[];
    onOpen?: (open: boolean) => void;
    children: ReactNode;
}) {
    const { t } = useTranslate();
    const [open, setOpen] = useEditorMenu();
    const focus = useMenuFocus(() => null);
    const place = usePanelPlace(focus.trigger.ref);
    useEffect(() => {
        onOpen?.(open);
        return () => onOpen?.(false);
    }, [open, onOpen]);
    const label = t("ripple.options.label");
    return (
        <Popover.Root open={open} onOpenChange={setOpen}>
            <Tip label={label}>
                <Popover.Trigger asChild>
                    <button
                        type="button"
                        aria-label={label}
                        {...focus.trigger}
                        className={clsx(
                            "rounded-4 flex min-h-24 min-w-24 items-center justify-center gap-6 p-4",
                            on.length > 0
                                ? "bg-accent/15 text-accent"
                                : open
                                  ? "bg-text/10"
                                  : "hover:text-accent",
                            TOUCH,
                        )}
                        data-testid="ripple-options"
                    >
                        <SlidersHorizontalIcon size={16} />
                        {on.map((way) => (
                            <way.icon key={way.action} size={14} />
                        ))}
                    </button>
                </Popover.Trigger>
            </Tip>
            <Popover.Portal>
                <Popover.Content
                    {...place.content}
                    {...focus.content}
                    onEscapeKeyDown={(e) => {
                        // In a number of its own, Escape is that number's
                        const at = document.activeElement;
                        if (
                            at instanceof HTMLInputElement &&
                            focus.content.ref.current?.contains(at)
                        )
                            e.preventDefault();
                    }}
                    aria-label={label}
                    onPointerDown={(e) => e.stopPropagation()}
                    className={clsx(
                        POPOVER_CLASS,
                        "text-body z-50 flex min-w-[220px] flex-col gap-2 overflow-y-auto !p-6 [&>*]:shrink-0",
                    )}
                    data-testid="ripple-options-content"
                >
                    {place.measure}
                    {children}
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
