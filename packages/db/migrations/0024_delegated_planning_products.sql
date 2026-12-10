CREATE TABLE `operational_mutation_receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_user_id` text NOT NULL,
	`actor_role` text NOT NULL,
	`realm` text NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `operational_write_context` (
	`id` integer PRIMARY KEY NOT NULL,
	`actor_user_id` text NOT NULL,
	`actor_role` text NOT NULL,
	`batch_id` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `product_master_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_user_id` text NOT NULL,
	`actor_role` text NOT NULL,
	`product_id` text NOT NULL,
	`action` text NOT NULL,
	`before_state` text,
	`after_state` text,
	`batch_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `product_master_audit_batch_idx` ON `product_master_audit` (`batch_id`);--> statement-breakpoint
CREATE TABLE `visit_schedule_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_user_id` text NOT NULL,
	`actor_role` text NOT NULL,
	`schedule_id` text NOT NULL,
	`sales_force_id` text NOT NULL,
	`outlet_id` text NOT NULL,
	`action` text NOT NULL,
	`before_state` text,
	`after_state` text,
	`batch_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `visit_schedule_audit_batch_idx` ON `visit_schedule_audit` (`batch_id`);--> statement-breakpoint
-- Additive ALTERs preserve product IDs and historical item foreign keys.
ALTER TABLE products ADD COLUMN active integer NOT NULL DEFAULT 1 CONSTRAINT products_active_valid CHECK(active IN (0,1));
ALTER TABLE products ADD COLUMN updated_at integer;
ALTER TABLE products ADD COLUMN revision integer NOT NULL DEFAULT 0 CONSTRAINT products_revision_valid CHECK(revision >= 0);
-- Extend existing fixture evidence with deterministic migration defaults only.
UPDATE demo_fixture_state SET record_json=json_set(record_json,'$.active',1,'$.updated_at',NULL,'$.revision',0)
 WHERE table_name='products' AND json_valid(record_json)
 AND json_type(record_json)='object' AND (SELECT count(*) FROM json_each(record_json))=3
 AND json_type(record_json,'$.id')='text' AND json_type(record_json,'$.name')='text'
 AND json_type(record_json,'$.created_at') IN ('integer','real');
CREATE TRIGGER visit_schedules_audit_insert AFTER INSERT ON visit_schedules
WHEN EXISTS(SELECT 1 FROM operational_write_context WHERE id=1)
BEGIN
 INSERT INTO visit_schedule_audit(id,actor_user_id,actor_role,schedule_id,sales_force_id,outlet_id,action,before_state,after_state,batch_id)
 SELECT lower(hex(randomblob(16))),actor_user_id,actor_role,NEW.id,NEW.sales_force_id,NEW.outlet_id,'create',NULL,json_object('id',NEW.id,'salesForceId',NEW.sales_force_id,'outletId',NEW.outlet_id,'weekday',NEW.weekday,'updatedAt',NEW.updated_at,'createdAt',NEW.created_at,'demoOnly',NEW.demo_only),batch_id FROM operational_write_context WHERE id=1;
END;
CREATE TRIGGER visit_schedules_audit_update AFTER UPDATE ON visit_schedules
WHEN EXISTS(SELECT 1 FROM operational_write_context WHERE id=1)
BEGIN
 INSERT INTO visit_schedule_audit(id,actor_user_id,actor_role,schedule_id,sales_force_id,outlet_id,action,before_state,after_state,batch_id)
 SELECT lower(hex(randomblob(16))),actor_user_id,actor_role,NEW.id,NEW.sales_force_id,NEW.outlet_id,'update',json_object('id',OLD.id,'salesForceId',OLD.sales_force_id,'outletId',OLD.outlet_id,'weekday',OLD.weekday,'updatedAt',OLD.updated_at,'createdAt',OLD.created_at,'demoOnly',OLD.demo_only),json_object('id',NEW.id,'salesForceId',NEW.sales_force_id,'outletId',NEW.outlet_id,'weekday',NEW.weekday,'updatedAt',NEW.updated_at,'createdAt',NEW.created_at,'demoOnly',NEW.demo_only),batch_id FROM operational_write_context WHERE id=1;
END;
CREATE TRIGGER visit_schedules_audit_delete AFTER DELETE ON visit_schedules
WHEN EXISTS(SELECT 1 FROM operational_write_context WHERE id=1)
BEGIN
 INSERT INTO visit_schedule_audit(id,actor_user_id,actor_role,schedule_id,sales_force_id,outlet_id,action,before_state,after_state,batch_id)
 SELECT lower(hex(randomblob(16))),actor_user_id,actor_role,OLD.id,OLD.sales_force_id,OLD.outlet_id,'delete',json_object('id',OLD.id,'salesForceId',OLD.sales_force_id,'outletId',OLD.outlet_id,'weekday',OLD.weekday,'updatedAt',OLD.updated_at,'createdAt',OLD.created_at,'demoOnly',OLD.demo_only),NULL,batch_id FROM operational_write_context WHERE id=1;
END;
CREATE TRIGGER products_audit_insert AFTER INSERT ON products
WHEN EXISTS(SELECT 1 FROM operational_write_context WHERE id=1)
BEGIN
 INSERT INTO product_master_audit(id,actor_user_id,actor_role,product_id,action,before_state,after_state,batch_id)
 SELECT lower(hex(randomblob(16))),actor_user_id,actor_role,NEW.id,'create',NULL,json_object('id',NEW.id,'name',NEW.name,'active',NEW.active,'revision',NEW.revision,'updatedAt',NEW.updated_at,'createdAt',NEW.created_at),batch_id FROM operational_write_context WHERE id=1;
END;
CREATE TRIGGER products_audit_update AFTER UPDATE ON products
WHEN EXISTS(SELECT 1 FROM operational_write_context WHERE id=1)
BEGIN
 INSERT INTO product_master_audit(id,actor_user_id,actor_role,product_id,action,before_state,after_state,batch_id)
 SELECT lower(hex(randomblob(16))),actor_user_id,actor_role,NEW.id,CASE WHEN OLD.active<>NEW.active THEN CASE WHEN NEW.active=0 THEN 'deactivate' ELSE 'reactivate' END ELSE 'update' END,json_object('id',OLD.id,'name',OLD.name,'active',OLD.active,'revision',OLD.revision,'updatedAt',OLD.updated_at,'createdAt',OLD.created_at),json_object('id',NEW.id,'name',NEW.name,'active',NEW.active,'revision',NEW.revision,'updatedAt',NEW.updated_at,'createdAt',NEW.created_at),batch_id FROM operational_write_context WHERE id=1;
END;
CREATE TRIGGER visit_schedule_audit_immutable_update BEFORE UPDATE ON visit_schedule_audit BEGIN SELECT RAISE(ABORT,'Immutable management history'); END;
CREATE TRIGGER visit_schedule_audit_immutable_delete BEFORE DELETE ON visit_schedule_audit
WHEN NOT EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='demo' AND maintenance=1)
BEGIN SELECT RAISE(ABORT,'Immutable management history'); END;
CREATE TRIGGER product_master_audit_immutable_update BEFORE UPDATE ON product_master_audit BEGIN SELECT RAISE(ABORT,'Immutable management history'); END;
CREATE TRIGGER product_master_audit_immutable_delete BEFORE DELETE ON product_master_audit
WHEN NOT EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='demo' AND maintenance=1)
BEGIN SELECT RAISE(ABORT,'Immutable management history'); END;
CREATE TRIGGER operational_mutation_receipts_immutable_update BEFORE UPDATE ON operational_mutation_receipts BEGIN SELECT RAISE(ABORT,'Immutable management history'); END;
CREATE TRIGGER operational_mutation_receipts_immutable_delete BEFORE DELETE ON operational_mutation_receipts
WHEN NOT EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='demo' AND maintenance=1)
BEGIN SELECT RAISE(ABORT,'Immutable management history'); END;
-- The guarded receipt insert is ONE SQLite statement: mutation and audit
-- triggers either commit together or roll back together. No interactive tx.
CREATE TRIGGER operational_mutation_apply AFTER INSERT ON operational_mutation_receipts
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND maintenance=0)
BEGIN
 INSERT INTO operational_write_context(id,actor_user_id,actor_role,batch_id) VALUES (1,NEW.actor_user_id,NEW.actor_role,NEW.id);
 INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday)
 SELECT 'wm:'||NEW.id||':'||o.key||':'||w.value,json_extract(NEW.payload,'$.salesForceId'),o.value,w.value
 FROM json_each(NEW.payload,'$.outletIds') o CROSS JOIN json_each(NEW.payload,'$.weekdays') w
 WHERE NEW.kind='schedule.bulk'
 ON CONFLICT(sales_force_id,outlet_id,weekday) DO NOTHING;
 UPDATE visit_schedules SET sales_force_id=json_extract(NEW.payload,'$.salesForceId'),outlet_id=json_extract(NEW.payload,'$.outletId'),weekday=json_extract(NEW.payload,'$.weekday'),updated_at=max(updated_at+1,CAST(unixepoch('subsec')*1000 AS INTEGER))
 WHERE NEW.kind='schedule.update' AND id=json_extract(NEW.payload,'$.id')
 AND (sales_force_id<>json_extract(NEW.payload,'$.salesForceId') OR outlet_id<>json_extract(NEW.payload,'$.outletId') OR weekday<>json_extract(NEW.payload,'$.weekday'));
 DELETE FROM visit_schedules WHERE NEW.kind='schedule.delete' AND id=json_extract(NEW.payload,'$.id');
 INSERT INTO products(id,name,active,revision,updated_at)
 SELECT 'product:'||NEW.id,json_extract(NEW.payload,'$.name'),1,0,CAST(unixepoch('subsec')*1000 AS INTEGER) WHERE NEW.kind='product.create';
 UPDATE products SET name=json_extract(NEW.payload,'$.name'),revision=revision+1,updated_at=CAST(unixepoch('subsec')*1000 AS INTEGER)
 WHERE NEW.kind='product.update' AND id=json_extract(NEW.payload,'$.id');
 UPDATE products SET active=json_extract(NEW.payload,'$.active'),revision=revision+1,updated_at=CAST(unixepoch('subsec')*1000 AS INTEGER)
 WHERE NEW.kind='product.status' AND id=json_extract(NEW.payload,'$.id');
 DELETE FROM operational_write_context WHERE id=1;
