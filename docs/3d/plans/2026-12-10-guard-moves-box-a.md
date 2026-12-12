<!-- cspell:words gpos smoothstep -->

# Guard moves, box A: the move player — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Guard Position cues draw in the 3D View through one tested move sampler, proven with rifle port arms, rifle present, a rifle single toss and a flag drop spin, and checkable on a scrub page.

**Architecture:** A move is plain data in `view3d/core/guard/`. A pure sampler turns a move, a cue length and a tempo into a `Hold` (both arms' targets and the piece's frame) at any point in counts. A Horn bake row is that sampler run once per sample. `gripMatrix` already places the prop bone at the hold's instrument frame wherever the right hand is, so a sampled `Hold` per frame drives both arms and the piece, in the hand or in the air, anchored to the chest. No `propPath`, no `propInBody`.

**Tech stack:** TypeScript, three.js (render and window layers only), Vitest, Vite (web preview), Playwright for the contact sheet.

**Spec:** [2026-12-10-guard-moves.md](2026-12-10-guard-moves.md). Read it first. The move vocabulary, counts and hand positions are in `~/Projects/guard-animation-refs/references.md` (outside the repo; never name its videos or channels in the repo).

## Global constraints

- Work in the `OpenMarch-3d-guard-moves` worktree, branch `3d/guard-moves`. Push to the `fork` remote only. Open no pull request; the owner reviews first.
- `view3d/core/` imports no three.js, React, Electron or database code (ADR 0010 D-1). Vectors are `Vec3` tuples in meters, body space, as in `holds.ts`.
- No migration, no change to `compile.ts`, no new cue values in box A.
- No visible change for a performer with no Position cue: winds, battery, flag, swing flags and sabre draw exactly as on `timeline/main`. Rifle port arms is today's level pose.
- Swing flags and double swing flags ignore flag moves and keep their hold.
- Never use `git stash` (the stash list is shared across worktrees).
- Don't run the whole suite. Per task: `pnpm --dir apps/desktop exec tsc --noEmit` and the focused Vitest files. Fresh worktree first: `pnpm install`, then `pnpm --filter "@openmarch/desktop^..." build`. ESLint needs `NODE_OPTIONS=--max-old-space-size=12288` on this machine.
- Commit messages describe the change. No AI attribution or co-author lines.
- American spelling. "Sabre" is the piece's name.

## Review focus

1. **A toss while marching.** The piece must not slide in the hands as the Feet clip bobs the chest, and a toss travels with the performer. Test in Task 5 (compose check on a marching clip).
2. **An equipment change in the middle of a move.** A rifle toss whose performer is handed a flag on its second count must not draw a flag doing a rifle toss. Test in Task 4.
3. **A move cut short by the next cue.** A second toss starting before the first one's settle ends, or a lasting position landing inside a toss: the later event wins from its start and nothing plays a negative or zero-length row. Test in Task 4.
4. **Extreme tempo and length.** 40 bpm with a length-6 toss, 220 bpm with a length-2 toss: the rise is clamped, the turn count is unchanged, no NaN in any sample. Test in Task 2.
5. **A value this build has no move for** (`sabre.toss1` until box D): the hold underneath stays, as today. Test in Task 4.

---

## File structure

