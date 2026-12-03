# Starter props: design

Status: approved by the owner on 2026-11-29. Slices 1 and 2 are built (branch
`props/starters`), and slice 3, pictures, on `props/pictures`, simpler than
first drawn up (see "Pictures as built"). Builds on
[props-spec.md](props-spec.md) and ADR 0010.

## Intent

A director adding a prop today starts from nothing: draw an outline, then set
a height, or go find a 3D model. Most school shows use the same handful of
pieces. Starter props put those pieces one click away, at a sensible real
size, so the director has a starting point and adjusts from there.

The owner's words: simple shapes the app builds, common to most schools, each
one size-customizable on the field or in the prop's settings. "We are only
doing this so that we make it easier for the user to have a starting point."

## Goals

- A **Starters** section in the Props panel with a tile per starter.
- Pick a tile, click the field, and the prop is there at its default size.
- Every starter resizes freely (width, depth and height on their own) with
  the field handles and in the Edit Prop panel, exactly as a drawn prop does.
- Every starter takes a color. Panels, screens and tarps take a picture.
- A ramp and stairs, which a drawn outline can't make today.

## Non-goals

- A built look: frames, legs, casters, back bracing. Clean solids only.
- Doorways, arches, towers, scaffolds and other compound pieces.
- User-saved starters ("save this prop as a starter").
- A picture that changes during the show. One picture per face for the whole
  show; the beat-keyed slot table in props-spec section 4 stays for later.
- Print-ready artwork templates for prop faces (the flag flow has them;
  props get them later).
- Exact foot placement on stair treads.

## Anti-goals

- A starter that is a different kind of thing from a drawn prop. After it's
  placed, a starter is an ordinary prop: same row, same tools, same settings,
  same undo. Nothing in the show records "this came from a starter" beyond
  its name.
- Bundled model files for the basics. An imported model only scales evenly
  and takes neither a color nor a picture.

## Constraints

- Props live on the timeline fork (`AlexDumo/OpenMarch-timeline`, base
  `main`). Each slice is its own PR with a GIF demo.
- Sizes are stored in meters (`item_geometry`); defaults are authored in feet
  and shown in the show's units.
- Persistent data changes (slices 2 and 3) need an ADR 0010 amendment and a
  migration, numbered after whatever is latest on `main` when the slice lands.
- A build that doesn't know a new value must still open the show and draw the
  prop as a plain block, as `items.model` already promises.

## Approaches

1. **Presets over drawn props, plus new solid forms (chosen).** A starter is a
   recipe: outline type, default size, surface type, form, and which face
   takes a picture. Placing one writes the same rows drawing does. Resizing,
   color, moves, standing on it and undo come for free. Ramp and stairs need
   a new "form"; pictures need a new reference on the item.
2. **Bundled model files**, as the pit instruments and podiums are. More
   detail is possible, but they scale evenly only, and color or pictures
   would need new work per model. Fails the size requirement.
3. **Generated built models** (a framed panel on casters, a deck on legs,
   sized by parameters). The best look, and the most work. It can be layered
   on approach 1 later as a "look" option without changing what is stored.

The owner picked approach 1 on 2026-11-29: "instead of a model, starter
shapes the app builds that are simple."

## The starter set

Default sizes are my call, from common school builds (4 × 8 ft sheet goods);
the owner should correct any that are off.

| Starter        | Outline   | Width × depth | Height | Surface  | Form   | Picture face |
| -------------- | --------- | ------------- | ------ | -------- | ------ | ------------ |
| Box            | rectangle | 4 × 4 ft      | 4 ft   | obstacle | block  | none         |
| Platform       | rectangle | 8 × 4 ft      | 2 ft   | platform | block  | none         |
| Ramp           | rectangle | 4 × 8 ft      | 2 ft   | platform | ramp   | none         |
| Stairs         | rectangle | 4 × 3 ft      | 2 ft   | platform | stairs | none         |
| Front screen   | rectangle | 8 × 1 ft      | 4 ft   | obstacle | ramp   | front        |
| Back panel     | rectangle | 8 ft × 4 in   | 10 ft  | obstacle | block  | front        |
| Floor tarp     | rectangle | 40 × 30 ft    | 0      | floor    | block  | top          |
| Round platform | circle    | 6 ft across   | 2 ft   | platform | block  | none         |
| Column         | circle    | 2 ft across   | 8 ft   | obstacle | block  | none         |

