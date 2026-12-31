/**
 * A ripple's numbers, each with − and + round it and typed over with a click: on the bar beside the
 * marchers (`RippleBar`), and in its options (`RippleOptions`).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MinusIcon, PlusIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import { IconButton } from "@/shapes/editor/EditorBarParts";
import { keepFocus } from "@/shapes/editor/keepFocus";
import { Tip } from "@/components/ui/Tip";
import { useBlurOnPressOutside } from "@/hooks/useBlurOnPressOutside";
import { runAction } from "@/shortcuts/registry";
import type { ActionId } from "@/shortcuts/definitions";
import { countSaid, countsSaid } from "@/timeline/moveRipple";
import {
    canStepPicked,
    canStepRipple,
    shownCounts,
    shownPicked,
    typeRipple,
    type PickedCount,
    type RippleCount,
} from "./rippleCommands";

/** What a finger needs to hit a control of the bar or its options */
export const TOUCH = "touch:min-h-44 touch:min-w-44";

/** What − and + do to each of a whole ripple's numbers */
const STEPS: Record<
    RippleCount,
    { less: ActionId; more: ActionId; id: string }
> = {
    together: {
        less: "rippleFewerTogether",
        more: "rippleMoreTogether",
        id: "together",
    },
    every: { less: "rippleFewerInWave", more: "rippleMoreInWave", id: "every" },
    gap: { less: "rippleLessApart", more: "rippleMoreApart", id: "gap" },
    counts: {
        less: "rippleFewerCounts",
        more: "rippleMoreCounts",
        id: "counts",
    },
    inAll: { less: "rippleFewerInAll", more: "rippleMoreInAll", id: "in-all" },
};

/** One of a whole ripple's numbers, the one that follows from the others in gray, and its word */
export function RippleStepper({
    which,
    children,
}: {
    which: RippleCount;
    children?: ReactNode;
}) {
    const { t } = useTranslate();
    const counts = shownCounts();
    if (!counts) return null;
    const { less, more, id } = STEPS[which];
    const labels: Record<RippleCount, readonly [string, string]> = {
        together: [
            t("actions.ripple.fewerTogether"),
            t("actions.ripple.moreTogether"),
        ],
        every: [
            t("actions.ripple.fewerInWave"),
            t("actions.ripple.moreInWave"),
        ],
        gap: [t("actions.ripple.lessApart"), t("actions.ripple.moreApart")],
        counts: [
            t("actions.ripple.fewerCounts"),
            t("actions.ripple.moreCounts"),
        ],
        inAll: [t("actions.ripple.fewerInAll"), t("actions.ripple.moreInAll")],
    };
    const n = counts[which];
    return (
        <Stepper
            value={n === null ? null : countsSaid(n)}
            less={less}
            more={more}
            lessLabel={labels[which][0]}
            moreLabel={labels[which][1]}
            canLess={canStepRipple(which, -1)}
            canMore={canStepRipple(which, 1)}
            follows={counts.workedOut === which}
            onType={(typed) => typeRipple(which, typed)}
            testId={`ripple-${id}`}
        >
            {children}
        </Stepper>
    );
}

/** The count those picked leave or arrive on */
export function PickedStepper({
    which,
    children,
}: {
    which: PickedCount;
    children?: ReactNode;
}) {
    const { t } = useTranslate();
    const picked = shownPicked();
    if (!picked) return null;
    const leave = which === "leave";
    const count = picked[which];
    return (
        <Stepper
            value={count === null ? null : countSaid(count)}
            less={leave ? "rippleLeaveSooner" : "rippleArriveSooner"}
            more={leave ? "rippleLeaveLater" : "rippleArriveLater"}
            lessLabel={
                leave
                    ? t("actions.ripple.leaveSooner")
                    : t("actions.ripple.arriveSooner")
            }
            moreLabel={
                leave
                    ? t("actions.ripple.leaveLater")
                    : t("actions.ripple.arriveLater")
            }
            canLess={canStepPicked(which, -1)}
            canMore={canStepPicked(which, 1)}
            testId={`ripple-${which}`}
            labelFirst
        >
            {children}
        </Stepper>
    );
}

