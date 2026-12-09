PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_list` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`position` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_list`("id", "user_id", "name", "position", "is_default", "created_at", "updated_at") SELECT "id", "user_id", "name", "position", "is_default", "created_at", "updated_at" FROM `list`;--> statement-breakpoint
DROP TABLE `list`;--> statement-breakpoint
ALTER TABLE `__new_list` RENAME TO `list`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `list_userId_position_idx` ON `list` (`user_id`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `list_user_default_unique` ON `list` (`user_id`) WHERE "list"."is_default" = 1;--> statement-breakpoint
CREATE TABLE `__new_todo` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`list_id` integer NOT NULL,
	`title` text NOT NULL,
	`due_date` text,
	`focus_date` text,
	`position` text NOT NULL,
	`is_done` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`list_id`) REFERENCES `list`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_todo`("id", "list_id", "title", "due_date", "focus_date", "position", "is_done", "created_at", "updated_at") SELECT "id", "list_id", "title", "due_date", "focus_date", "position", "is_done", "created_at", "updated_at" FROM `todo`;--> statement-breakpoint
DROP TABLE `todo`;--> statement-breakpoint
ALTER TABLE `__new_todo` RENAME TO `todo`;--> statement-breakpoint
CREATE INDEX `todo_listId_position_idx` ON `todo` (`list_id`,`position`);