ALTER TABLE `database_day` ADD `history` text;--> statement-breakpoint
ALTER TABLE `recipe` ADD `history_trimmed_at` integer;--> statement-breakpoint
-- Earlier versions kept for each recipe (U66, owner's choice 2026-12-18): 50 on every plan, as
-- before, now a plan limit the admin console can change for a plan or one account.
INSERT OR IGNORE INTO `plan_limits` (`tier`, `key`, `value`, `updated_at`) VALUES
  ('free', 'history_versions_kept', 50, cast(unixepoch('subsecond') * 1000 as integer)),
  ('individual', 'history_versions_kept', 50, cast(unixepoch('subsecond') * 1000 as integer)),
  ('household', 'history_versions_kept', 50, cast(unixepoch('subsecond') * 1000 as integer));
