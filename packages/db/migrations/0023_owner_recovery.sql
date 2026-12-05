-- Additive, real-only operator recovery. Historical receipts/audits are untouched.
CREATE TABLE owner_recovery_epoch (
 singleton INTEGER PRIMARY KEY NOT NULL CHECK(singleton=1),
 revision INTEGER NOT NULL DEFAULT 0 CHECK(revision BETWEEN 0 AND 9007199254740991),
 authorization_json TEXT CHECK(authorization_json IS NULL OR json_valid(authorization_json)),
 window_until INTEGER NOT NULL DEFAULT 0 CHECK(window_until>=0)
);
INSERT INTO owner_recovery_epoch(singleton) VALUES(1);
CREATE TABLE owner_recovery_receipt (
 singleton INTEGER PRIMARY KEY NOT NULL CHECK(singleton=1),
 recovery_id TEXT NOT NULL UNIQUE,
 user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
 telegram_user_id TEXT NOT NULL,
 plan_sha256 TEXT NOT NULL CHECK(length(plan_sha256)=64),
 snapshot_sha256 TEXT NOT NULL CHECK(length(snapshot_sha256)=64),
 expected_revision INTEGER NOT NULL,
 authorization_json TEXT NOT NULL CHECK(json_valid(authorization_json)),
 expires_at INTEGER NOT NULL,
 created_at INTEGER NOT NULL DEFAULT(unixepoch('subsec')*1000)
);
CREATE TABLE owner_recovery_audit (
 id TEXT PRIMARY KEY NOT NULL REFERENCES owner_recovery_receipt(recovery_id) ON DELETE RESTRICT,
 target_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 authorization_json TEXT NOT NULL CHECK(json_valid(authorization_json)),
 before_state TEXT NOT NULL CHECK(json_valid(before_state)),
 after_state TEXT NOT NULL CHECK(json_valid(after_state)),
 created_at INTEGER NOT NULL DEFAULT(unixepoch('subsec')*1000)
);
CREATE TRIGGER owner_recovery_eligible BEFORE INSERT ON owner_recovery_receipt
BEGIN
 SELECT CASE WHEN
 NOT EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real' AND maintenance=0)
 OR NOT EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND revision=NEW.expected_revision AND authorization_json=NEW.authorization_json AND window_until=NEW.expires_at AND window_until>unixepoch('subsec')*1000)
 OR EXISTS(SELECT 1 FROM first_admin_bootstrap)
 OR EXISTS(SELECT 1 FROM first_owner_bootstrap)
 OR EXISTS(SELECT 1 FROM users WHERE role='owner')
 OR NEW.expires_at<=unixepoch('subsec')*1000
 OR NOT EXISTS(SELECT 1 FROM users u JOIN telegram_identities t ON t.user_id=u.id
  JOIN management_user_scope s ON s.user_id=u.id AND s.demo_mode=0
  WHERE u.id=NEW.user_id AND u.status='active' AND u.role='admin' AND t.telegram_user_id=NEW.telegram_user_id
  AND NOT EXISTS(SELECT 1 FROM demo_owned_user_ids d WHERE d.user_id=u.id))
 THEN RAISE(ABORT,'owner_recovery_ineligible') END;
END;
-- One INSERT is the transaction: trigger side effects roll back with that statement.
CREATE TRIGGER owner_recovery_apply AFTER INSERT ON owner_recovery_receipt
BEGIN
 INSERT INTO owner_recovery_audit(id,target_user_id,authorization_json,before_state,after_state)
 SELECT NEW.recovery_id,u.id,NEW.authorization_json,
 json_object('id',u.id,'display_name',u.display_name,'status',u.status,'role',u.role,'sales_force_id',u.sales_force_id,'created_at',u.created_at,'updated_at',u.updated_at),
 json_object('id',u.id,'display_name',u.display_name,'status',u.status,'role','owner','sales_force_id',u.sales_force_id,'created_at',u.created_at,'updated_at',NEW.created_at)
 FROM users u WHERE u.id=NEW.user_id;
 UPDATE users SET role='owner',updated_at=NEW.created_at WHERE id=NEW.user_id;
END;
CREATE TRIGGER owner_recovery_receipt_immutable_update BEFORE UPDATE ON owner_recovery_receipt BEGIN SELECT RAISE(ABORT,'immutable_owner_recovery'); END;
CREATE TRIGGER owner_recovery_receipt_immutable_delete BEFORE DELETE ON owner_recovery_receipt BEGIN SELECT RAISE(ABORT,'immutable_owner_recovery'); END;
CREATE TRIGGER owner_recovery_audit_immutable_update BEFORE UPDATE ON owner_recovery_audit BEGIN SELECT RAISE(ABORT,'immutable_owner_recovery'); END;
CREATE TRIGGER owner_recovery_audit_immutable_delete BEFORE DELETE ON owner_recovery_audit BEGIN SELECT RAISE(ABORT,'immutable_owner_recovery'); END;