/** One count with − and + round it, and what it counts */
function Stepper({
    value,
    less,
    more,
    lessLabel,
    moreLabel,
    canLess,
    canMore,
    testId,
    labelFirst = false,
    follows = false,
    onType,
    children,
}: {
    /** As it's said; `null`: they differ */
    value: string | null;
    less: ActionId;
    more: ActionId;
    lessLabel: string;
    moreLabel: string;
    canLess: boolean;
    canMore: boolean;
    testId: string;
    labelFirst?: boolean;
    /** It follows from another number, which is the one that holds */
    follows?: boolean;
    /** Takes a number typed in its place */
    onType?: (typed: number) => void;
    children?: ReactNode;
}) {
    return (
        <span className="flex items-center gap-2" data-testid={testId}>
            {labelFirst && children && (
                <span className="pr-2 pl-4">{children}</span>
            )}
            <IconButton
                label={lessLabel}
                disabled={!canLess}
                onClick={() => runAction(less)}
                className={TOUCH}
                testId={`${testId}-less`}
            >
                <MinusIcon size={14} />
            </IconButton>
            <Count
                value={value ?? "–"}
                className={follows ? "text-text-subtitle" : undefined}
                onType={canLess || canMore ? onType : undefined}
                testId={`${testId}-value`}
            />
            <IconButton
                label={moreLabel}
                disabled={!canMore}
                onClick={() => runAction(more)}
                className={TOUCH}
                testId={`${testId}-more`}
            >
                <PlusIcon size={14} />
            </IconButton>
            {!labelFirst && children && (
                <span className="pl-2">{children}</span>
            )}
        </span>
    );
}

/** The number typed, "½" and "1½" too; `null` when it's none */
export function typedCount(text: string): number | null {
    const [, whole, half] = /^(\d*(?:[.,]\d+)?)(½|\s*1\/2)?$/.exec(
        text.trim(),
    ) ?? [null, "", undefined];
    if (!whole && !half) return null;
    return Number((whole || "0").replace(",", ".")) + (half ? 0.5 : 0);
}

/** A stepper's number, which a click makes a box to type another in */
function Count({
    value,
    className = "",
    onType,
    testId,
}: {
    value: string;
    className?: string;
    onType?: (typed: number) => void;
    testId: string;
}) {
    const { t } = useTranslate();
    const [typing, setTyping] = useState(false);
    const button = useRef<HTMLButtonElement>(null);
    /** Opened from the keyboard, which then goes on from the number */
    const byKey = useRef(false);
    useEffect(() => {
        if (!typing && byKey.current) button.current?.focus();
        if (!typing) byKey.current = false;
    }, [typing]);
    const size = "min-w-16 text-center tabular-nums";
    if (!onType)
        return (
            <output className={`${size} ${className}`} data-testid={testId}>
                {value}
            </output>
        );
    if (typing)
        return (
            <TypedCount
                from={value === "–" ? "" : value}
                onDone={(typed, how) => {
                    if (how === "left") byKey.current = false;
                    setTyping(false);
                    if (typed !== null) onType(typed);
                }}
                testId={`${testId}-input`}
            />
        );
    return (
        <Tip label={t("ripple.typeCount")}>
            <button
                ref={button}
                type="button"
                className={`${size} ${className} ${TOUCH} rounded-4 hover:text-accent min-h-24 cursor-text`}
                // Or another number's box goes at the press, and this has moved by the click
                onPointerDown={keepFocus}
                onClick={(e) => {
                    byKey.current = e.detail === 0;
                    setTyping(true);
                }}
                data-testid={testId}
            >
                {value}
            </button>
        </Tip>
    );
}

/** A button keeps the focus where it is, and may take the box away: the number is kept first */
const isButton = (pressed: Element) => pressed.closest("button") !== null;

/** The box, starting at `from`. `onDone` has the number to take, if any, and what ended it */
function TypedCount({
    from,
    onDone,
    testId,
}: {
    from: string;
    onDone: (typed: number | null, how: "key" | "left") => void;
    testId: string;
}) {
    const { t } = useTranslate();
    const [text, setText] = useState(from);
    const box = useRef<HTMLInputElement>(null);
    /** Kept or dropped: the box going away blurs it too */
    const over = useRef(false);
    useBlurOnPressOutside(box, isButton);
    const done = (how: "key" | "left", keep = true) => {
        if (over.current) return;
        over.current = true;
        onDone(keep && text !== from ? typedCount(text) : null, how);
    };
    return (
        <input
            ref={box}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
            onBlur={() => done("left")}
            onKeyDown={(e) => {
                // Its keys are its own: Enter keeps the number and doesn't also put the tool away
                e.stopPropagation();
                if (e.key === "Enter") {
                    // Or the same press opens it again, once its button has the focus
                    e.preventDefault();
                    done("key");
                } else if (e.key === "Escape") done("key", false);
            }}
            inputMode="decimal"
            aria-label={t("ripple.typeCount")}
            className="rounded-4 border-stroke bg-fg-1 touch:min-h-44 w-40 border px-4 py-2 text-center tabular-nums"
            data-testid={testId}
        />
    );
}
