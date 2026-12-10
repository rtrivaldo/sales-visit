import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

import {
  referenceSchema,
  schemaManifestExpression,
} from "./owner-recovery.mjs";
test("reviewed 0024 recovery schema guard is lossless, below the D1 SQL bound and rejects changed trigger semantics even at identical object counts", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const dir = new URL("../packages/db/migrations/", import.meta.url);
    for (const file of readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .toSorted())
      db.exec(readFileSync(new URL(file, dir), "utf8"));
    const expression = schemaManifestExpression(),
      manifest = JSON.stringify(referenceSchema());
    assert.equal(
      db.prepare(`SELECT ${expression} AS expected`).get().expected,
      manifest,
      "byte-exact full JSON, not a partial schema/count check"
    );
    assert.ok(Buffer.byteLength(expression) < 80000);
    assert.ok(Buffer.byteLength(expression) < Buffer.byteLength(manifest));
    const predicate = `(SELECT json_group_array(json_object('type',type,'name',name,'tbl_name',tbl_name,'sql',replace(trim(sql),char(13)||char(10),char(10)))) FROM (SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY type,name))=${expression}`;
    assert.equal(db.prepare(`SELECT ${predicate} AS valid`).get().valid, 1);
    const count = db.prepare("SELECT count(*) n FROM sqlite_master").get().n;
    db.exec(
      "DROP TRIGGER stock_report_items_active_product;CREATE TRIGGER stock_report_items_active_product BEFORE INSERT ON stock_report_items BEGIN SELECT 1; END;"
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM sqlite_master").get().n,
      count
    );
    assert.equal(db.prepare(`SELECT ${predicate} AS valid`).get().valid, 0);
  } finally {
    db.close();
  }
});
