CREATE TABLE `shared_file` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`file_name` text NOT NULL,
	`content_type` text,
	`bytes` integer NOT NULL,
	`reason` text NOT NULL,
	`app_name` text,
	`r2_key` text NOT NULL,
	`created_at` integer NOT NULL,
	`added_at` integer,
	`added_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`added_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `shared_file_created_idx` ON `shared_file` (`created_at`);