| File                                                       | Responsibility                                                                   |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `view3d/core/guard/move.ts` (new)                          | The `GuardMove` data types                                                       |
| `view3d/core/guard/arc.ts` (new)                           | Time in the air to rise; the balance point's path                                |
| `view3d/core/guard/sample.ts` (new)                        | `sampleMove`, `sampleChange`, `moveSpan`                                         |
| `view3d/core/guard/rifle.ts`, `flag.ts`, `sabre.ts` (new)  | One family each: its positions (as `Hold`s) and moves                            |
| `view3d/core/guard/index.ts` (new)                         | The registry; the only file that names all three families                        |
| `view3d/core/guard/__test__/checkMove.ts` (new)            | The checks every move must pass, reused by boxes B, C, D                         |
| `view3d/core/instruments/holds.ts`                         | Export `elbowFor`, `armTo`, shoulders and arm lengths; the guard tables move out |
| `view3d/core/marchers/hornChannel.ts`, `equipmentSpans.ts` | Events carry a position or a move                                                |
| `view3d/window/performers/marchers/hornRows.ts`            | `work:` and `gpos:` rows                                                         |
| `view3d/render/channelBake.ts`                             | A row sampled per frame                                                          |
| `packages/core/src/cues/library/` (new folder)             | Guard values, one file per family                                                |
| `apps/desktop/view3d-web/scrub/` (new)                     | The scrub page                                                                   |

Paths under `view3d/` are under `apps/desktop/src/`.

---

### Task 1: Guard positions as their own holds, and the family split

**Files:**

- Create: `view3d/core/guard/index.ts`, `rifle.ts`, `flag.ts`, `sabre.ts`
- Modify: `view3d/core/instruments/holds.ts` (move `FLAG`, `FLAG_PRESENT`, `SWING*`, `RIFLE*`, `SABRE` and their helpers into the family files; export `elbowFor`, `armTo`, `SHOULDER_L`, `SHOULDER_R`, `UPPER_ARM`, `FOREARM`)
- Modify: `packages/core/src/cues/library.ts` → values for flag, rifle and sabre move to `packages/core/src/cues/library/guardFlag.ts`, `guardRifle.ts`, `guardSabre.ts`, each exporting `values: readonly CueValue[]`, spread into `CUE_LIBRARY` in the order they have today
- Test: `view3d/core/guard/__test__/positions.test.ts`; existing `holds` and library tests must pass unchanged

**Interfaces — produces:**

```ts
// view3d/core/guard/index.ts
export type GuardFamilyId = "flag" | "rifle" | "sabre";
export interface GuardFamily {
  /** Position cue value (no "builtin:" prefix) to its hold, e.g. "rifle.present". */
  positions: Readonly<Record<string, Hold>>;
  moves: Readonly<Record<string, GuardMove>>; // empty until Task 3
  /** The position a HoldState of "up" means for this family; absent keeps today's table. */
  defaultPosition?: string;
}
export const GUARD_FAMILIES: Readonly<Record<GuardFamilyId, GuardFamily>>;
/** A hold by state, as today, or by guard position id. */
export type HoldRef = HoldState | `${GuardFamilyId}.${string}`;
/** The hold `ref` names in `family`; a position of another family gives the family's "up". */
export function holdOf(family: HoldFamily, ref: HoldRef): Hold;
/** The guard position a Position cue value names, or null. */
export function guardPositionOf(value: string | null): HoldRef | null;
```

`rifle.ts` positions: `rifle.portArms` is `RIFLE_LEVEL` unchanged. `rifle.present` is new, a first take: the rifle vertical on the body's center line, muzzle up, right hand at the wrist of the stock near the belly button, left hand on the fore-end at chest height, about 0.25 m in front of the chest. `flag.ts` and `sabre.ts` get the existing three-state tables unchanged and no positions yet (boxes B and D add them). `hold(family, state)` keeps working for every family by delegating guard families to the registry.

- [ ] **Step 1: Write the failing tests**

