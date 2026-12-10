import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
const folder = new URL("../migrations/", import.meta.url),
  migration = "0024_delegated_planning_products.sql";
test("0023→0024 is forward-only/additive: preserves primary keys, quantities, historical joins and fixture evidence without inventing audit history", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const f of readdirSync(folder)
      .filter((name) => name.endsWith(".sql") && name < migration)
      .toSorted())
      db.exec(readFileSync(new URL(f, folder), "utf8"));
    db.exec(
      `INSERT INTO sales_force(id,name) VALUES('SF','Sales Force');INSERT INTO outlets(id,name) VALUES('OUT','Outlet');INSERT INTO products VALUES('P0001','Produk historis',123);INSERT INTO visits(id,sales_force_id,outlet_id,visited_at,submission_channel) VALUES('VISIT','SF','OUT',1,'web');INSERT INTO stock_reports(id,outlet_id,reporter_sales_force_id,visit_id,reported_at,submission_channel) VALUES('REPORT','OUT','SF','VISIT',1,'web');INSERT INTO stock_report_items VALUES('REPORT','P0001',42);INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday) VALUES('SCHEDULE','SF','OUT',7);INSERT INTO demo_fixture_state(table_name,record_key,record_json) VALUES('products','["P0001"]','{"id":"P0001","name":"Produk historis","created_at":123}');`
    );
    const unreviewed = JSON.stringify({
      id: "unknown",
      name: "Do not bless",
      created_at: 1,
      revision: 99,
    });
    db.prepare(
      "INSERT INTO demo_fixture_state(table_name,record_key,record_json) VALUES('products','unreviewed',?)"
    ).run(unreviewed);
    const before = db.prepare("SELECT * FROM stock_report_items").all(),
      schedule = db.prepare("SELECT * FROM visit_schedules").all();
    db.exec(readFileSync(new URL(migration, folder), "utf8"));
    const p = db.prepare("SELECT * FROM products").get();
    assert.equal(
      db
        .prepare(
          "SELECT record_json FROM demo_fixture_state WHERE record_key='unreviewed'"
        )
        .get().record_json,
      unreviewed,
      "unknown evidence shapes are never upgraded into trusted fixture receipts"
    );
    assert.deepEqual(
      { ...p },
      {
        id: "P0001",
        name: "Produk historis",
        created_at: 123,
        active: 1,
        updated_at: null,
        revision: 0,
      }
    );
    assert.deepEqual(
      db.prepare("SELECT * FROM stock_report_items").all(),
      before
    );
    assert.deepEqual(
      db.prepare("SELECT * FROM visit_schedules").all(),
      schedule
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
    assert.deepEqual(
      JSON.parse(
        db
          .prepare(
            "SELECT record_json FROM demo_fixture_state WHERE table_name='products' AND record_key='[\"P0001\"]'"
          )
          .get().record_json
      ),
      { ...p }
    );
    for (const table of [
      "visit_schedule_audit",
      "product_master_audit",
      "operational_mutation_receipts",
      "operational_write_context",
    ])
      assert.equal(db.prepare("SELECT count(*) n FROM " + table).get().n, 0);
    db.exec("UPDATE products SET active=0 WHERE id='P0001'");
    assert.equal(
      db
        .prepare(
          "SELECT p.name,i.quantity FROM stock_report_items i JOIN products p ON p.id=i.product_id"
        )
        .get().quantity,
      42
    );
    assert.throws(
      () => db.exec("INSERT INTO stock_report_items VALUES('other','P0001',1)"),
      /Inactive product/
    );
    assert.throws(
      () => db.exec("UPDATE products SET active=2"),
      /products_active_valid/
    );
    assert.throws(
      () => db.exec("UPDATE products SET revision=-1"),
      /products_revision_valid/
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
  }
});
test("bounded mutation trigger and snapshot auditing roll back together on failure; Demo maintenance archive/reset can clear immutable operational history without replaying receipts", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const f of readdirSync(folder)
      .filter((name) => name.endsWith(".sql"))
      .toSorted())
      db.exec(readFileSync(new URL(f, folder), "utf8"));
    db.exec(
      `INSERT INTO sales_force(id,name) VALUES('SF','SF');INSERT INTO outlets(id,name) VALUES('O','Outlet');`
    );
    const payload = JSON.stringify({
      salesForceId: "SF",
      outletIds: ["O"],
      weekdays: [1, 7],
    });
    const insert = db.prepare(
      "INSERT INTO operational_mutation_receipts(id,actor_user_id,actor_role,realm,kind,payload) VALUES(?, 'actor','supervisor','real','schedule.bulk',?)"
    );
    insert.run("batch", payload);
    assert.equal(
      db.prepare("SELECT count(*) n FROM visit_schedules").get().n,
      2
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM visit_schedule_audit").get().n,
      2
    );
    assert.throws(
      () => db.exec("DELETE FROM visit_schedule_audit"),
      /Immutable/
    );
    assert.throws(
      () =>
        db.exec(
          "UPDATE operational_mutation_receipts SET actor_user_id='other'"
        ),
      /Immutable/
    );
    db.exec(
      "CREATE TRIGGER fail_audit BEFORE INSERT ON visit_schedule_audit BEGIN SELECT RAISE(ABORT,'Audit failed'); END;"
    );
    assert.throws(
      () =>
        insert.run(
          "failed",
          JSON.stringify({
            salesForceId: "SF",
            outletIds: ["O"],
            weekdays: [2, 3],
          })
        ),
      /Audit failed/
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM visit_schedules").get().n,
      2
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM operational_mutation_receipts").get()
        .n,
      1
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM operational_write_context").get().n,
      0
    );
    db.exec(
      "DROP TRIGGER fail_audit;UPDATE database_metadata SET realm='demo',maintenance=1;DELETE FROM visit_schedule_audit;DELETE FROM operational_mutation_receipts;"
    );
    insert.run("archive-copy", payload);
    assert.equal(
      db.prepare("SELECT count(*) n FROM visit_schedule_audit").get().n,
      0
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM visit_schedules").get().n,
      2,
      "restoring receipts during maintenance cannot replay writes"
    );
  } finally {
    db.close();
  }
});
test("0024 extends every new table/event in the signed-window recovery epoch fence, without normal-traffic counter writes", () => {
  const db = new DatabaseSync(":memory:");
  try {
    for (const file of readdirSync(folder)
      .filter((name) => name.endsWith(".sql"))
      .toSorted())
      db.exec(readFileSync(new URL(file, folder), "utf8"));
    for (const table of [
      "operational_mutation_receipts",
      "operational_write_context",
      "visit_schedule_audit",
      "product_master_audit",
    ])
      for (const event of ["insert", "update", "delete"])
        assert.ok(
          db
            .prepare(
              "SELECT 1 FROM sqlite_master WHERE type='trigger' AND name=?"
            )
            .get("recovery_epoch_" + table + "_" + event)
        );
    const revision = () =>
      db.prepare("SELECT revision FROM owner_recovery_epoch").get().revision;
    db.exec(
      "INSERT INTO operational_write_context VALUES(1,'actor','admin','normal');DELETE FROM operational_write_context;"
    );
    assert.equal(revision(), 0);
    db.prepare(
      "UPDATE owner_recovery_epoch SET authorization_json='{}',window_until=?"
    ).run(Date.now() + 60000);
    db.exec(
      "INSERT INTO operational_write_context VALUES(1,'actor','admin','window');"
    );
    assert.equal(revision(), 1);
    db.exec("UPDATE operational_write_context SET actor_role='owner'");
    assert.equal(revision(), 2);
    db.exec("DELETE FROM operational_write_context");
    assert.equal(revision(), 3);
    const before = revision();
    db.prepare(
      "INSERT INTO operational_mutation_receipts(id,actor_user_id,actor_role,realm,kind,payload) VALUES('batch','actor','admin','real','product.create',?)"
    ).run(JSON.stringify({ name: "Tracked" }));
    assert.equal(
      revision(),
      before + 5,
      "receipt, context insert/delete, product and product audit all invalidate a reviewed snapshot"
    );
  } finally {
    db.close();
  }
});
