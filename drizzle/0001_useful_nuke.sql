CREATE TABLE `billing_purchases` (
	`account_id` text NOT NULL,
	`request_id` text NOT NULL,
	`plan_id` text NOT NULL,
	`fen` integer NOT NULL,
	`credits` integer NOT NULL,
	`completed` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`account_id`, `request_id`),
	FOREIGN KEY (`account_id`) REFERENCES `billing_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `billing_accounts` ADD `wallet_fen` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `billing_orders` ADD `kind` text DEFAULT 'package' NOT NULL;