```ts
it("port arms is today's level pose", () => {
  expect(holdOf("rifle", "rifle.portArms")).toEqual(hold("rifle", "up"));
});
it("present stands the rifle up on the center line", () => {
  const h = holdOf("rifle", "rifle.present");
  expect(h.instrument.bellAxis[1]).toBeGreaterThan(0.95); // +Z of the piece points up
  expect(Math.abs(h.instrument.origin[0])).toBeLessThan(0.05);
  expect(h.left.wrist[1]).toBeGreaterThan(h.right.wrist[1]);
});
it("a position of another family falls back on the family's up", () => {
  expect(holdOf("flag", "rifle.present")).toEqual(hold("flag", "up"));
});
it("names positions from cue values", () => {
  expect(guardPositionOf("builtin:rifle.present")).toBe("rifle.present");
  expect(guardPositionOf("builtin:horn.up")).toBeNull();
  expect(guardPositionOf("builtin:rifle.toss1")).toBeNull();
});
it("every hand of every guard position is within reach", () => {
  /* |wrist - shoulder| <= UPPER_ARM + FOREARM + 1e-3 */
});
```

- [ ] **Step 2: Run** `pnpm --dir apps/desktop exec vitest run src/view3d/core/guard` — FAIL (module missing)
- [ ] **Step 3: Implement** the registry, the three family files and the two splits
- [ ] **Step 4: Run** the new test, `vitest run src/view3d/core` and `pnpm --filter @openmarch/core exec vitest run src/cues` — PASS, with `CUE_LIBRARY` ids in the same order as before (add an assertion comparing against the id list captured before the split)
- [ ] **Step 5: Commit** `refactor(3d): guard holds and cue values split by family, positions keyed by value`

---

### Task 2: The move format, the arc and the sampler

**Files:**

- Create: `view3d/core/guard/move.ts`, `arc.ts`, `sample.ts`, `__test__/arc.test.ts`, `__test__/sample.test.ts`, `__test__/checkMove.ts`

**Interfaces — produces:**

```ts
// move.ts
export type Plane = "toaster" | "parallel" | "45";
/** A hand on the piece (meters along the piece's +Z from its origin) or free in body space. */
export type HandKey =
  | { on: number; out?: Vec3; palm?: Vec3 }
  | { wrist: Vec3; fingers: Vec3; out?: Vec3 };
export interface MoveKey {
  /** Counts from the move's first click (negative: the prep). */
  at: number;
  /** The piece's frame, as Hold["instrument"]. */
  piece: Hold["instrument"];
  right: HandKey;
  left: HandKey;
  head?: Hold["head"];
}
export interface GuardMove {
  id: string; // "rifle.toss1"
  family: GuardFamilyId;
  kind: "toss" | "spin";
  /** Counts of prep before the first click. */
  lead: number;
  /** toss: keys from -lead to 0 (the release). spin: one loop's keys from 0 to `loop`. */
  keys: readonly MoveKey[];
  /** spin only: counts per loop. */
  loop?: number;
  /** toss only */
  air?: {
    turns: number; // whole turns, signed: + is counterclockwise from the performer's view
    plane: Plane;
    balance: number; // meters along +Z from the origin to the balance point
    catchEarly: 0 | 0.5; // counts before the last click
    minLength: number;
    /** The catch: the piece's frame and hands as it lands. */
    catch: MoveKey; // its `at` is ignored
    /** Hands while the piece is up. */
    ready: { right: HandKey; left: HandKey; head?: Hold["head"] };
  };
}

// arc.ts
export const G = 9.81;
export const RISE_MIN = 0.3,
  RISE_MAX = 6; // meters
export const AIR_BUCKET_S = 0.25;
/** Seconds in the air, rounded to the bucket (never below one bucket). */
export function airBucket(seconds: number): number;
/** Rise above the straight line from release to catch: G * t² / 8, clamped. */
export function riseFor(seconds: number): number;

// sample.ts
export interface MoveContext {
  length: number; // the cue's length in counts
  airSeconds: number; // already bucketed; ignored for a spin
  from: Hold; // the position underneath, before
  to: Hold; // the position underneath, after
}
export interface MoveSample {
  hold: Hold; // arms, piece frame, head
  inAir: boolean;
  /** Turns per count about the plane's axis at this instant, signed. */
  turnRate: number;
  plane: Plane;
}
/** Counts of row before the first click, and the row's whole length (lead + length + 1 settle count). */
export function moveSpan(
  move: GuardMove,
  length: number,
): { lead: number; total: number };
/** `t` in counts from the first click, from -lead to length + 1. */
export function sampleMove(
  move: GuardMove,
  ctx: MoveContext,
  t: number,
): MoveSample;
/** A change between two positions of one family at `u` (0 to 1): the piece's frame eased, both hands kept on their grip points. */
export function sampleChange(from: Hold, to: Hold, u: number): Hold;
```

