import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
const dir = new URL("../migrations/", import.meta.url),
  migration = readFileSync(new URL("0022_owner_role.sql", dir), "utf8");
for (const realm of ["real", "demo"])
  test(`populated ${realm} upgrade preserves every row, FK, index, view and legacy bootstrap receipt with foreign keys enabled`, () => {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec("PRAGMA foreign_keys=ON");
      for (const file of readdirSync(dir)
        .filter((f) => f.endsWith(".sql") && f < "0022")
        .toSorted())
        db.exec(readFileSync(new URL(file, dir), "utf8"));
      db.exec(
        readFileSync(
          new URL("../../../apps/api/seeds/demo.sql", import.meta.url),
          "utf8"
        ).replace(/^.*demo-owner-01.*\r?\n/m, "")
      );
      db.prepare("UPDATE database_metadata SET realm=?").run(realm);
      if (realm === "real")
        db.exec(
          `INSERT INTO users(id,status,role) VALUES('original','active','admin');INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES('original','871331604');INSERT INTO first_admin_bootstrap(singleton,user_id,telegram_user_id) VALUES(1,'original','871331604');INSERT INTO access_audit(id,actor_user_id,target_user_id,action,before_state,after_state) VALUES('original-audit','original','original','register','null','{"role":"admin"}');`
        );
      const tables = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
        )
        .all()
        .map((r) => r.name);
      const rows = Object.fromEntries(
        tables.map((n) => [
          n,
          db
            .prepare(`SELECT * FROM "${n}" ORDER BY rowid`)
            .all()
            .map((r) => ({ ...r })),
        ])
      );
      const indexes = db
        .prepare(
          "SELECT name,sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL ORDER BY name"
        )
        .all();
      const views = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='view' ORDER BY name"
        )
        .all();
      db.exec("BEGIN");
      db.exec(migration);
      assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
      db.exec("COMMIT");
      assert.equal(db.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
      for (const n of tables) {
        const after = db
          .prepare(`SELECT * FROM "${n}" ORDER BY rowid`)
          .all()
          .map((r) => {
            if (n === "database_metadata") delete r.maintenance;
            return { ...r };
          });
        assert.deepEqual(after, rows[n], n);
      }
      assert.deepEqual(
        db
          .prepare(
            "SELECT name,sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL ORDER BY name"
          )
          .all(),
        indexes
      );
      assert.deepEqual(
        db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='view' ORDER BY name"
          )
          .all(),
        views
      );
      assert.equal(
        db.prepare("SELECT count(*) AS n FROM first_owner_bootstrap").get().n,
        0,
        "SQL migration never promotes by an unverified ID"
      );
      db.exec(
        "INSERT INTO users(id,display_name,status,role,created_at,updated_at) VALUES('demo-owner-01','Pemilik Demo','active','owner',1793664000000,1793664000000)"
      );
      assert.ok(
        db
          .prepare(
            "SELECT 1 FROM demo_owned_user_ids WHERE user_id='demo-owner-01'"
          )
          .get()
      );
      if (realm === "demo") {
        assert.throws(
          () =>
            db.exec(
              "UPDATE users SET status='disabled' WHERE id='demo-owner-01'"
            ),
          /last_active_owner/
        );
        assert.throws(
          () => db.exec("DELETE FROM users WHERE id='demo-owner-01'"),
          /last_active_owner/
        );
        db.exec(
          "INSERT INTO users(id,display_name,status,role) VALUES('second-owner','Second Owner','active','owner')"
        );
        assert.throws(
          () =>
            db.exec("UPDATE users SET status='disabled' WHERE role='owner'"),
          /last_active_owner/
        );
        assert.throws(
          () => db.exec("DELETE FROM users WHERE role='owner'"),
          /last_active_owner/
        );
        assert.equal(
          db
            .prepare(
              "SELECT count(*) AS n FROM users WHERE role='owner' AND status='active'"
            )
            .get().n,
          2,
          "bulk statements roll back rather than remove all Owners"
        );
      } else {
        assert.throws(
          () => db.exec("UPDATE database_metadata SET maintenance=1"),
          /CHECK/
        );
        db.exec("UPDATE users SET role='owner' WHERE id='original'");
        assert.throws(
          () =>
            db.exec("UPDATE users SET status='disabled' WHERE id='original'"),
          /last_active_owner/,
          "an unlinked legacy demo Owner cannot satisfy real protection"
        );
      }
      assert.throws(
        () =>
          db.exec(
            "INSERT INTO users(id,status,role) VALUES('invalid','active','root')"
          ),
        /CHECK/
      );
    } finally {
      db.close();
    }
  });
test("migration failure rolls back the dependency graph rather than deleting legacy rows", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const file of readdirSync(dir)
      .filter((f) => f.endsWith(".sql") && f < "0022")
      .toSorted())
      db.exec(readFileSync(new URL(file, dir), "utf8"));
    db.exec(
      "INSERT INTO users(id,status,role) VALUES('keep','active','admin');CREATE TABLE _owner_copy_users(collision INTEGER)"
    );
    db.exec("BEGIN");
    assert.throws(() => db.exec(migration), /already exists/);
    db.exec("ROLLBACK");
    assert.equal(
      db.prepare("SELECT role FROM users WHERE id='keep'").get().role,
      "admin"
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.ok(
      db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='view' AND name='management_user_scope'"
        )
        .get()
    );
  } finally {
    db.close();
  }
});
