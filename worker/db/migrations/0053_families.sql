CREATE TABLE `family` (
	`household_id` text PRIMARY KEY NOT NULL,
	`starter_user_id` text,
	`premium_household_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`household_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`starter_user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`premium_household_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `family_starter_idx` ON `family` (`starter_user_id`);--> statement-breakpoint
CREATE TABLE `family_invite` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`invited_by` text NOT NULL,
	`email` text NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`accepted_at` integer,
	`accepted_by` text,
	`cancelled_at` integer,
	FOREIGN KEY (`household_id`) REFERENCES `organization`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`invited_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`accepted_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `family_invite_token_idx` ON `family_invite` (`token_hash`);--> statement-breakpoint
CREATE INDEX `family_invite_household_idx` ON `family_invite` (`household_id`);--> statement-breakpoint
-- How many people a household may hold (G1, owner's choices 2026-12-02 and 2026-12-09): 4 on the
-- Family plan, 1 otherwise. A limit like any other, changed from the admin console.
INSERT OR IGNORE INTO `plan_limits` (`tier`, `key`, `value`, `updated_at`) VALUES
  ('free', 'max_members', 1, cast(unixepoch('subsecond') * 1000 as integer)),
  ('individual', 'max_members', 1, cast(unixepoch('subsecond') * 1000 as integer)),
  ('household', 'max_members', 4, cast(unixepoch('subsecond') * 1000 as integer));
