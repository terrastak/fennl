-- When a suspension was last lifted (owner's choices 2026-12-13): nothing of a suspended account
-- is deleted, and once lifted, Trash, waiting imports and the photo countdown get at least 14 days.
ALTER TABLE `user` ADD `unsuspended_at` integer;