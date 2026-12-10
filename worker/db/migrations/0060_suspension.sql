-- Suspending accounts and removing photos (H2 part 3, owner's choices 2026-12-10): photos an admin
-- removed can't be uploaded again, and a suspended account's state (when, what the person is
-- told, and whether they may still download their recipes).
CREATE TABLE `blocked_image` (
	`hash` text PRIMARY KEY NOT NULL,
	`admin_user_id` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `user` ADD `suspended_at` integer;--> statement-breakpoint
ALTER TABLE `user` ADD `suspension_message` text;--> statement-breakpoint
ALTER TABLE `user` ADD `suspension_blocks_export` integer DEFAULT false NOT NULL;