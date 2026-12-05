import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
const folder = new URL("../migrations/", import.meta.url),
  migration = readFileSync(new URL("0023_owner_recovery.sql", folder), "utf8");
for (const realm of ["real", "demo"])
  test(`0023 additive populated ${realm} migration preserves all prior rows/schema and bootstrap semantics`, () => {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec("PRAGMA foreign_keys=ON");
      for (const f of readdirSync(folder)
        .filter((name) => name.endsWith(".sql") && name < "0023")
        .toSorted())
        db.exec(readFileSync(new URL(f, folder), "utf8"));
      db.exec(
        readFileSync(
          new URL("../../../apps/api/seeds/demo.sql", import.meta.url),
          "utf8"
        )
      );
      db.prepare("UPDATE database_metadata SET realm=?").run(realm);
      db.exec(
        "INSERT INTO users(id,status,role) VALUES('real-admin','active','admin');INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES('real-admin','871331604');INSERT INTO first_admin_bootstrap(singleton,user_id,telegram_user_id) VALUES(1,'real-admin','871331604');INSERT INTO first_owner_bootstrap(singleton,user_id,telegram_user_id,kind) VALUES(1,'real-admin','871331604','upgrade');"
      );
      const oldSchema = db
        .prepare(
          "SELECT type,name,sql FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' ORDER BY name"
        )
        .all();
      const tables = db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*'"
          )
          .all()
          .map((r) => r.name),
        before = Object.fromEntries(
          tables.map((t) => [
            t,
            db.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all(),
          ])
        );
      db.exec("BEGIN");
      db.exec(migration);
      assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
      db.exec("COMMIT");
      for (const table of tables)
        assert.deepEqual(
          db.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all(),
          before[table],
          table
        );
      for (const object of oldSchema)
        assert.deepEqual(
          db
            .prepare("SELECT type,name,sql FROM sqlite_master WHERE name=?")
            .get(object.name),
          object,
          object.name
        );
      assert.equal(
        db.prepare("SELECT count(*) n FROM owner_recovery_receipt").get().n,
        0
      );
      assert.equal(
        db.prepare("SELECT count(*) n FROM owner_recovery_audit").get().n,
        0
      );
      assert.equal(
        db
          .prepare(
            "SELECT count(*) n FROM sqlite_master WHERE type='trigger' AND name GLOB 'recovery_epoch_*'"
          )
          .get().n,
        tables.length * 3
      );
      assert.throws(
        () => db.exec(migration),
        /already exists/,
        "Wrangler migration ledger, not destructive repeat SQL, controls non-replay"
      );
    } finally {
      db.close();
    }
  });
test("0023 with no previous data creates valid recovery schema without implicit promotion", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const f of readdirSync(folder)
      .filter((name) => name.endsWith(".sql"))
      .toSorted())
      db.exec(readFileSync(new URL(f, folder), "utf8"));
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(
      db.prepare("SELECT revision FROM owner_recovery_epoch").get().revision,
      0
    );
  } finally {
    db.close();
  }
});
