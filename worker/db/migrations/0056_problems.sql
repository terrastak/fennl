CREATE TABLE `problem` (
	`fingerprint` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`title` text NOT NULL,
	`place` text,
	`release` text,
	`detail` text,
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`count` integer NOT NULL,
	`hour_start` integer NOT NULL,
	`hour_count` integer NOT NULL,
	`opened_at` integer NOT NULL,
	`seen_at` integer,
	`fixed_at` integer,
	`fixed_by` text,
	`emailed_at` integer,
	`email_due` text
);
--> statement-breakpoint
CREATE INDEX `problem_last_seen_idx` ON `problem` (`last_seen_at`);--> statement-breakpoint
CREATE TABLE `problem_day` (
	`fingerprint` text NOT NULL,
	`day` text NOT NULL,
	`count` integer NOT NULL,
	PRIMARY KEY(`fingerprint`, `day`)
);
--> statement-breakpoint
CREATE INDEX `problem_day_day_idx` ON `problem_day` (`day`);--> statement-breakpoint
CREATE TABLE `problem_person` (
	`fingerprint` text NOT NULL,
	`user_id` text NOT NULL,
	`last_seen_at` integer NOT NULL,
	PRIMARY KEY(`fingerprint`, `user_id`)
);
--> statement-breakpoint
CREATE INDEX `problem_person_seen_idx` ON `problem_person` (`last_seen_at`);