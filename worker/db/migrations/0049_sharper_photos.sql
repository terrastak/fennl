CREATE TABLE `sharper_photo` (
	`recipe_id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`image_hash` text NOT NULL,
	`photo_url` text NOT NULL,
	`page_url` text,
	`state` text NOT NULL,
	`detail` text,
	`found_url` text,
	`tries` integer DEFAULT 0 NOT NULL,
	`next_try_at` integer NOT NULL,
	`claimed_until` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sharper_photo_owner_idx` ON `sharper_photo` (`owner_user_id`,`state`,`next_try_at`);--> statement-breakpoint
ALTER TABLE `user` ADD `sharper_photos_off` integer DEFAULT false;