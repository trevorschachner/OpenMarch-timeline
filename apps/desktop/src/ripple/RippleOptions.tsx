/**
 * What's behind the bar's options button (docs/timeline/ui.md UI-29): the numbers and ways of going
 * that a ripple is less often changed by, each with its name. Only what the ripple shown can do is
 * there, and a way's own number only while it's on.
 */
import { useState, type ReactNode } from "react";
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

/** A way the ripple can go, on or off */
interface Way {
    readonly action: ActionId;
    readonly name: string;
    readonly tip: string;
    readonly icon: Icon;
    readonly on: boolean;
    readonly can: boolean;
    readonly testId: string;
}

/** The options of a whole ripple; its button shows the pictures of those that are on */
export function RippleOptions() {
    const { t } = useTranslate();
    const atOnce = shownAtOnce();
    const ways: Way[] = [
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
    // One that's on stays, to be turned off
    const shown = ways.filter((way) => way.can || way.on);
    const acts = [
        {
            action: "reverseRipple",
            name: t("ripple.options.reverse"),
            icon: ArrowsLeftRightIcon,
            can: canReverseRipple(),
            testId: "ripple-reverse",
        },
        {
            action: "shuffleRipple",
            name: t("ripple.options.shuffle"),
            icon: ShuffleIcon,
            can: canShuffleRipple(),
            testId: "ripple-shuffle",
        },
        {
            action: "rippleNextPage",
            name: t("ripple.options.nextPage"),
            icon: RepeatIcon,
            can: canRepeatRipple(),
            testId: "ripple-next-page",
        },
    ] as const;
    const can = acts.filter((act) => act.can);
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
            {shown.length > 0 && <Line />}
            {shown.map((way) => (
                <div key={way.action} className="flex flex-col">
                    <Tip label={way.tip} action={way.action} side="right">
                        <button
                            type="button"
                            aria-pressed={way.on}
                            aria-disabled={!way.can || undefined}
                            className={clsx(ENTRY, way.on && "text-accent")}
                            onPointerDown={keepFocus}
                            onClick={() => way.can && runAction(way.action)}
                            data-testid={way.testId}
                        >
                            <way.icon size={16} />
                            <span className="grow">{way.name}</span>
                            {way.on && <CheckIcon size={14} />}
                        </button>
                    </Tip>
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
            {can.length > 0 && <Line />}
            {can.map((act) => (
                <button
                    key={act.action}
                    type="button"
                    className={ENTRY}
                    onPointerDown={keepFocus}
                    onClick={() => runAction(act.action)}
                    data-testid={act.testId}
                >
                    <act.icon size={16} />
                    {act.name}
                </button>
            ))}
        </OptionsMenu>
    );
}

/** The counts those selected leave and arrive on, before they ripple */
export function CountsOptions() {
    const { t } = useTranslate();
    return (
        <OptionsMenu on={[]}>
            <Row name={t("ripple.leaveOn")}>
                <PickedStepper which="leave" />
            </Row>
            <Row name={t("ripple.arriveOn")}>
                <PickedStepper which="arrive" />
            </Row>
        </OptionsMenu>
    );
}

const ENTRY =
    "rounded-4 hover:bg-text/10 focus-visible:bg-text/10 aria-disabled:opacity-50 touch:min-h-44 flex min-h-28 w-full items-center gap-8 px-8 text-left outline-hidden";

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

/** The tallest the options get, with every row there: at the pointer's size, and at a finger's */
const FULL_HEIGHT = 370;
const FULL_HEIGHT_TOUCH = 520;

/** Room for their width beside the bar */
const FULL_WIDTH = 300;
const GAP = 8;

interface OptionsPlace {
    readonly side: "bottom" | "left" | "right";
    readonly sideOffset: number;
    readonly alignOffset?: number;
}

/**
 * Where the options open from their `button`: under the bar, or beside it where there's no room under
 * it. Over it they'd cover the performers they are about.
 */
function optionsPlace(button: HTMLElement): OptionsPlace {
    const at = button.getBoundingClientRect();
    const bar = (
        button.closest("[data-field-layer]") ?? button
    ).getBoundingClientRect();
    const full = at.height >= 44 ? FULL_HEIGHT_TOUCH : FULL_HEIGHT;
    if (window.innerHeight - bar.bottom >= full)
        return { side: "bottom", sideOffset: bar.bottom - at.bottom + GAP };
    const right = window.innerWidth - bar.right >= FULL_WIDTH;
    return {
        side: right ? "right" : "left",
        sideOffset: (right ? bar.right - at.right : at.left - bar.left) + GAP,
        // Its foot level with the bar's
        alignOffset: at.bottom - bar.bottom,
    };
}

function OptionsMenu({
    on,
    children,
}: {
    on: readonly Pick<Way, "action" | "icon">[];
    children: ReactNode;
}) {
    const { t } = useTranslate();
    const [open, setOpen] = useEditorMenu();
    const focus = useMenuFocus(() => null);
    const [place, setPlace] = useState<OptionsPlace>({
        side: "bottom",
        sideOffset: GAP,
    });
    const label = t("ripple.options.label");
    return (
        <Popover.Root
            open={open}
            onOpenChange={(next) => {
                const button = focus.trigger.ref.current;
                if (next && button) setPlace(optionsPlace(button));
                setOpen(next);
            }}
        >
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
                    {...place}
                    align={place.side === "bottom" ? "center" : "end"}
                    collisionPadding={8}
                    {...focus.content}
                    aria-label={label}
                    onPointerDown={(e) => e.stopPropagation()}
                    className={clsx(
                        POPOVER_CLASS,
                        "text-body z-50 flex max-h-[var(--radix-popover-content-available-height)] min-w-[220px] flex-col gap-2 overflow-y-auto !p-6 [&>*]:shrink-0",
                    )}
                    data-testid="ripple-options-content"
                >
                    {children}
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
