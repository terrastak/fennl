-- Deleting an account (H2 part 2, owner's choices 2026-12-09): when it was asked for, and when
-- the hourly job deletes it (7 days on). Signing in before then cancels it. Null: nothing waits.
ALTER TABLE `user` ADD `deletion_requested_at` integer;--> statement-breakpoint
ALTER TABLE `user` ADD `delete_after` integer;
