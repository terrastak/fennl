-- Ask for an invite (U57, owner's choice 2026-12-10): the addresses of people who asked for a beta
-- invite on the front page's Join the beta, kept until an admin removes them.
CREATE TABLE `invite_request` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`created_at` integer NOT NULL,
	`invited_at` integer,
	`note` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invite_request_email_unique` ON `invite_request` (`email`);