The column was added on 2026-11-29 at the owner's word: across 88 sample
drill files, columns were the second most used prop shape after standing
panels.

"Picture face" is only the face the Edit Prop panel offers first. Any block
prop, starter or drawn, can take a picture (slice 3).

## How it behaves

### Placing

- The Props panel gains **Starters** above the drawing outlines: a grid of
  tiles, each a small drawing of the shape with its name.
- Selecting a tile closes the panel and shows the placing note the imported
  models use; a click (or tap) on the field places the prop centered there,
  from the playhead's count on, snapped like a drawn corner.
- The prop is named after the starter and numbered: Platform 1, Platform 2.
- It lands with no color (the neutral look), unlocked, facing the audience.
- Placing opens the Edit Prop panel, so size, color and picture are the next
  thing the director sees. My call; drop it if it gets in the way of placing
  several in a row.
- Each starter is also a command palette entry ("Add a platform").

### Sizing

Nothing new for blocks: handles and the Width, Depth, Height boxes already
work per count, with transitions.

- **Ramp:** width is across the slope, depth is the run, height is the high
  edge. The high edge is the back (away from the audience) at rotation 0;
  turning the prop turns the slope.
- **Front screen:** a front screen leans back a little, its face tilted up
  toward the stands (owner, 2026-11-29). It is the ramp solid stood steep:
  the sloped face is the screen's front, the back is vertical, and the lean
  follows from depth and height (1 ft deep and 4 ft tall leans back 14°).
  The Edit Prop panel shows **Leans back** in degrees for a ramp that isn't
  stood on; typing an angle changes the depth to match. Resizing on the
  field changes the lean the same way. No lean is stored.
- **Stairs:** same axes as the ramp. The step count follows from the height:
  the fewest steps whose rise is 8 in or less, each tread an equal share of
  the depth. The top tread is at the full height, so default stairs (three
  steps to 2 ft) meet a default platform flush. Resizing re-divides the
  steps; the count isn't stored.

### Standing on them