Behavior the tests pin:

- Timeline of a toss of length L: `[-lead, 0]` blends from `ctx.from` through the prep keys to the release key at 0; `[0, L - 1 - catchEarly]` is the air; from the catch to `L` the piece settles from `air.catch` to `ctx.to`; `[L, L + 1]` holds `ctx.to`.
- In the air the balance point moves on a straight line from its release position to its catch position plus `riseFor(airSeconds) * 4u(1-u)` in +Y, and the piece turns `turns` whole turns about the plane's axis through the balance point at a constant rate. Plane axes in body space: toaster is +Z (forward), parallel is +Y, 45 is `unit([0, 1, 1])`.
- A spin of length L loops its keys for L counts (for a loop that ends half a turn from upright, an odd L spins L - 1 counts and holds), blends in from `ctx.from` over the first quarter count and out to `ctx.to` over the last.
- A hand `on` the piece has its wrist at the grip point backed off by 0.075 m against `fingers` (the palm), elbow from the exported `elbowFor` with `out` (default: straight out to that side and down, `[∓1, -0.5, 0]`). The length under `L < air.minLength` is treated as `minLength`.
- `sampleChange` expresses each hold's wrists in its own piece frame, interpolates the frame (origin lerp, axes slerp, smoothstep) and the wrists in the frame.

`checkMove(move, {from, to})` runs a move at lengths `minLength`, default and 6, at 0.25, 0.5 and 1.0 s per count, 60 samples per count, and asserts: no NaN; `hold` equals `from` at `-lead` and `to` at `L`; `inAir` is false at `t <= 0` and true just after; the piece's frame is continuous (origin jump under 0.12 m and axis turn under 40 degrees between samples); release and catch fall on their clicks; the net turn in the air equals `turns`; while not in the air at least one hand is `on` and within 0.02 m of the piece; every wrist is within reach plus 0.02 m; the balance point never enters the head sphere (center `[0, 1.62, 0]`, radius 0.14) or the torso box (|x| < 0.17, 0.95 < y < 1.5, |z| < 0.11).

- [ ] **Step 1: Write the failing tests**

```ts
// arc.test.ts
expect(riseFor(1.0)).toBeCloseTo(1.226, 3);
expect(riseFor(0.5)).toBeCloseTo(0.307, 3);
expect(riseFor(0.1)).toBe(RISE_MIN);
expect(riseFor(4)).toBe(RISE_MAX);
expect(airBucket(0.62)).toBe(0.5);
expect(airBucket(0.05)).toBe(0.25);
// sample.test.ts, with a small fixture toss (turns 1, toaster, lead 0.5, catchEarly 0)
it("releases on the first click and catches on the last", ...);   // inAir false at 0, true at 0.01, true at L-1-0.01, false at L-1
it("peaks halfway by riseFor", ...);                              // balance y at mid-air minus the line's y ≈ riseFor(airSeconds)
it("turns exactly once in the air", ...);
it("catches half a count early when the move says so", ...);
it("treats a too-short cue as the minimum length", ...);
it("survives 40 bpm at length 6 and 220 bpm at length 2", ...);   // no NaN, rise clamped, turns unchanged
it("a change keeps both hands on the piece", ...);                // sampleChange: wrists' piece-frame coordinates match the lerp at u = 0.5
```

