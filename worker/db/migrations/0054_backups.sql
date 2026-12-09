CREATE TABLE `account_backup` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`taken_at` integer NOT NULL,
	`r2_key` text NOT NULL,
	`bytes` integer NOT NULL,
	`fingerprint` text NOT NULL,
	`counts` text NOT NULL,
	`verified_at` integer,
	`checked_at` integer
);
--> statement-breakpoint
CREATE INDEX `account_backup_user_idx` ON `account_backup` (`user_id`,`taken_at`);