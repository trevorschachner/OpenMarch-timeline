/**
 * When the 3D View draws (docs/3d/fidelity.md, P7.2): only while something
 * moves, at about 60 fps on mains power and 30 on battery. A paused show with
 * a still camera draws nothing, which is most of the battery the window can
 * save. On a 120 Hz display the mains cap halves the GPU work of playback;
 * a camera the viewer is moving still draws at the display's full rate.
 *
 * The cap counts display refreshes instead of timing them: it measures the
 * display's interval from animation-frame timestamps and draws every Nth
 * refresh, so frames are evenly spaced at any refresh rate. A 60 or 75 Hz
 * display draws every refresh on mains, 120 and 144 Hz every second one.
 *
 * Pure: the scene's `DrawWhenNeeded` feeds it the time, the display's
 * refreshes and what is moving, and turns its answers into `invalidate()`
 * calls.
 */

/** Frame rate to aim for on battery power. */
export const BATTERY_FPS = 30;

/**
 * Frame rate to aim for on mains power while the camera is still: playback,
 * and the frames after an edit, a seek or a resize. Drill moves at marching
 * tempo gain nothing visible above 60 fps, and a 120 Hz display would
 * otherwise draw every frame twice as often.
 */
export const MAINS_FPS = 60;

/** How many refresh intervals the display's rate is measured over. */
const INTERVAL_SAMPLES = 12;
/** Fewer than this and the display's rate is unknown: draw every refresh. */
const MIN_INTERVAL_SAMPLES = 4;
/** A gap longer than this (ms) is a stall or a hidden window, not a refresh. */
const MAX_INTERVAL_MS = 50;
/**
 * A measured rate must move this far from the current choice before the
 * choice changes, so a display halfway between two (75 Hz on battery) doesn't
 * flip between them.
 */
const EVERY_HYSTERESIS = 0.6;
/** Refreshes without a frame before the refresh counter stops itself. */
const IDLE_REFRESHES = 2;

export interface DrawState {
    /** Keep drawing until this time (ms), whatever moves. */
    awakeUntil: number;
    /** The refresh the last frame was drawn in (its timestamp, ms), or null before the first. */
    frameRefreshMs: number | null;
    /** A frame was drawn since the last counted refresh. */
    drew: boolean;
    /** Refreshes still to pass before asking for the next capped frame. */
    skipsLeft: number;
    /** Refreshes in a row with no frame drawn and none waited for. */
    idleRefreshes: number;
    /** The last counted refresh's timestamp (ms), or null when not counting. */
    lastRefreshMs: number | null;
    /** The newest refresh intervals (ms), oldest first. */
    intervals: number[];
    /** The last "draw every Nth refresh" chosen, and the rate it was for. */
    every: number;
    everyFps: number | null;
}

export function createDrawState(): DrawState {
    return {
        awakeUntil: 0,
        frameRefreshMs: null,
        drew: false,
        skipsLeft: 0,
        idleRefreshes: 0,
        lastRefreshMs: null,
        intervals: [],
        every: 1,
        everyFps: null,
    };
}

/** Keeps drawing for `ms` from `now`, for a change whose effect plays out over time. */
export function wake(state: DrawState, now: number, ms: number): void {
    state.awakeUntil = Math.max(state.awakeUntil, now + ms);
}

/**
 * A frame is being drawn, in the display refresh with this animation-frame
 * timestamp. Any count toward a capped frame starts over, so a frame a wake
 * drew early isn't followed by the one the cap had been waiting to draw.
 */
export function noteFrame(state: DrawState, refreshMs: number): void {
    state.frameRefreshMs = refreshMs;
    state.drew = true;
    state.skipsLeft = 0;
}

/**
 * True while the battery frame cap holds the frame rate below the quality
 * fallback's threshold: always on battery. (The mains cap, 60, doesn't.)
 */
export function frameCapped(onBattery: boolean): boolean {
    return onBattery;
}

export interface DrawInputs {
    /** Something animates continuously: playback. */
    moving: boolean;
    onBattery: boolean;
    /**
     * The camera moved since the last frame: a drag, a wheel zoom, a fly-to
     * or a coast. Uncapped on mains power, so the camera feels as smooth as
     * the display allows.
     */
    cameraMoving?: boolean;
}

/** The frame rate to aim for, or null for every display frame. */
export function frameCapFps(inputs: DrawInputs): number | null {
    if (frameCapped(inputs.onBattery)) return BATTERY_FPS;
    return inputs.cameraMoving ? null : MAINS_FPS;
}

/**
 * True when anything still asks for frames: playback, a camera move, or a
 * wake window that hasn't run out. When false the window draws nothing
 * until something wakes it.
 */
export function isAnimating(
    state: DrawState,
    now: number,
    inputs: DrawInputs,
): boolean {
    return inputs.moving || !!inputs.cameraMoving || now < state.awakeUntil;
}

/**
 * The display's refresh interval (ms): the median of the newest measured
 * intervals, so a dropped refresh or two doesn't move it. Null until enough
 * refreshes have been counted.
 */
