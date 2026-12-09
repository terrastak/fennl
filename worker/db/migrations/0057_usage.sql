CREATE TABLE `usage_day` (
	`day` text PRIMARY KEY NOT NULL,
	`people` integer NOT NULL,
	`week` integer NOT NULL,
	`month` integer NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `usage_feature` (
	`day` text NOT NULL,
	`feature` text NOT NULL,
	`count` integer NOT NULL,
	PRIMARY KEY(`day`, `feature`)
);
