-- Confirm your address (U57, owner's choice 2026-12-10): Join the beta emails a link, and only
-- addresses whose link was used are offered invites. Addresses kept before this were never asked,
-- so they count as confirmed.
ALTER TABLE `invite_request` ADD `confirmed_at` integer;--> statement-breakpoint
ALTER TABLE `invite_request` ADD `confirm_token_hash` text;--> statement-breakpoint
ALTER TABLE `invite_request` ADD `confirm_sent_at` integer;--> statement-breakpoint
ALTER TABLE `invite_request` ADD `invite_code_id` text;--> statement-breakpoint
CREATE INDEX `invite_request_confirm_token` ON `invite_request` (`confirm_token_hash`);--> statement-breakpoint
UPDATE `invite_request` SET `confirmed_at` = `created_at` WHERE `confirmed_at` IS NULL;
