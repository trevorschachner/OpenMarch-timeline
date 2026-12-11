/**
 * The sabre family: its holds and positions. Frame and landmarks as in
 * `holds.ts`. Pure: no three.js.
 */
import { unit } from "../instruments/arm";
import type { Hold, HoldState } from "../instruments/holds";
import type { GuardFamily } from "./index";

export const SABRE_HOLDS: Record<HoldState, Hold> = {
    up: {
        family: "sabre",
        state: "up",
        // present: the blade vertical in front of the right shoulder
        right: {
            elbow: [-0.301, 1.293, 0.129],
            wrist: [-0.1, 1.3, 0.3],
            fingers: unit([0, 1, 0]),
        },
        left: {
            elbow: [0.231, 1.202, -0.047],
            wrist: [0.25, 0.95, 0.03],
            fingers: unit([0, -1, 0]),
        },
        instrument: {
            origin: [-0.1, 1.3, 0.3],
            bellAxis: [0.0, 1.0, 0.0],
            capsAxis: [0.0, 0.0, 1.0],
        },
    },
    carry: {
        family: "sabre",
        state: "carry",
        // at the right hip, blade up along the shoulder
        right: {
            elbow: [-0.306, 1.233, -0.024],
            wrist: [-0.3, 1.0, 0.1],
            fingers: unit([0, 1, 0]),
        },
        left: {
            elbow: [0.231, 1.202, -0.047],
            wrist: [0.25, 0.95, 0.03],
            fingers: unit([0, -1, 0]),
        },
        instrument: {
            origin: [-0.3, 1.0, 0.1],
            bellAxis: [0.0, 1.0, 0.0],
            capsAxis: [0.0, 0.0, 1.0],
        },
    },
    trail: {
        family: "sabre",
        state: "trail",
        // at the right hip, blade up along the shoulder
        right: {
            elbow: [-0.306, 1.233, -0.024],
            wrist: [-0.3, 1.0, 0.1],
            fingers: unit([0, 1, 0]),
        },
        left: {
            elbow: [0.231, 1.202, -0.047],
            wrist: [0.25, 0.95, 0.03],
            fingers: unit([0, -1, 0]),
        },
        instrument: {
            origin: [-0.3, 1.0, 0.1],
            bellAxis: [0.0, 1.0, 0.0],
            capsAxis: [0.0, 0.0, 1.0],
        },
    },
};

/** The sabre's positions and moves: none yet (box D adds them). */
export const SABRE: GuardFamily = { positions: {}, moves: {} };
