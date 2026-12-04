-- Rebuild the users dependency graph with foreign keys ON throughout.
-- Shadow copies are transaction-local data, never replacement business schemas.
DROP VIEW "demo_owned_user_ids";
DROP VIEW "management_user_scope";
DROP VIEW "management_sales_force_scope";
CREATE TABLE "_owner_copy_users" AS SELECT * FROM "users";
CREATE TABLE "_owner_copy_telegram_identities" AS SELECT * FROM "telegram_identities";
CREATE TABLE "_owner_copy_telegram_visit_drafts" AS SELECT * FROM "telegram_visit_drafts";
CREATE TABLE "_owner_copy_access_audit" AS SELECT * FROM "access_audit";
CREATE TABLE "_owner_copy_web_sessions" AS SELECT * FROM "web_sessions";
CREATE TABLE "_owner_copy_sales_force_supervisors" AS SELECT * FROM "sales_force_supervisors";
CREATE TABLE "_owner_copy_supervisor_assignment_audit" AS SELECT * FROM "supervisor_assignment_audit";
CREATE TABLE "_owner_copy_sales_force_master_audit" AS SELECT * FROM "sales_force_master_audit";
CREATE TABLE "_owner_copy_outlet_master_audit" AS SELECT * FROM "outlet_master_audit";
CREATE TABLE "_owner_copy_telegram_demo_sessions" AS SELECT * FROM "telegram_demo_sessions";
CREATE TABLE "_owner_copy_telegram_demo_visit_drafts" AS SELECT * FROM "telegram_demo_visit_drafts";
CREATE TABLE "_owner_copy_demo_write_audit" AS SELECT * FROM "demo_write_audit";
CREATE TABLE "_owner_copy_demo_user_ownership" AS SELECT * FROM "demo_user_ownership";
CREATE TABLE "_owner_copy_first_admin_bootstrap" AS SELECT * FROM "first_admin_bootstrap";
DROP TABLE "first_admin_bootstrap";
DROP TABLE "demo_user_ownership";
DROP TABLE "demo_write_audit";
DROP TABLE "telegram_demo_visit_drafts";
DROP TABLE "telegram_demo_sessions";
DROP TABLE "outlet_master_audit";
DROP TABLE "sales_force_master_audit";
DROP TABLE "supervisor_assignment_audit";
DROP TABLE "sales_force_supervisors";
DROP TABLE "web_sessions";
DROP TABLE "access_audit";
DROP TABLE "telegram_visit_drafts";
DROP TABLE "telegram_identities";
DROP TABLE "users";
CREATE TABLE `users` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))) NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`role` text,
	`sales_force_id` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL, `display_name` text,
	FOREIGN KEY (`sales_force_id`) REFERENCES `sales_force`(`id`) ON UPDATE restrict ON DELETE restrict,
	CONSTRAINT "users_id_nonblank" CHECK(length(trim("users"."id")) > 0),
	CONSTRAINT "users_status_valid" CHECK("users"."status" in ('pending', 'active', 'rejected', 'disabled')),
	CONSTRAINT "users_role_valid" CHECK("users"."role" is null or "users"."role" in ('owner', 'admin', 'supervisor', 'sales_force')),
	CONSTRAINT "users_approved_role_required" CHECK("users"."status" not in ('active', 'disabled') or "users"."role" is not null),
	CONSTRAINT "users_timestamps_integer" CHECK(typeof("users"."created_at") = 'integer' and typeof("users"."updated_at") = 'integer')
);
INSERT INTO "users" SELECT * FROM "_owner_copy_users";
DROP TABLE "_owner_copy_users";
CREATE TABLE `telegram_identities` (
	`user_id` text PRIMARY KEY NOT NULL,
	`telegram_user_id` text NOT NULL,
	`username` text,
	`first_name` text,
	`last_name` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE restrict ON DELETE restrict,
	CONSTRAINT "telegram_identities_id_canonical" CHECK(typeof("telegram_identities"."telegram_user_id") = 'text' and "telegram_identities"."telegram_user_id" glob '[1-9]*' and "telegram_identities"."telegram_user_id" not glob '*[^0-9]*' and instr("telegram_identities"."telegram_user_id", char(0)) = 0),
	CONSTRAINT "telegram_identities_timestamps_integer" CHECK(typeof("telegram_identities"."created_at") = 'integer' and typeof("telegram_identities"."updated_at") = 'integer')
);
INSERT INTO "telegram_identities" SELECT * FROM "_owner_copy_telegram_identities";
DROP TABLE "_owner_copy_telegram_identities";
CREATE TABLE `telegram_visit_drafts` (
	`user_id` text PRIMARY KEY NOT NULL,
	`submission_key` text NOT NULL,
	`sales_force_id` text NOT NULL,
	`step` text NOT NULL,
	`payload` text DEFAULT '{}' NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`last_message` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`visit_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE restrict ON DELETE restrict,
	FOREIGN KEY (`sales_force_id`) REFERENCES `sales_force`(`id`) ON UPDATE restrict ON DELETE restrict,
	FOREIGN KEY (`visit_id`) REFERENCES `visits`(`id`) ON UPDATE restrict ON DELETE restrict,
	CONSTRAINT "telegram_visit_drafts_step_valid" CHECK("telegram_visit_drafts"."step" in ('outlet','time','notes','followUp','stockChoice','stockItems','review','submitting','submitted','cancelled','expired')),
	CONSTRAINT "telegram_visit_drafts_payload_json" CHECK(json_valid("telegram_visit_drafts"."payload")),
	CONSTRAINT "telegram_visit_drafts_revision_valid" CHECK(typeof("telegram_visit_drafts"."revision") = 'integer' and "telegram_visit_drafts"."revision" >= 0),
	CONSTRAINT "telegram_visit_drafts_message_valid" CHECK(typeof("telegram_visit_drafts"."last_message") = 'integer' and "telegram_visit_drafts"."last_message" > 0),
	CONSTRAINT "telegram_visit_drafts_expiry_valid" CHECK(typeof("telegram_visit_drafts"."expires_at") = 'integer')
);
INSERT INTO "telegram_visit_drafts" SELECT * FROM "_owner_copy_telegram_visit_drafts";
DROP TABLE "_owner_copy_telegram_visit_drafts";
CREATE TABLE "access_audit" (
	`id` text PRIMARY KEY NOT NULL,
	`actor_user_id` text NOT NULL,
	`target_user_id` text NOT NULL,
	`action` text NOT NULL,
	`before_state` text NOT NULL,
	`after_state` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE restrict ON DELETE restrict,
	FOREIGN KEY (`target_user_id`) REFERENCES `users`(`id`) ON UPDATE restrict ON DELETE restrict,
	CONSTRAINT "access_audit_action_valid" CHECK("access_audit"."action" in ('register', 'approve', 'reject', 'setrole', 'disable', 'enable')),
	CONSTRAINT "access_audit_states_json" CHECK(json_valid("access_audit"."before_state") and json_valid("access_audit"."after_state")),
	CONSTRAINT "access_audit_time_integer" CHECK(typeof("access_audit"."created_at") = 'integer')
);
INSERT INTO "access_audit" SELECT * FROM "_owner_copy_access_audit";
DROP TABLE "_owner_copy_access_audit";
CREATE TABLE `web_sessions` (
	`token_hash` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer, demo_mode integer NOT NULL DEFAULT 0 CHECK (demo_mode IN (0,1)), telegram_actor_id TEXT, telegram_session_key TEXT,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE restrict ON DELETE restrict,
	CONSTRAINT "web_session_hash" CHECK(length("web_sessions"."token_hash") = 64 and "web_sessions"."token_hash" not glob '*[^0-9a-f]*'),
	CONSTRAINT "web_session_expiry" CHECK("web_sessions"."expires_at" > "web_sessions"."created_at")
);
INSERT INTO "web_sessions" SELECT * FROM "_owner_copy_web_sessions";
DROP TABLE "_owner_copy_web_sessions";
CREATE TABLE `sales_force_supervisors` (
	`sales_force_id` text PRIMARY KEY NOT NULL,
	`supervisor_user_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`sales_force_id`) REFERENCES `sales_force`(`id`) ON UPDATE restrict ON DELETE restrict,
	FOREIGN KEY (`supervisor_user_id`) REFERENCES `users`(`id`) ON UPDATE restrict ON DELETE restrict
);
INSERT INTO "sales_force_supervisors" SELECT * FROM "_owner_copy_sales_force_supervisors";
DROP TABLE "_owner_copy_sales_force_supervisors";
CREATE TABLE `supervisor_assignment_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_user_id` text NOT NULL,
	`sales_force_id` text NOT NULL,
	`previous_supervisor_user_id` text,
	`new_supervisor_user_id` text,
	`action` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE restrict ON DELETE restrict,
	FOREIGN KEY (`sales_force_id`) REFERENCES `sales_force`(`id`) ON UPDATE restrict ON DELETE restrict,
	FOREIGN KEY (`previous_supervisor_user_id`) REFERENCES `users`(`id`) ON UPDATE restrict ON DELETE restrict,
	FOREIGN KEY (`new_supervisor_user_id`) REFERENCES `users`(`id`) ON UPDATE restrict ON DELETE restrict,
	CONSTRAINT "supervisor_assignment_audit_transition" CHECK(("supervisor_assignment_audit"."action" = 'assign' and "supervisor_assignment_audit"."previous_supervisor_user_id" is null and "supervisor_assignment_audit"."new_supervisor_user_id" is not null) or ("supervisor_assignment_audit"."action" = 'reassign' and "supervisor_assignment_audit"."previous_supervisor_user_id" is not null and "supervisor_assignment_audit"."new_supervisor_user_id" is not null and "supervisor_assignment_audit"."previous_supervisor_user_id" <> "supervisor_assignment_audit"."new_supervisor_user_id") or ("supervisor_assignment_audit"."action" = 'unassign' and "supervisor_assignment_audit"."previous_supervisor_user_id" is not null and "supervisor_assignment_audit"."new_supervisor_user_id" is null))
);
INSERT INTO "supervisor_assignment_audit" SELECT * FROM "_owner_copy_supervisor_assignment_audit";
DROP TABLE "_owner_copy_supervisor_assignment_audit";
CREATE TABLE `sales_force_master_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_user_id` text NOT NULL,
	`sales_force_id` text NOT NULL,
	`action` text NOT NULL,
	`previous_name` text,
	`new_name` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE restrict ON DELETE restrict,
	CONSTRAINT "sales_force_master_audit_transition" CHECK(("sales_force_master_audit"."action" = 'create' and "sales_force_master_audit"."previous_name" is null and "sales_force_master_audit"."new_name" is not null) or ("sales_force_master_audit"."action" = 'rename' and "sales_force_master_audit"."previous_name" is not null and "sales_force_master_audit"."new_name" is not null and "sales_force_master_audit"."previous_name" <> "sales_force_master_audit"."new_name") or ("sales_force_master_audit"."action" = 'delete' and "sales_force_master_audit"."previous_name" is not null and "sales_force_master_audit"."new_name" is null))
);
INSERT INTO "sales_force_master_audit" SELECT * FROM "_owner_copy_sales_force_master_audit";
DROP TABLE "_owner_copy_sales_force_master_audit";
CREATE TABLE `outlet_master_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_user_id` text NOT NULL,
	`outlet_id` text NOT NULL,
	`action` text NOT NULL,
	`before` text,
	`after` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE restrict ON DELETE restrict,
	CONSTRAINT "outlet_master_audit_transition" CHECK(("outlet_master_audit"."action" = 'create' and "outlet_master_audit"."before" is null and "outlet_master_audit"."after" is not null) or ("outlet_master_audit"."action" = 'update' and "outlet_master_audit"."before" is not null and "outlet_master_audit"."after" is not null) or ("outlet_master_audit"."action" = 'delete' and "outlet_master_audit"."before" is not null and "outlet_master_audit"."after" is null)),
	CONSTRAINT "outlet_master_audit_json" CHECK(("outlet_master_audit"."before" is null or json_valid("outlet_master_audit"."before")) and ("outlet_master_audit"."after" is null or json_valid("outlet_master_audit"."after")))
);
INSERT INTO "outlet_master_audit" SELECT * FROM "_owner_copy_outlet_master_audit";
DROP TABLE "_owner_copy_outlet_master_audit";
CREATE TABLE `telegram_demo_sessions` (
  `telegram_user_id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `users`(`id`) ON DELETE cascade,
  `created_at` integer NOT NULL,
  `expires_at` integer NOT NULL, session_key text NOT NULL DEFAULT '',
  CONSTRAINT `telegram_demo_session_duration` CHECK (`expires_at` = `created_at` + 3600000)
);
INSERT INTO "telegram_demo_sessions" SELECT * FROM "_owner_copy_telegram_demo_sessions";
DROP TABLE "_owner_copy_telegram_demo_sessions";
CREATE TABLE telegram_demo_visit_drafts (
  user_id text PRIMARY KEY NOT NULL REFERENCES telegram_demo_sessions(telegram_user_id) ON DELETE CASCADE,
  session_key text NOT NULL,
  submission_key text NOT NULL,
  sales_force_id text NOT NULL,
  step text NOT NULL CHECK (step IN ('outlet','time','notes','followUp','stockChoice','stockItems','review','submitting','submitted','cancelled','expired')),
  payload text NOT NULL DEFAULT '{}' CHECK (json_valid(payload)),
  revision integer NOT NULL DEFAULT 0 CHECK (typeof(revision) = 'integer' AND revision >= 0),
  last_message integer NOT NULL CHECK (typeof(last_message) = 'integer' AND last_message > 0),
  expires_at integer NOT NULL, visit_id text REFERENCES visits(id) ON DELETE RESTRICT,
  CHECK (length(session_key) > 0 AND length(submission_key) > 0)
);
INSERT INTO "telegram_demo_visit_drafts" SELECT * FROM "_owner_copy_telegram_demo_visit_drafts";
DROP TABLE "_owner_copy_telegram_demo_visit_drafts";
CREATE TABLE demo_write_audit (
  id text PRIMARY KEY NOT NULL,
  actor_id text NOT NULL,
  effective_user_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  effective_role text NOT NULL CHECK (effective_role IN ('owner','admin','supervisor','sales_force')),
  operation text NOT NULL,
  target_id text NOT NULL,
  session_id text NOT NULL,
  environment text NOT NULL CHECK (environment IN ('local','staging')),
  created_at integer NOT NULL DEFAULT (unixepoch() * 1000) CHECK (typeof(created_at)='integer')
);
INSERT INTO "demo_write_audit" SELECT * FROM "_owner_copy_demo_write_audit";
DROP TABLE "_owner_copy_demo_write_audit";
CREATE TABLE demo_user_ownership (
  user_id text PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  sandbox_identity text UNIQUE,
  created_at integer NOT NULL DEFAULT (unixepoch() * 1000)
);
INSERT INTO "demo_user_ownership" SELECT * FROM "_owner_copy_demo_user_ownership";
DROP TABLE "_owner_copy_demo_user_ownership";
CREATE TABLE first_admin_bootstrap (
  singleton INTEGER PRIMARY KEY NOT NULL CHECK (singleton = 1),
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  telegram_user_id TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  CHECK (length(telegram_user_id) > 0 AND telegram_user_id NOT GLOB '*[^0-9]*'
    AND substr(telegram_user_id, 1, 1) BETWEEN '1' AND '9')
);
INSERT INTO "first_admin_bootstrap" SELECT * FROM "_owner_copy_first_admin_bootstrap";
DROP TABLE "_owner_copy_first_admin_bootstrap";
CREATE UNIQUE INDEX `telegram_identities_telegram_user_unique` ON `telegram_identities` (`telegram_user_id`);
CREATE INDEX `users_sales_force_idx` ON `users` (`sales_force_id`);
CREATE UNIQUE INDEX `telegram_visit_drafts_key_unique` ON `telegram_visit_drafts` (`submission_key`);
CREATE INDEX `access_audit_target_idx` ON `access_audit` (`target_user_id`);
CREATE INDEX `web_session_user_idx` ON `web_sessions` (`user_id`);
CREATE INDEX `web_session_expiry_idx` ON `web_sessions` (`expires_at`);
CREATE INDEX `sales_force_supervisors_user_idx` ON `sales_force_supervisors` (`supervisor_user_id`);
CREATE INDEX `supervisor_assignment_audit_sf_idx` ON `supervisor_assignment_audit` (`sales_force_id`);
CREATE INDEX `sales_force_master_audit_sf_idx` ON `sales_force_master_audit` (`sales_force_id`);
CREATE INDEX `outlet_master_audit_outlet_idx` ON `outlet_master_audit` (`outlet_id`);
CREATE INDEX demo_write_audit_target ON demo_write_audit(target_id);
CREATE VIEW demo_owned_user_ids AS
SELECT user_id FROM demo_user_ownership
UNION
SELECT u.id FROM users u JOIN sales_force sf ON sf.id=u.sales_force_id WHERE sf.demo_only=1
UNION
SELECT u.id FROM users u WHERE u.sales_force_id IS NULL AND u.status='active'
AND u.created_at=1793664000000 AND u.updated_at=1793664000000 AND EXISTS(
 SELECT 1 FROM json_each('[["demo-owner-01","Pemilik Demo","owner"],["demo-admin-01","Budi Santoso","admin"],["demo-admin-02","Rina Handayani","admin"],["demo-supervisor-01","Agus Setiawan","supervisor"],["demo-supervisor-02","Maya Sari","supervisor"],["demo-supervisor-03","Hendra Wijaya","supervisor"],["demo-supervisor-04","Lina Marlina","supervisor"]]') baseline
 WHERE json_extract(baseline.value,'$[0]')=u.id AND json_extract(baseline.value,'$[1]')=u.display_name AND json_extract(baseline.value,'$[2]')=u.role);
CREATE VIEW management_user_scope AS
SELECT u.id AS user_id,1 AS demo_mode FROM users u
WHERE EXISTS(SELECT 1 FROM demo_owned_user_ids ownership WHERE ownership.user_id=u.id)
AND NOT EXISTS(SELECT 1 FROM telegram_identities identity WHERE identity.user_id=u.id)
AND (u.sales_force_id IS NULL OR EXISTS(SELECT 1 FROM sales_force owner WHERE owner.id=u.sales_force_id AND owner.demo_only=1
 AND NOT EXISTS(SELECT 1 FROM users mixed_user JOIN telegram_identities mixed_identity ON mixed_identity.user_id=mixed_user.id WHERE mixed_user.sales_force_id=owner.id)))
UNION ALL
SELECT u.id,0 FROM users u
WHERE NOT EXISTS(SELECT 1 FROM demo_owned_user_ids ownership WHERE ownership.user_id=u.id)
AND (u.sales_force_id IS NULL OR EXISTS(SELECT 1 FROM sales_force owner WHERE owner.id=u.sales_force_id AND owner.demo_only=0
 AND NOT EXISTS(SELECT 1 FROM users mixed_user WHERE mixed_user.sales_force_id=owner.id
 AND EXISTS(SELECT 1 FROM demo_owned_user_ids ownership WHERE ownership.user_id=mixed_user.id))));
CREATE VIEW management_sales_force_scope AS
SELECT DISTINCT sf.id AS sales_force_id,sf.demo_only AS demo_mode FROM sales_force sf WHERE sf.demo_only IN (0,1)
AND NOT EXISTS(SELECT 1 FROM users claimant WHERE claimant.sales_force_id=sf.id
 AND NOT EXISTS(SELECT 1 FROM management_user_scope scope WHERE scope.user_id=claimant.id AND scope.demo_mode=sf.demo_only))
AND NOT EXISTS(SELECT 1 FROM sales_force_supervisors assignment JOIN users supervisor ON supervisor.id=assignment.supervisor_user_id
 WHERE assignment.sales_force_id=sf.id
 AND NOT EXISTS(SELECT 1 FROM management_user_scope scope WHERE scope.user_id=supervisor.id AND scope.demo_mode=sf.demo_only));
ALTER TABLE database_metadata ADD COLUMN maintenance INTEGER NOT NULL DEFAULT 0 CHECK (maintenance IN (0,1) AND (realm='demo' OR maintenance=0));
CREATE TABLE first_owner_bootstrap(singleton INTEGER PRIMARY KEY NOT NULL CHECK(singleton=1),user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,telegram_user_id TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('fresh','upgrade')),created_at INTEGER NOT NULL DEFAULT(unixepoch()*1000));
CREATE TRIGGER users_last_active_owner_update BEFORE UPDATE OF role,status ON users
WHEN OLD.role='owner' AND OLD.status='active' AND (NEW.role IS NOT 'owner' OR NEW.status<>'active')
AND (SELECT maintenance FROM database_metadata WHERE singleton=1)=0
AND ((SELECT realm FROM database_metadata WHERE singleton=1)='demo' OR EXISTS(SELECT 1 FROM telegram_identities WHERE user_id=OLD.id))
AND (SELECT count(*) FROM users u WHERE role='owner' AND status='active' AND ((SELECT realm FROM database_metadata WHERE singleton=1)='demo' OR EXISTS(SELECT 1 FROM telegram_identities WHERE user_id=u.id)))<=1
BEGIN SELECT RAISE(ABORT,'last_active_owner'); END;
CREATE TRIGGER users_last_active_owner_delete BEFORE DELETE ON users
WHEN OLD.role='owner' AND OLD.status='active' AND (SELECT maintenance FROM database_metadata WHERE singleton=1)=0
AND ((SELECT realm FROM database_metadata WHERE singleton=1)='demo' OR EXISTS(SELECT 1 FROM telegram_identities WHERE user_id=OLD.id))
AND (SELECT count(*) FROM users u WHERE role='owner' AND status='active' AND ((SELECT realm FROM database_metadata WHERE singleton=1)='demo' OR EXISTS(SELECT 1 FROM telegram_identities WHERE user_id=u.id)))<=1
BEGIN SELECT RAISE(ABORT,'last_active_owner'); END;
