import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  readFileSync,
  readdirSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  readConfig,
  validateDatabasePair,
  realTarget,
  localDemoId,
  reservedId,
} from "./database-targets.mjs";
import { sqlStatements } from "./demo-refresh-preflight.mjs";
import { resetSql, resetOrder } from "./demo-reset.mjs";
import {
  snapshot,
  planTransfer,
  verifyTransfer,
  insertSql,
  fingerprint,
  verifyBackup,
  parseMaintenanceArgs,
  transferTables,
} from "./demo-transfer.mjs";

function database(t, demo = false) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("PRAGMA foreign_keys=ON");
  const folder = new URL("../packages/db/migrations/", import.meta.url);
  for (const file of readdirSync(folder)
    .filter((f) => f.endsWith(".sql"))
    .toSorted())
    db.exec(readFileSync(new URL(file, folder), "utf8"));
  if (demo) db.exec("UPDATE database_metadata SET realm='demo'");
  return db;
}
const runner = (db) => async (sql) => {
  if (/^\s*(SELECT|PRAGMA)/i.test(sql))
    return sqlStatements(sql)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => ({
        success: true,
        results: db
          .prepare(s)
          .all()
          .map((r) => ({ ...r })),
      }));
  db.exec(sql);
  return [{ success: true, results: [] }];
};
const seed = (db) => {
  db.exec(
    readFileSync(new URL("../apps/api/seeds/demo.sql", import.meta.url), "utf8")
  );
  db.exec(
    "INSERT INTO demo_user_ownership(user_id) SELECT user_id FROM demo_owned_user_ids WHERE true ON CONFLICT(user_id) DO NOTHING"
  );
};
test("active DB pair rejects missing, identical, real/reserved/local placeholder UUIDs and wrong bindings", () => {
  const config = readConfig("dev");
  assert.equal(
    validateDatabasePair(config).demo.database_name,
    "sales-visit-demo"
  );
  config.d1_databases[1].database_id = "<DEMO_DATABASE_UUID>";
  assert.throws(() => validateDatabasePair(config), /UUID required/);
  const approved = structuredClone(config);
  approved.d1_databases[1].database_id = "22222222-2222-4222-8222-222222222222";
  assert.equal(validateDatabasePair(approved).real.database_id, realTarget.id);
  for (const id of [
    realTarget.id,
    realTarget.id.toUpperCase(),
    reservedId,
    reservedId.toUpperCase(),
    localDemoId,
    "",
    "<DEMO_DATABASE_UUID>",
  ]) {
    const invalid = structuredClone(approved);
    invalid.d1_databases[1].database_id = id;
    assert.throws(() => validateDatabasePair(invalid));
  }
  for (const binding of ["DB", "OTHER"]) {
    const invalid = structuredClone(approved);
    invalid.d1_databases[1].binding = binding;
    assert.throws(() => validateDatabasePair(invalid));
  }
  assert.equal(
    validateDatabasePair(readConfig("local"), { local: true }).demo
      .database_name,
    "sales-visit-demo"
  );
  assert.throws(() => parseMaintenanceArgs(["--apply", "--dry-run"]));
  assert.throws(() => parseMaintenanceArgs(["--database=sales-visit-dev"]));
});
test("refresh CLI accepts only the demo confirmation and blocks before remote dispatch without credentials", () => {
  const script = fileURLToPath(new URL("./demo-refresh.mjs", import.meta.url));
  const run = (confirm) =>
    spawnSync(
      process.execPath,
      [script, "dev", "--apply", `--confirm=${confirm}`],
      { encoding: "utf8", env: {}, timeout: 15000 }
    );
  const valid = run("sales-visit-demo");
  assert.equal(valid.status, 1);
  assert.match(valid.stderr, /Stage: identity.credentials/);
  const unsafe = run("sales-visit-dev");
  assert.equal(unsafe.status, 1);
  assert.match(unsafe.stderr, /Stage: arguments.validation/);
});
test("verified transfer preserves modified fixtures and custom records, detects conflicts, resumes and leaves real source unchanged", async (t) => {
  const source = database(t),
    destination = database(t, true);
  seed(source);
  source.exec(`INSERT INTO users(id,status,role) VALUES('real-owner','active','admin');
    INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES('real-owner','871331604');
    INSERT INTO users(id,display_name,status,role) VALUES('not-a-demo-prefix','Akun uji baru','active','supervisor'),('demo-prefix-collision','Akun asli tanpa identitas','active','supervisor');
    INSERT INTO demo_user_ownership(user_id) VALUES('not-a-demo-prefix');
    UPDATE users SET display_name='Modified fixture preserved' WHERE id='demo-admin-01';
    INSERT INTO access_audit(id,actor_user_id,target_user_id,action,before_state,after_state) VALUES('historical','real-owner','not-a-demo-prefix','register','null','{}');`);
  source
    .prepare(
      "INSERT INTO users(id,display_name,status,role) VALUES(?,'Opaque legacy account','active','supervisor')"
    )
    .run("legacy\u0000user");
  source
    .prepare("INSERT INTO demo_user_ownership(user_id) VALUES(?)")
    .run("legacy\u0000user");
  const from = runner(source),
    to = runner(destination),
    before = await snapshot(from),
    empty = await snapshot(to),
    plan = planTransfer(before, empty);
  assert.ok(plan.selected.users.some((r) => r.id === "not-a-demo-prefix"));
  assert.ok(!plan.selected.users.some((r) => r.id === "demo-prefix-collision"));
  assert.equal(
    plan.selected.users.find((r) => r.id === "demo-admin-01").display_name,
    "Modified fixture preserved"
  );
  assert.deepEqual(
    JSON.parse(
      plan.archives.find((r) => r.table_name === "access_audit").record_json
    ),
    {
      ...source
        .prepare("SELECT * FROM access_audit WHERE id='historical'")
        .get(),
    }
  );
  // Simulate response loss / process interruption after a committed first stage.
  for (const table of transferTables.slice(0, 3))
    for (const row of plan.missing[table])
      destination.exec(insertSql(table, row));
  const resumed = planTransfer(before, await snapshot(to));
  assert.equal(resumed.missing.users.length, 0);
  for (const table of transferTables)
    for (const row of resumed.missing[table])
      destination.exec(insertSql(table, row));
  for (const row of plan.archives)
    destination.exec(insertSql("maintenance_archive", row));
  assert.ok(
    verifyTransfer(
      plan,
      await snapshot(to),
      destination.prepare("SELECT * FROM maintenance_archive").all()
    )
  );
  assert.deepEqual(source.prepare("PRAGMA foreign_key_check").all(), []);
  assert.deepEqual(destination.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(fingerprint(await snapshot(from)), plan.sourceFingerprint);
  assert.equal(
    destination
      .prepare("SELECT id FROM users WHERE id=?")
      .get("legacy\u0000user").id,
    "legacy\u0000user",
    "opaque legacy bytes are not repaired or truncated"
  );
  assert.equal(
    destination.prepare("SELECT count(*) AS n FROM telegram_identities").get()
      .n,
    0
  );
  assert.equal(
    destination.prepare("SELECT count(*) AS n FROM web_sessions").get().n,
    0
  );
  assert.equal(
    planTransfer(before, await snapshot(to)).missing.users.length,
    0
  );
  destination.exec(
    "UPDATE users SET display_name='Conflict' WHERE id='demo-admin-01'"
  );
  const conflicting = await snapshot(to);
  assert.throws(
    () => planTransfer(before, conflicting),
    /Conflicting destination/
  );
});
test("transfer refuses mixed ownership and destination unique-key conflicts before writes", async (t) => {
  const source = database(t),
    dest = database(t, true);
  seed(source);
  const before = await snapshot(runner(source)),
    empty = await snapshot(runner(dest));
  await assert.rejects(
    snapshot(async (sql) => {
      const rows = await runner(source)(sql);
      rows[0].results.pop();
      return rows;
    }),
    /Truncated/
  );
  const duplicate = structuredClone(before);
  duplicate.users.push({
    ...duplicate.users.find((u) => u.sales_force_id === "demo-sf-01"),
    id: "duplicate-claim",
  });
  duplicate.owned_users.push({ user_id: "duplicate-claim" });
  assert.throws(() => planTransfer(duplicate, empty), /multiple-account/);
  const mixed = structuredClone(before);
  mixed.identity_users.push({ user_id: "demo-sf-01" });
  assert.throws(() => planTransfer(mixed, empty), /Mixed real\/demo/);
  const crossed = structuredClone(before);
  crossed.users.push({ id: "real-claimant", sales_force_id: "demo-sf-01" });
  assert.throws(() => planTransfer(crossed, empty), /Mixed real\/demo/);
  const collision = structuredClone(empty);
  collision.outlets.push({ ...before.outlets[0], id: "different-id" });
  assert.throws(() => planTransfer(before, collision), /unique/);
  assert.equal(dest.prepare("SELECT count(*) AS n FROM users").get().n, 0);
});
test("demo reset restores canonical baseline and receipts, archives audits, invalidates sessions, never changes real DB", async (t) => {
  const real = database(t),
    demo = database(t, true);
  seed(demo);
  real.exec("INSERT INTO products(id,name) VALUES('preserve','Real product')");
  const realBefore = await snapshot(runner(real));
  demo.exec(
    "INSERT INTO users(id,display_name,status,role) VALUES('custom','Discard only by explicit reset','active','supervisor');INSERT INTO access_audit(id,actor_user_id,target_user_id,action,before_state,after_state) VALUES('audit','demo-admin-01','custom','register','null','{}')"
  );
  const before = await snapshot(runner(demo)),
    plan = resetSql(before, Date.now());
  assert.ok(!/DROP TABLE|d1_migrations|telegram_realm_routes/i.test(plan.sql));
  assert.ok(
    resetOrder.every((table) => plan.sql.includes(`DELETE FROM "${table}"`))
  );
  demo.exec(`BEGIN;${plan.sql}COMMIT;`);
  assert.equal(
    demo.prepare("SELECT count(*) AS n FROM users WHERE id='custom'").get().n,
    0
  );
  assert.equal(
    demo
      .prepare(
        "SELECT count(*) AS n FROM maintenance_archive WHERE table_name='access_audit'"
      )
      .get().n,
    1
  );
  assert.equal(
    demo.prepare("SELECT count(*) AS n FROM demo_fixture_state").get().n,
    Object.values(plan.fixture.desired).reduce((n, rows) => n + rows.length, 0)
  );
  assert.deepEqual(demo.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(
    fingerprint(await snapshot(runner(real))),
    fingerprint(realBefore)
  );
});
test("backup evidence must include both exact targets, file hashes, restore rehearsal, snapshot and write freeze", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "demo-backup-evidence-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "backup.sql"),
    manifest = join(dir, "manifest.json");
  writeFileSync(file, "synthetic disposable backup");
  const config = readConfig("local"),
    pair = validateDatabasePair(config, { local: true }),
    hash = createHash("sha256").update(readFileSync(file)).digest("hex");
  const evidence = {
    sourceUUID: pair.real.database_id,
    destinationUUID: pair.demo.database_id,
    sourceSnapshotSHA256: "snapshot",
    restoreVerified: true,
    writeFreeze: true,
    sourceBackup: { file, sha256: hash },
    destinationBackup: { file, sha256: hash },
  };
  writeFileSync(manifest, JSON.stringify(evidence));
  assert.ok(verifyBackup(manifest, "snapshot", pair));
  assert.throws(() => verifyBackup(manifest, "changed", pair));
  writeFileSync(file, "corrupt");
  assert.throws(() => verifyBackup(manifest, "snapshot", pair), /fingerprint/);
});
