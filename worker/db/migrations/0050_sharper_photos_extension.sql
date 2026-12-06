ALTER TABLE `sharper_photo` ADD `held_at` integer;--> statement-breakpoint
ALTER TABLE `sharper_photo` ADD `browser_tries` integer DEFAULT 0 NOT NULL;