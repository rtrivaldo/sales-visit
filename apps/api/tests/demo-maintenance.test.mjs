import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  readConfig,
  validateDatabasePair,
} from "../../../scripts/database-targets.mjs";
import { cleanup } from "../../../scripts/demo-cleanup.mjs";
import { sqlStatements } from "../../../scripts/demo-refresh-preflight.mjs";
import { resetDemo } from "../../../scripts/demo-reset.mjs";
import {
  transfer,
  snapshot,
  fingerprint,
} from "../../../scripts/demo-transfer.mjs";
import { dualD1 } from "./helpers/dual-d1.mjs";

const execute = (db) => (sql) =>
  db.batch(sqlStatements(sql).map((s) => db.prepare(s)));
const quiet = () => {};
test("disposable D1 rehearsal: staged demo transfer, verification, independently guarded source cleanup and audit-retaining reset", async (t) => {
  const { real, demo } = await dualD1(t),
    from = execute(real),
    to = execute(demo);
  await from(
    readFileSync(new URL("../seeds/demo.sql", import.meta.url), "utf8")
  );
  await from(`INSERT INTO demo_user_ownership(user_id) SELECT user_id FROM demo_owned_user_ids WHERE true ON CONFLICT(user_id) DO NOTHING;
    INSERT INTO sales_force(id,name) VALUES('private-sf','Private staff');INSERT INTO outlets(id,name,business_id) VALUES('private-out','Private outlet','PRIVATE');
    INSERT INTO users(id,status,role) VALUES('real-owner','active','admin');INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES('real-owner','871331604');
    INSERT INTO visits(id,sales_force_id,outlet_id,visited_at,submission_channel) VALUES('private-visit','private-sf','private-out',1000,'web');
    INSERT INTO access_audit(id,actor_user_id,target_user_id,action,before_state,after_state) VALUES('historical','real-owner','demo-sf-01','register','null','{}'),('real-audit','real-owner','real-owner','register','null','{}');
    UPDATE users SET display_name='Preserve my modification' WHERE id='demo-admin-01';`);
  const dir = mkdtempSync(join(tmpdir(), "demo-d1-rehearsal-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const backup = join(dir, "synthetic-approved-backup.sql"),
    manifest = join(dir, "manifest.json");
  writeFileSync(
    backup,
    "synthetic operator evidence fixture, not a live backup"
  );
  const digest = createHash("sha256")
      .update(readFileSync(backup))
      .digest("hex"),
    pair = validateDatabasePair(readConfig("local"), { local: true });
  const before = await snapshot(from),
    evidence = {
      sourceUUID: pair.real.database_id,
      destinationUUID: pair.demo.database_id,
      sourceSnapshotSHA256: fingerprint(before),
      restoreVerified: true,
      writeFreeze: true,
      sourceBackup: { file: backup, sha256: digest },
      destinationBackup: { file: backup, sha256: digest },
    };
  writeFileSync(manifest, JSON.stringify(evidence));
  const args = {
    target: "local",
    sourceRun: from,
    destinationRun: to,
    output: quiet,
  };
  const plan = await transfer(args);
  assert.equal(
    (await demo.prepare("SELECT count(*) AS n FROM users").first()).n,
    0,
    "default dry run is read-only"
  );
  assert.equal(plan.selected.users.length, 21);
  await assert.rejects(
    transfer({
      ...args,
      apply: true,
      confirm: "sales-visit-dev",
      backupManifest: manifest,
    }),
    /confirm/
  );
  await assert.rejects(
    cleanup({
      ...args,
      apply: true,
      confirm: "cleanup-legacy-demo:sales-visit-dev",
      backupManifest: manifest,
    }),
    /verification failed/
  );
  await transfer({
    ...args,
    apply: true,
    confirm: "sales-visit-demo",
    backupManifest: manifest,
  });
  await transfer({ ...args, verifyOnly: true });
  await transfer({
    ...args,
    apply: true,
    confirm: "sales-visit-demo",
    backupManifest: manifest,
  });
  assert.equal(fingerprint(await snapshot(from)), fingerprint(before));
  assert.equal(
    (
      await demo
        .prepare("SELECT display_name FROM users WHERE id='demo-admin-01'")
        .first()
    ).display_name,
    "Preserve my modification"
  );
  assert.equal(
    (
      await demo
        .prepare("SELECT count(*) AS n FROM telegram_identities")
        .first()
    ).n,
    0
  );
  assert.equal(
    (
      await demo
        .prepare(
          "SELECT count(*) AS n FROM maintenance_archive WHERE table_name='access_audit'"
        )
        .first()
    ).n,
    1
  );
  await cleanup(args);
  assert.equal(
    (await real.prepare("SELECT count(*) AS n FROM visits").first()).n,
    157,
    "cleanup defaults to read-only"
  );
  await assert.rejects(
    cleanup({
      ...args,
      apply: true,
      confirm: "sales-visit-dev",
      backupManifest: manifest,
    }),
    /requires --confirm/
  );
  await cleanup({
    ...args,
    apply: true,
    confirm: "cleanup-legacy-demo:sales-visit-dev",
    backupManifest: manifest,
  });
  assert.deepEqual((await real.prepare("SELECT id FROM users").all()).results, [
    { id: "real-owner" },
  ]);
  assert.deepEqual(
    (await real.prepare("SELECT id FROM visits").all()).results,
    [{ id: "private-visit" }]
  );
  assert.equal(
    (await real.prepare("SELECT count(*) AS n FROM products").first()).n,
    4,
    "shared source products are retained"
  );
  assert.ok(
    await real
      .prepare("SELECT 1 FROM access_audit WHERE id='real-audit'")
      .first()
  );
  const frozenReal = fingerprint(await snapshot(from));
  const sessionNow = Date.now();
  await demo.batch([
    demo
      .prepare(
        "INSERT INTO web_sessions(token_hash,user_id,created_at,expires_at,demo_mode) VALUES(?,'demo-sf-01',?,?,1)"
      )
      .bind("a".repeat(64), sessionNow, sessionNow + 3600000),
    demo
      .prepare(
        "INSERT INTO telegram_demo_sessions(telegram_user_id,user_id,created_at,expires_at,session_key) VALUES('900','demo-sf-01',?,?,'generation')"
      )
      .bind(sessionNow, sessionNow + 3600000),
  ]);
  const resetArgs = { target: "local", run: to, output: quiet };
  await resetDemo(resetArgs);
  assert.equal(
    (await demo.prepare("SELECT count(*) AS n FROM web_sessions").first()).n,
    1
  );
  evidence.destinationSnapshotSHA256 = fingerprint(await snapshot(to));
  writeFileSync(manifest, JSON.stringify(evidence));
  await assert.rejects(
    resetDemo({
      ...resetArgs,
      apply: true,
      confirm: "sales-visit-dev",
      backupManifest: manifest,
    }),
    /requires/
  );
  await resetDemo({
    ...resetArgs,
    apply: true,
    confirm: "sales-visit-demo",
    backupManifest: manifest,
  });
  assert.equal(
    (await demo.prepare("SELECT count(*) AS n FROM web_sessions").first()).n,
    0
  );
  assert.equal(
    (
      await demo
        .prepare("SELECT count(*) AS n FROM telegram_demo_sessions")
        .first()
    ).n,
    0
  );
  assert.equal(
    (
      await demo
        .prepare(
          "SELECT count(*) AS n FROM maintenance_archive WHERE table_name='access_audit'"
        )
        .first()
    ).n,
    1,
    "historical archive retained across reset"
  );
  assert.equal(fingerprint(await snapshot(from)), frozenReal);
  assert.equal(
    (await real.prepare("PRAGMA foreign_key_check").all()).results.length,
    0
  );
  assert.equal(
    (await demo.prepare("PRAGMA foreign_key_check").all()).results.length,
    0
  );
});