- Block platforms lift performers as today (`platformLift.ts`).
- On a ramp a performer's height is the slope's height under their dot. On
  stairs it is the tread under the dot over the tread's front half, then a
  rise to the next tread over its back half, so nobody stands below the
  tread they are on (as built; the first draft used the ramp's slope).
- Edges ease as a platform's do, over half a count's travel, with the same
  blend as before, so existing shows look as they did.
- Where a ramp's or the stairs' high edge meets a platform at least as high,
  the slope's footprint reaches half a step under that platform. A
  performer walking off the top stays within a sixteenth of the height of
  the platform, where two platforms side by side dip a quarter of the way
  down at their seam. A ramp with nothing behind its high edge keeps its
  own edge and eases down like any platform edge.
- Not done: removing the dip at the seam of two touching platforms. A first
  attempt (sharing the step between platforms by the side their inside is
  on) made performers pop where a seam meets an outer edge, and was backed
  out. It needs the distance to the outline of the platforms taken
  together, which is a change of its own.
- A prop standing on a ramp or stairs stands at its full height, as on a
  block.
- An older build draws a ramp or stairs as a block and lifts performers to
  its full height. Accepted, as with an unknown `items.model`.

### Color and pictures

- Color is the existing prop color. With a picture, the color fills the
  faces the picture isn't on, and shows through a picture's transparent
  parts.
- The Edit Prop panel gains **Picture**: Choose image… (PNG or JPEG), a
  thumbnail, Remove, and **Show on**: Front, Front and back, or Top. A prop
  with no height offers Top only.
- The picture fills the face: scaled to cover, cropped at the center, never
  stretched (props-spec "Fit", fill mode). The panel states the face's size
  and proportions, such as "8 × 10 ft", so the director knows what to make.
  Resizing the prop re-crops; it never distorts. A floor prop's roll-out
  (`rolls_out`, stored but not drawn today) doesn't reveal the picture in
  this version: the picture always covers the prop's current size.
- A back face shows the picture mirrored, as a one-sided print would, the
  same rule flags use.
- The picture is stored in the show file as a show asset, listed in the
  Assets view with models and flags, and removable there when unused.
- The 2D field draws a Top picture inside the prop's outline. Front pictures
  don't show in 2D.
- Pictures apply to props with a rectangle outline that are a block or a
  ramp. On a ramp, Front is the sloped face, which is how a front screen
  carries its picture, and there is no Front and back. Stairs, circles and
  custom outlines take color only.

### Pictures as built

The owner asked on 2026-12-03 for the simplest version: "clear UX, nothing
fancy." What was built, where it differs from the section above:

- **Picture** sits under Color in the Edit Prop panel: a small picture, the
  file's name, Choose image… (Replace… once there is one) and Remove. No
  separate dialog, and no name to type: the picture is named after its file.
- **Show on** appears only when the prop has a choice: a block with height.
  A flat prop always shows the picture on top and a ramp on its slope.
- The note under the buttons gives the face's size in the show's units.
- Not built: the picture on the 2D field. The field keeps the prop's outline
  and color, so dots stay readable over a tarp.
- An image is stored at up to 2,048 px on its longest edge, half the flag
  artwork's limit, since a show may have many pictured props. A larger one
  is scaled down in its own format; a smaller one is stored byte for byte.
- The Assets view lists pictures with a kind of their own and needed nothing
  else: Remove unused… already works per kind.
- In the 3D View each face is a flat rectangle laid on the block's face
  (`propPictureMeshes.ts`), moved by the block's own matrix. No far-away
  look and no per-tier texture sizes yet.

## Storage

My calls, for the builder to confirm against ADR 0010 before migrating.

- **Starters are not stored.** The catalog is a constant in
  `apps/desktop/src/items/` (id, name key, outline type, default size in
  meters, surface type, form, picture face). Placing writes an `items` row
  and its first `item_geometry` row through the same path as
  `newPropFromDrawing`.
- **Form:** a new nullable `items.form` text column, with `ramp` and
  `stairs`; null is a block. No CHECK on the values, so an older build keeps
  the row and draws a block. Form is on the item, not on `item_geometry`: a
  prop doesn't change form during the show.
- **Picture:** a show asset of a new kind `picture` (part `artwork`, the
  image as imported, capped at the flag artwork's pixel limit; sidecar with
  its pixel size). The item names it in a new nullable `items.picture`
  column as `library:<id>@<version hash>`, with `items.picture_faces`, a
  comma list of ADR 0010 D-10's slot names (`front`, `front,back` or `top`).
  Asset use counting (`assetUse.ts`) must count these references.
- These two columns are the first, whole-show version of D-10's
  `item_artwork_slots`, which isn't built. The ADR amendment says so: when
  the beat-keyed table arrives, each listed face becomes one slot row in
  fill mode from the prop's first count, and the columns go.
- JPEG needs its own read path (the flag import is PNG only) and is stored
  as JPEG.
- A picture that an undo step still names is kept from "Remove unused…", as
  flags are.
- Both columns join the undo history as `items.color` does.

## Slices

1. **Starters that need nothing new.** The Starters section, the catalog,
   click-to-place, naming, the palette entries, and the five block starters
   (box, platform, back panel, floor tarp, round platform).
   No migration. User guide section. Built, with the column.
2. **Ramp, stairs and front screen.** `items.form`, the two solids in the
   3D View, their 2D look (the outline plus a slope arrow or tread lines),
   the lift, the Leans back box, the three starter tiles, hit testing on the
   solid's silhouette. The front screen waits for this slice so it never
   ships standing upright. Built, as migration 0031 and an ADR 0010
   amendment. A ramp or stairs is hit on its Outline, which is its
   silhouette from above, so hit testing needed nothing.
3. **Pictures.** The `picture` asset kind, the two columns, the Edit Prop
   controls, face rendering in the 3D View, the Assets view. Built, as
   migration 0032 and an ADR 0010 amendment, without Top pictures in 2D.

Slices 2 and 3 don't depend on each other.

## Related work

The drill import branches (`drill-interop/3dz-shapes`, local at the time of
writing) generate fixed-size models for ramps, stairs, columns and picture
boxes and store them as imported models. Starters keep a form on the prop
instead, so they stay resizable on every side after placing. That branch
bakes each picture into a model file's texture, which fixes the picture to
the model's size; slice 3 keeps the picture as its own asset and crops it to
the face as the prop is resized, so the two share no code.

## Left to the builder

- The tile drawings, and the section's layout in the panel.
- How the ramp and stairs solids are built and instanced in `PropBlocks`.
- The far-away look of pictured props, and texture size limits per tier.
- Test layout, following `docs/conventions/testing.md`.
- Whether placing reuses the imported-model placing tool or a sibling of it.