- [ ] **Step 2: Run** `vitest run src/view3d/core/guard` — FAIL
- [ ] **Step 3: Implement** `arc.ts`, `sample.ts`, `checkMove.ts`
- [ ] **Step 4: Run** — PASS; `tsc --noEmit` clean
- [ ] **Step 5: Commit** `feat(3d): guard move format and sampler`

---

### Task 3: Two moves — rifle single toss and flag drop spin

**Files:**

- Modify: `view3d/core/guard/rifle.ts` (`moves["rifle.toss1"]`), `flag.ts` (`moves["flag.dropSpin"]`)
- Test: `view3d/core/guard/__test__/rifle.test.ts`, `flag.test.ts`

**Interfaces — consumes** Task 2's types. **Produces** `guardMoveOf(value: string | null): GuardMove | null` in `index.ts`.

Values from the reference pack and technique.md:

- `rifle.toss1`: toss, toaster plane, 1 turn, counterclockwise from the performer's view, `lead` 0.5, `catchEarly` 0, `minLength` 2, balance point at the bolt (0.36 m toward the muzzle from the wrist of the stock; check against the model in `guard.ts`). Prep: the right hand pushes the butt down, the left lifts and opens. Release at shoulder height (y ≈ 1.4). Catch level: right hand under at the neck, left over the muzzle end, wrists below elbows. Head tilts up 25 degrees while the piece is up.
- `flag.dropSpin`: spin, toaster plane, `loop` 2, half a turn per count, counterclockwise from the performer's view, `lead` 0. Keys from right shoulder position: pole vertical on the center line, left hand on the bottom cap at the belly button, right hand at the tab. Count 1: silk down, hands together near the belly button. Count 2: upright again. Hands stay within 0.15 m of the belly button `[0, 1.1, 0.2]`.

- [ ] **Step 1: Write the failing tests**

```ts
// rifle.test.ts
it("passes the move checks from port arms", () =>
    checkMove(guardMoveOf("builtin:rifle.toss1")!, { from: holdOf("rifle", "rifle.portArms"), to: holdOf("rifle", "rifle.portArms") }));
it("passes the move checks from present", ...);
it("releases at shoulder height and peaks about 1 ft above it at 120 bpm, length 2", ...);  // release balance y in [1.3, 1.5]; peak - release in [0.28, 0.33]
// flag.test.ts
it("passes the move checks from the flag's up hold", ...);
it("is silk-down on count 1 and upright on count 2", ...);   // piece +Z · +Y < -0.95 at t=1, > 0.95 at t=2
it("spins two counts of a length-3 cue and stands on the third", ...);
it("keeps the hands near the belly button", ...);
```

- [ ] **Step 2: Run** — FAIL
- [ ] **Step 3: Write** the two moves' keys
- [ ] **Step 4: Run** — PASS
- [ ] **Step 5: Commit** `feat(3d): rifle single toss and flag drop spin as guard moves`

---

### Task 4: Events — the channel plays positions and moves

**Files:**

- Modify: `view3d/core/marchers/hornChannel.ts`, `equipmentSpans.ts`, `view3d/window/performers/performerChannel.ts`, `windowHorn.ts`, and the readers the type change reaches (`Performers.tsx`, `marcherMotion.ts`, `field/three/figures/figureLooks.ts`, `bakeFigures.ts`)
- Test: `view3d/core/marchers/__test__/hornChannel.test.ts`, `equipmentSpans.test.ts`, the `performerChannel` test

**Interfaces — produces:**

```ts
export interface HornEvent {
  from: number;
  to: number;
  state: HoldRef; // was HoldState
  fromState: HoldRef | null;
  /** A move playing from `from` to `to`; `state` is the position underneath it. */
  work?: { move: string; length: number; airSeconds: number };
}
```

Rules:

