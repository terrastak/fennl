-- Photo upload limits for a fast import (spec.md U30, owner's choices 2026-12-01), worked out from
-- the owner's Paprika library (about 850 photos, 36 MB, sent within about 15 seconds): each person
-- may upload 3,000 photos a minute (was 120) and at most 250 MB a minute; each household still
-- 6,000 a day. Only a per-minute value still at the old 120 is raised, so one changed from the
-- admin console stays as it was. Like every limit they are changed from the admin console, never
-- here.
UPDATE `plan_limits` SET `value` = 3000, `updated_at` = cast(unixepoch('subsecond') * 1000 as integer)
  WHERE `key` = 'image_uploads_per_minute' AND `tier` IN ('individual', 'household') AND `value` = 120;
--> statement-breakpoint
INSERT OR IGNORE INTO `plan_limits` (`tier`, `key`, `value`, `updated_at`) VALUES
  ('free', 'image_upload_bytes_per_minute', 0, cast(unixepoch('subsecond') * 1000 as integer)),
  ('individual', 'image_upload_bytes_per_minute', 262144000, cast(unixepoch('subsecond') * 1000 as integer)),
  ('household', 'image_upload_bytes_per_minute', 262144000, cast(unixepoch('subsecond') * 1000 as integer));
