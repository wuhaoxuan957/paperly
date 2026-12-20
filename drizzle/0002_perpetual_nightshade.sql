CREATE TABLE `billing_auth_limits` (
	`key` text PRIMARY KEY NOT NULL,
	`window_start` integer NOT NULL,
	`attempts` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `billing_accounts` ADD `username` text;--> statement-breakpoint
ALTER TABLE `billing_accounts` ADD `password_hash` text;--> statement-breakpoint
CREATE UNIQUE INDEX `billing_accounts_username_unique` ON `billing_accounts` (`username`);