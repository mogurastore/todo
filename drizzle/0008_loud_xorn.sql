ALTER TABLE `todo` ADD `spawned_from_id` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `todo_spawned_from_id_unique` ON `todo` (`spawned_from_id`);