-- Track application writes ONLY in an explicitly signed, frozen recovery window.
-- Outside that window, do not alter business mutation row-count semantics.
-- Once any durable Owner receipt exists these triggers perform no extra writes.
CREATE TRIGGER recovery_epoch_access_audit_insert AFTER INSERT ON "access_audit"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_access_audit_update AFTER UPDATE ON "access_audit"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_access_audit_delete AFTER DELETE ON "access_audit"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_database_metadata_insert AFTER INSERT ON "database_metadata"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_database_metadata_update AFTER UPDATE ON "database_metadata"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_database_metadata_delete AFTER DELETE ON "database_metadata"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_demo_fixture_state_insert AFTER INSERT ON "demo_fixture_state"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_demo_fixture_state_update AFTER UPDATE ON "demo_fixture_state"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_demo_fixture_state_delete AFTER DELETE ON "demo_fixture_state"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_demo_user_ownership_insert AFTER INSERT ON "demo_user_ownership"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_demo_user_ownership_update AFTER UPDATE ON "demo_user_ownership"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_demo_user_ownership_delete AFTER DELETE ON "demo_user_ownership"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_demo_write_audit_insert AFTER INSERT ON "demo_write_audit"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_demo_write_audit_update AFTER UPDATE ON "demo_write_audit"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_demo_write_audit_delete AFTER DELETE ON "demo_write_audit"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_first_admin_bootstrap_insert AFTER INSERT ON "first_admin_bootstrap"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_first_admin_bootstrap_update AFTER UPDATE ON "first_admin_bootstrap"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_first_admin_bootstrap_delete AFTER DELETE ON "first_admin_bootstrap"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_first_owner_bootstrap_insert AFTER INSERT ON "first_owner_bootstrap"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_first_owner_bootstrap_update AFTER UPDATE ON "first_owner_bootstrap"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_first_owner_bootstrap_delete AFTER DELETE ON "first_owner_bootstrap"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_maintenance_archive_insert AFTER INSERT ON "maintenance_archive"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_maintenance_archive_update AFTER UPDATE ON "maintenance_archive"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_maintenance_archive_delete AFTER DELETE ON "maintenance_archive"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_outlet_master_audit_insert AFTER INSERT ON "outlet_master_audit"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_outlet_master_audit_update AFTER UPDATE ON "outlet_master_audit"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_outlet_master_audit_delete AFTER DELETE ON "outlet_master_audit"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_outlets_insert AFTER INSERT ON "outlets"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_outlets_update AFTER UPDATE ON "outlets"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_outlets_delete AFTER DELETE ON "outlets"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_products_insert AFTER INSERT ON "products"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_products_update AFTER UPDATE ON "products"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_products_delete AFTER DELETE ON "products"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_sales_force_insert AFTER INSERT ON "sales_force"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_sales_force_update AFTER UPDATE ON "sales_force"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_sales_force_delete AFTER DELETE ON "sales_force"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_sales_force_master_audit_insert AFTER INSERT ON "sales_force_master_audit"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_sales_force_master_audit_update AFTER UPDATE ON "sales_force_master_audit"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_sales_force_master_audit_delete AFTER DELETE ON "sales_force_master_audit"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_sales_force_supervisors_insert AFTER INSERT ON "sales_force_supervisors"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_sales_force_supervisors_update AFTER UPDATE ON "sales_force_supervisors"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_sales_force_supervisors_delete AFTER DELETE ON "sales_force_supervisors"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_stock_report_items_insert AFTER INSERT ON "stock_report_items"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_stock_report_items_update AFTER UPDATE ON "stock_report_items"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_stock_report_items_delete AFTER DELETE ON "stock_report_items"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_stock_reports_insert AFTER INSERT ON "stock_reports"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_stock_reports_update AFTER UPDATE ON "stock_reports"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_stock_reports_delete AFTER DELETE ON "stock_reports"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_supervisor_assignment_audit_insert AFTER INSERT ON "supervisor_assignment_audit"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_supervisor_assignment_audit_update AFTER UPDATE ON "supervisor_assignment_audit"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_supervisor_assignment_audit_delete AFTER DELETE ON "supervisor_assignment_audit"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_demo_sessions_insert AFTER INSERT ON "telegram_demo_sessions"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_demo_sessions_update AFTER UPDATE ON "telegram_demo_sessions"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_demo_sessions_delete AFTER DELETE ON "telegram_demo_sessions"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_demo_visit_drafts_insert AFTER INSERT ON "telegram_demo_visit_drafts"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_demo_visit_drafts_update AFTER UPDATE ON "telegram_demo_visit_drafts"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_demo_visit_drafts_delete AFTER DELETE ON "telegram_demo_visit_drafts"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_identities_insert AFTER INSERT ON "telegram_identities"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_identities_update AFTER UPDATE ON "telegram_identities"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_identities_delete AFTER DELETE ON "telegram_identities"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_realm_routes_insert AFTER INSERT ON "telegram_realm_routes"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_realm_routes_update AFTER UPDATE ON "telegram_realm_routes"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_realm_routes_delete AFTER DELETE ON "telegram_realm_routes"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_visit_drafts_insert AFTER INSERT ON "telegram_visit_drafts"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_visit_drafts_update AFTER UPDATE ON "telegram_visit_drafts"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_telegram_visit_drafts_delete AFTER DELETE ON "telegram_visit_drafts"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_users_insert AFTER INSERT ON "users"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_users_update AFTER UPDATE ON "users"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_users_delete AFTER DELETE ON "users"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_visit_schedules_insert AFTER INSERT ON "visit_schedules"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_visit_schedules_update AFTER UPDATE ON "visit_schedules"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_visit_schedules_delete AFTER DELETE ON "visit_schedules"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_visits_insert AFTER INSERT ON "visits"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_visits_update AFTER UPDATE ON "visits"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_visits_delete AFTER DELETE ON "visits"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_web_login_challenges_insert AFTER INSERT ON "web_login_challenges"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_web_login_challenges_update AFTER UPDATE ON "web_login_challenges"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_web_login_challenges_delete AFTER DELETE ON "web_login_challenges"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_web_sessions_insert AFTER INSERT ON "web_sessions"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_web_sessions_update AFTER UPDATE ON "web_sessions"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
CREATE TRIGGER recovery_epoch_web_sessions_delete AFTER DELETE ON "web_sessions"
WHEN EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')
AND EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END;