- `hornHoldOf(value)` returns `guardPositionOf(value)` for a guard position, as well as the three horn states.
- A momentary segment whose value has a move (`guardMoveOf`) emits a work event from `seg.from - lead` to `seg.from + length + 1` (clipped to the event before it, as transitions are), then a hold of the state underneath at its end. `airSeconds` is `airBucket` of the air's counts times `secondsPerCount` at the release count. A value with no move emits nothing, as today.
- `heldHornEvents` drops a work event whose family is not the move's family at its release count, and ends one at an equipment swap inside it.
- `LookState.hold` becomes `HoldRef`. During a work event the look is the state underneath, so the 2D figures show the position and nothing new for the move.
- A later event starting inside a work event wins from its own start.

- [ ] **Step 1: Write the failing tests** — one per rule above, plus: `builtin:rifle.present` lasting on count 4 with transition 2 gives a transition event to `"rifle.present"`; `builtin:sabre.toss1` (no move yet) leaves the events unchanged; a flag handed out on count 6 ends a rifle toss that released on 5; two tosses on counts 5 and 6 give two work events, the second starting at 5.5; the look events of a toss name only position looks.
- [ ] **Step 2: Run** `vitest run src/view3d/core/marchers src/view3d/window/performers` — FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** the same, and `tsc --noEmit` — PASS
- [ ] **Step 5: Commit** `feat(3d): the equipment channel plays guard positions and moves`

---

### Task 5: Bake rows — a row sampled per frame

**Files:**

- Modify: `view3d/render/channelBake.ts`, `view3d/window/performers/marchers/hornRows.ts`, `marcherBodies.ts` or wherever `hornPlay` and `hornRowsOf` are called
- Test: `view3d/render/__test__/channelBake.test.ts`, `view3d/window/performers/marchers/__test__/hornRows.test.ts`

**Interfaces — produces:**

```ts
// channelBake.ts
export interface HornRowSpec {
  name: string;
  from: ArmHold;
  to?: ArmHold;
  frames?: number;
  /** The pose at each point `u` (0 to 1) of the row, in place of `from`/`to`. */
  at?: (u: number) => ArmHold;
  propPath?: (u: number) => THREE.Matrix4; // unchanged
}
// hornRows.ts
export const workRowName: (
  family: HoldFamily,
  move: string,
  from: HoldRef,
  to: HoldRef,
  length: number,
  airSeconds: number,
) => string;
//   "work:rifle:rifle.toss1:rifle.portArms>rifle.portArms:L2:a0.5"
export const changeRowName: (
  family: HoldFamily,
  from: HoldRef,
  to: HoldRef,
) => string;
//   "gpos:rifle:rifle.portArms>rifle.present"
export function armHoldOf(skeleton: THREE.Skeleton, hold: Hold): ArmHold;
```

Rules:

- A `work:` row has `moveSpan(...).total * SAMPLES_PER_COUNT` frames and bakes `armHoldOf(skeleton, sampleMove(...).hold)` per frame. `hornPlay` plays it once at rate 1 with its phase at the event's `from`.
- A transition between two holds where either is a guard position bakes a `gpos:` row from `sampleChange`, played like a `trans:` row. Horn-state transitions keep `trans:`.
- Hold rows take a `HoldRef`: `hold:rifle:rifle.present`. Update the row-name patterns in `hornRowSpec`.
- The bake is rebuilt when the set of row names changes. Log the bake time as today, and keep the number of distinct `work:` rows small: `airSeconds` comes bucketed from the event; nothing else varies per performer.

- [ ] **Step 1: Write the failing tests**

```ts
it("bakes a sampled row frame by frame", ...);   // spec with at(u): prop bone matrix at frame i equals placement of at(i/frames)
it("puts the prop at the hold's piece frame even when the right hand is elsewhere", ...);  // a hold with a free right hand
it("names and parses work, gpos and position hold rows", ...);   // hornRowSpec(name) !== null for each; a malformed name gives null
it("plays a work row once from the event's start", ...);         // hornPlay: once true, rate 1, phase -from
it("keeps the piece in the hands on a marching clip", ...);
// composeMath with a Feet clip row and a work row before release: at 8 counts sampled every 0.1,
// distance from the right hand's grip point to the prop's grip point < 0.01 m (review focus 1)
```

