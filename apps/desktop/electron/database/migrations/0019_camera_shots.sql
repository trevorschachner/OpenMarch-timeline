CREATE TABLE `camera_presets` (
	`id` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`json` text NOT NULL,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	CONSTRAINT "camera_presets_json_check" CHECK(json_valid(json))
);
--> statement-breakpoint
CREATE TABLE `camera_shot_marchers` (
	`id` integer PRIMARY KEY NOT NULL,
	`shot_id` integer NOT NULL,
	`marcher_id` integer NOT NULL,
	FOREIGN KEY (`shot_id`) REFERENCES `camera_shots`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`marcher_id`) REFERENCES `marchers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `camera_shot_marchers_marcher` ON `camera_shot_marchers` (`marcher_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `camera_shot_marchers_shot_id_marcher_id_unique` ON `camera_shot_marchers` (`shot_id`,`marcher_id`);--> statement-breakpoint
CREATE TABLE `camera_shots` (
	`id` integer PRIMARY KEY NOT NULL,
	`beat_id` integer NOT NULL,
	`rig` text NOT NULL,
	`rig_settings_json` text DEFAULT '{}' NOT NULL,
	`subject_json` text NOT NULL,
	`tightness` text NOT NULL,
	`move` text NOT NULL,
	`move_settings_json` text DEFAULT '{}' NOT NULL,
	`transition` text NOT NULL,
	`transition_length` integer,
	`notes` text,
	`created_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	`updated_at` text DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
	FOREIGN KEY (`beat_id`) REFERENCES `beats`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "camera_shots_rig_settings_check" CHECK(json_valid(rig_settings_json)),
	CONSTRAINT "camera_shots_subject_check" CHECK(json_valid(subject_json)),
	CONSTRAINT "camera_shots_move_settings_check" CHECK(json_valid(move_settings_json)),
	CONSTRAINT "camera_shots_transition_length_check" CHECK(transition_length IS NULL OR (typeof(transition_length) = 'integer' AND transition_length >= 1))
);
--> statement-breakpoint
CREATE INDEX `camera_shots_beat_id_idx` ON `camera_shots` (`beat_id`);