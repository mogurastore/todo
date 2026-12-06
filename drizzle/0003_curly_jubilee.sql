DROP INDEX `list_userId_idx`;--> statement-breakpoint
ALTER TABLE `list` ADD `position` text;--> statement-breakpoint
CREATE INDEX `list_userId_position_idx` ON `list` (`user_id`,`position`);--> statement-breakpoint
DROP INDEX `todo_listId_idx`;--> statement-breakpoint
ALTER TABLE `todo` ADD `position` text;--> statement-breakpoint
CREATE INDEX `todo_listId_position_idx` ON `todo` (`list_id`,`position`);