export function displayIntervalMs(state: DrawState): number | null {
    if (state.intervals.length < MIN_INTERVAL_SAMPLES) return null;
    const sorted = [...state.intervals].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Draw every how many refreshes to come nearest `fps` on a display with this
 * refresh interval: 1 at 60 and 75 Hz for 60 fps, 2 at 120 and 144 Hz. Never
 * less than 1, and 1 while the interval is unknown. `current` is the choice
 * in use, kept unless the display has clearly changed.
 */
export function refreshesPerFrame(
    fps: number,
    intervalMs: number | null,
    current?: number,
): number {
    if (intervalMs === null || !(intervalMs > 0)) return 1;
    const ratio = 1000 / fps / intervalMs;
    if (
        current !== undefined &&
        current >= 1 &&
        Math.abs(ratio - current) <= EVERY_HYSTERESIS
    )
        return current;
    return Math.max(1, Math.round(ratio));
}

/**
 * After a frame at `now`: how many display refreshes to let pass before
 * asking for the next one. 0 means ask now (it draws on the next refresh),
 * 1 means skip one refresh, and null means nothing moves, so stop drawing.
 * A wait is counted down by `noteRefresh`.
 */
export function nextFrameWait(
    state: DrawState,
    now: number,
    inputs: DrawInputs,
): number | null {
    if (!isAnimating(state, now, inputs)) return null;
    const fps = frameCapFps(inputs);
    if (fps === null) return 0;
    const interval = displayIntervalMs(state);
    const every = refreshesPerFrame(
        fps,
        interval,
        state.everyFps === fps ? state.every : undefined,
    );
    state.every = every;
    // Only a choice made from a measured rate is worth holding on to.
    state.everyFps = interval === null ? null : fps;
    state.skipsLeft = every - 1;
    return state.skipsLeft;
}

/** What the refresh counter does after a refresh. */
export type RefreshAction =
    /** Ask for a frame now, and keep counting. */
    | "draw"
    /** Keep counting. */
    | "count"
    /** Nothing is drawing: stop counting until the next frame. */
    | "stop";

/**
 * One display refresh, with its animation-frame `timestamp` (ms). Measures
 * the display's interval, and counts down the wait `nextFrameWait` set: when
 * it runs out the answer is "draw".
 *
 * The refresh a frame was drawn in doesn't count toward that frame's wait,
 * whichever of the two ran first in it.
 */
export function noteRefresh(
    state: DrawState,
    timestamp: number,
): RefreshAction {
    if (state.lastRefreshMs !== null) {
        const interval = timestamp - state.lastRefreshMs;
        if (interval > 0 && interval <= MAX_INTERVAL_MS) {
            state.intervals.push(interval);
            if (state.intervals.length > INTERVAL_SAMPLES)
                state.intervals.shift();
        }
    }
    state.lastRefreshMs = timestamp;

    const drew = state.drew;
    state.drew = false;
    if (state.skipsLeft > 0) {
        state.idleRefreshes = 0;
        if (state.frameRefreshMs === timestamp) return "count";
        state.skipsLeft -= 1;
        return state.skipsLeft === 0 ? "draw" : "count";
    }
    if (drew) {
        state.idleRefreshes = 0;
        return "count";
    }
    state.idleRefreshes += 1;
    if (state.idleRefreshes < IDLE_REFRESHES) return "count";
    state.idleRefreshes = 0;
    state.lastRefreshMs = null;
    return "stop";
}

/**
 * Shadows: the sun's shadow camera is fixed on the field, so a camera move
 * never changes the shadow map. It is redrawn only for a while after a
 * change to what casts or lights (kit, lighting, quality, a show edit or a
 * clock change) and while the show plays, instead of every frame.
 */
export const SHADOW_REFRESH_MS = 4000;

/** A camera's world matrix and projection, flattened, to spot a move. */
export type CameraPose = number[];

/**
 * Copies `matrixWorld` and `projection` (16 numbers each) into `last` and
 * returns true if any of them changed: the camera moved, turned or zoomed.
 */
export function cameraPoseChanged(
    last: CameraPose,
    matrixWorld: ArrayLike<number>,
    projection: ArrayLike<number>,
): boolean {
    let changed = last.length !== 32;
    for (let i = 0; i < 32; i++) {
        const v = i < 16 ? matrixWorld[i] : projection[i - 16];
        if (last[i] !== v) {
            changed = true;
            last[i] = v;
        }
    }
    return changed;
}

export interface ShadowState {
    /** Redraw the shadow map on frames before this time (ms). */
    refreshUntil: number;
}

export function createShadowState(): ShadowState {
    return { refreshUntil: 0 };
}

export function refreshShadows(
    state: ShadowState,
    now: number,
    ms: number,
): void {
    state.refreshUntil = Math.max(state.refreshUntil, now + ms);
}

export function shadowsNeedUpdate(state: ShadowState, now: number): boolean {
    return now < state.refreshUntil;
}
