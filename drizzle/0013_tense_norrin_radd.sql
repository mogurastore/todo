PRAGMA defer_foreign_keys=ON;--> statement-breakpoint
CREATE TABLE `__bak_list` AS SELECT * FROM `list`;--> statement-breakpoint
CREATE TABLE `__bak_todo` AS SELECT * FROM `todo`;--> statement-breakpoint
CREATE TABLE `__bak_subtask` AS SELECT * FROM `subtask`;--> statement-breakpoint
CREATE TABLE `__new_list` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`position` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`is_archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_list`("id", "user_id", "name", "position", "is_default", "is_archived", "created_at", "updated_at") SELECT "id", "user_id", "name", "position", "is_default", "is_archived", "created_at", "updated_at" FROM `__bak_list`;--> statement-breakpoint
DROP TABLE `list`;--> statement-breakpoint
ALTER TABLE `__new_list` RENAME TO `list`;--> statement-breakpoint
CREATE INDEX `list_userId_position_idx` ON `list` (`user_id`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `list_user_default_unique` ON `list` (`user_id`) WHERE "list"."is_default" = 1;--> statement-breakpoint
CREATE TABLE `__new_todo` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`list_id` integer NOT NULL,
	`title` text NOT NULL,
	`memo` text,
	`due_date` text,
	`focus_date` text,
	`recurrence_interval` integer,
	`recurrence_unit` text,
	`recurrence_weekdays` integer,
	`spawned_from_id` integer,
	`position` text NOT NULL,
	`is_done` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`list_id`) REFERENCES `list`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_todo`("id", "list_id", "title", "memo", "due_date", "focus_date", "recurrence_interval", "recurrence_unit", "recurrence_weekdays", "spawned_from_id", "position", "is_done", "created_at", "updated_at") SELECT "id", "list_id", "title", "memo", "due_date", "focus_date", "recurrence_interval", "recurrence_unit", "recurrence_weekdays", "spawned_from_id", "position", "is_done", "created_at", "updated_at" FROM `__bak_todo`;--> statement-breakpoint
DROP TABLE `todo`;--> statement-breakpoint
ALTER TABLE `__new_todo` RENAME TO `todo`;--> statement-breakpoint
CREATE INDEX `todo_listId_position_idx` ON `todo` (`list_id`,`position`);--> statement-breakpoint
CREATE UNIQUE INDEX `todo_spawned_from_id_unique` ON `todo` (`spawned_from_id`);--> statement-breakpoint
DELETE FROM `subtask`;--> statement-breakpoint
INSERT INTO `subtask`("id", "todo_id", "title", "position", "is_done", "created_at", "updated_at") SELECT "id", "todo_id", "title", "position", "is_done", "created_at", "updated_at" FROM `__bak_subtask`;--> statement-breakpoint
DROP TABLE `__bak_list`;--> statement-breakpoint
DROP TABLE `__bak_todo`;--> statement-breakpoint
DROP TABLE `__bak_subtask`;