- [ ] **Step 2: Run** `vitest run src/view3d/render src/view3d/window/performers/marchers` — FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** the same, `vitest run src/view3d`, `tsc --noEmit` — PASS
- [ ] **Step 5: Commit** `feat(3d): bake guard moves and position changes as sampled rows`

---

### Task 6: The scrub page and contact sheets

**Files:**

- Create: `apps/desktop/view3d-web/scrub/index.html`, `scrub/main.tsx`, `scrub/ScrubPage.tsx`, `scrub/sheet.mjs`
- Modify: `apps/desktop/view3d-web/vite.config.mts` (second entry), `view3d-web/README.md`, `apps/desktop/package.json` (`"view3d-scrub:sheet": "node view3d-web/scrub/sheet.mjs"`)

What it does: `/scrub/?piece=rifle&move=rifle.toss1&from=rifle.portArms&length=2&bpm=120&t=0.5&view=front` shows one performer of the average body, drawn with the window's own `MarcherBodies` and bake (not a separate three.js scene), on a plain ground with a 1 ft height ruler behind them. Controls: piece, move or position, the position underneath, length, tempo, a slider over the row in half counts, play/pause, front and side views side by side. The query string holds the whole state. Follow `docs/conventions/ui-styling.md` and use `@openmarch/ui` primitives.

`sheet.mjs` takes `--move`, `--from`, `--length`, `--bpm`, `--out`, opens the built page in Playwright, and writes one PNG: a row of front views and a row of side views, one frame per half count from `-lead` to `length + 1`, each labeled with its count.

- [ ] **Step 1:** Build the page; open it with `pnpm --dir apps/desktop view3d-web:dev` and check the rifle single toss and the flag drop spin scrub cleanly from both views
- [ ] **Step 2:** Run `view3d-scrub:sheet` for `rifle.toss1` (length 2 at 120 bpm, length 3 at 90 bpm), `flag.dropSpin` (length 4), `rifle.present`, and the change port arms → present. Write the sheets to `.scratch/guard-moves/sheets/` (git-ignored) and look at every frame: hands on the piece, nothing through the body, catch level on its count
- [ ] **Step 3:** Fix what the sheets show; rerun Tasks 2 to 5 tests
- [ ] **Step 4:** Open a demo show in the web preview, confirm a performer with no Position cue looks as before, and that the bake log's time is within 20% of `timeline/main`'s for the same demo. Record both numbers
- [ ] **Step 5: Commit** `feat(3d): a scrub page and contact sheets for guard moves`

---

### Task 7: Docs, checks, handoff

**Files:**

- Modify: `docs/3d/technique.md` (rifle present; the toss and spin timing rules; "first take" marks), `docs/3d/performer-behavior.md` (sections 2.2, 4 and 8.3: what animates now), `hornChannel.ts` and `channelBake.ts` header comments
- Create: `docs/3d/guard/README.md`: how to add a move (one entry in the family's file, `checkMove`, a contact sheet), for boxes B, C and D

- [ ] **Step 1:** Write the docs
- [ ] **Step 2:** Run `pnpm --dir apps/desktop exec tsc --noEmit`, `pnpm --dir apps/desktop exec vitest run src/view3d`, `pnpm --filter @openmarch/core exec vitest run`, `pnpm format:check`, `pnpm lint:check`, `pnpm spellcheck`. All pass, or the failure is shown to be on `timeline/main` too
- [ ] **Step 3:** `git log timeline/main..HEAD --format=%B | grep -i co-authored` prints nothing. Push `3d/guard-moves` to `fork`
- [ ] **Step 4:** Report: every command run with its result, the sheet paths, the two bake times, and anything in this plan that turned out wrong