END;
-- Defense in depth, including old-compatible writers during rollout. Existing
-- items remain untouched. Controlled maintenance restores historical rows.
CREATE TRIGGER stock_report_items_active_product BEFORE INSERT ON stock_report_items
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND maintenance=0)
 AND EXISTS(SELECT 1 FROM products WHERE id=NEW.product_id AND active=0)
BEGIN SELECT RAISE(ABORT,'Inactive product cannot be used in a new stock report'); END;

-- Preserve the signed recovery-window epoch fence for EVERY new table/event.
-- As in 0023, there is no counter write outside a live authorized Real window,
-- or after a durable Owner receipt. Recovery policy remains disabled by default.
CREATE TRIGGER recovery_epoch_operational_mutation_receipts_insert AFTER INSERT ON operational_mutation_receipts
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real') AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_operational_mutation_receipts_update AFTER UPDATE ON operational_mutation_receipts
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real') AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_operational_mutation_receipts_delete AFTER DELETE ON operational_mutation_receipts
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real') AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_operational_write_context_insert AFTER INSERT ON operational_write_context
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real') AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_operational_write_context_update AFTER UPDATE ON operational_write_context
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real') AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_operational_write_context_delete AFTER DELETE ON operational_write_context
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real') AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_visit_schedule_audit_insert AFTER INSERT ON visit_schedule_audit
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real') AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_visit_schedule_audit_update AFTER UPDATE ON visit_schedule_audit
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real') AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_visit_schedule_audit_delete AFTER DELETE ON visit_schedule_audit
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real') AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_product_master_audit_insert AFTER INSERT ON product_master_audit
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real') AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_product_master_audit_update AFTER UPDATE ON product_master_audit
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real') AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_product_master_audit_delete AFTER DELETE ON product_master_audit
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real') AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
