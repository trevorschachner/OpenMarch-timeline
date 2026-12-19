import { create } from "zustand";
import type { DatabaseCue } from "@/db-functions/cues";

/**
 * The Ripple popover (a Position cue passed through its performers one step after another,
 * `ripple.ts`): which cue it ripples, or null when closed. The Position lane draws it at that
 * cue's bar; the cue's menu and Ripple… in the command palette open it. While it is open it says
 * what it would make, so the field can number the performers in their order and the lane can draw
 * the cues it would leave.
 */
export const useRippleStore = create<{
    readonly cueId: number | null;
    /** Each performer's step, from 1, in the ripple as the popover has it now */
    readonly steps: ReadonlyMap<number, number> | null;
    /** The cues the ripple would leave (`cuesAfterRipple`), for the lane to draw */
    readonly after: readonly DatabaseCue[] | null;
    readonly open: (cueId: number) => void;
    readonly preview: (
        steps: ReadonlyMap<number, number> | null,
        after: readonly DatabaseCue[] | null,
    ) => void;
    readonly close: () => void;
}>((set) => ({
    cueId: null,
    steps: null,
    after: null,
    open: (cueId) => set({ cueId, steps: null, after: null }),
    preview: (steps, after) => set({ steps, after }),
    close: () => set({ cueId: null, steps: null, after: null }),
}));
