-- A picture on a prop's faces (docs/3d/starter-props.md; ADR 0010, amendment 2026-12-03): the
-- `picture` asset the prop shows in the 3D View, as `library:<id>@<version hash>`, and the faces
-- it is on (`front`, `front,back` or `top`). Nullable columns added in place: every existing prop
-- has no picture. No CHECK on the faces, so a build that doesn't know a value keeps the row. The
-- history triggers name their columns and are rebuilt on open from this build's definitions.
ALTER TABLE `items` ADD `picture` text;--> statement-breakpoint
ALTER TABLE `items` ADD `picture_faces` text;