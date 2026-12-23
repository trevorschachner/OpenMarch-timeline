-- Per-marcher timing in a move, ADR 0017 §6 (spec R-5′): an assignment may walk its whole path in
-- its own counts, as JSON, which is what a ripple is made of. Hand-written over drizzle-kit's
-- output, which rebuilt the table and copied a column that isn't there yet (`SELECT "path_timing"
-- FROM timeline_assignments`): SQLite adds a nullable column with a CHECK in place, so no row is
-- rewritten and no other table is touched. Every existing row arrives where its move ends (NULL).
-- The change-log and history triggers name their columns and are rebuilt on open from this build's
-- definitions (`createAllTriggers`, `createTriggers`). The app writes file version 27 with a file's
-- first such row (`fileVersion.ts`), so a build without this migration refuses that file; a file
-- without one opens in older builds as before, which never read or write the column.
ALTER TABLE `timeline_assignments` ADD COLUMN `path_timing` text CONSTRAINT "timeline_assignments_path_timing_check" CHECK(path_timing IS NULL OR json_valid(path_timing));
