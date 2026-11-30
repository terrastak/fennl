CREATE TABLE `reading_gap` (
	`day` text NOT NULL,
	`wording` text NOT NULL,
	`pattern` text NOT NULL,
	`reason` text NOT NULL,
	`list` text NOT NULL,
	`release` text NOT NULL,
	`count` integer DEFAULT 1 NOT NULL,
	PRIMARY KEY(`day`, `wording`, `reason`, `list`, `release`)
);
--> statement-breakpoint
CREATE INDEX `reading_gap_pattern_idx` ON `reading_gap` (`pattern`,`day`);--> statement-breakpoint
CREATE INDEX `reading_gap_day_idx` ON `reading_gap` (`day`);--> statement-breakpoint
CREATE TABLE `reading_gap_fixed` (
	`pattern` text PRIMARY KEY NOT NULL,
	`fixed_at` integer NOT NULL,
	`admin_user_id` text,
	`release` text NOT NULL,
	FOREIGN KEY (`admin_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
