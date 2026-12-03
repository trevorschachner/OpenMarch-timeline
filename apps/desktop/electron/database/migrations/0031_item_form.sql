-- A prop's form (docs/3d/starter-props.md; ADR 0010, amendment 2026-11-29): a prop with a
-- rectangle Outline may draw in the 3D View as a ramp or stairs in place of a block. A nullable
-- column added in place: every existing item is a block (NULL). No CHECK on its values, so a
-- build that doesn't know one keeps the row and draws the block, as with `model`. The history
-- triggers name their columns and are rebuilt on open from this build's definitions.
ALTER TABLE `items` ADD `form` text;
