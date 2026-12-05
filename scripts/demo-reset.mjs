import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import {
  databaseExecutor,
  readConfig,
  validateDatabasePair,
  demoName,
} from "./database-targets.mjs";
import { fixtureState, tables, keyOf, canonical } from "./demo-fixtures.mjs";
import {
  snapshot,
  auditTables,
  fingerprint,
  recordKey,
  insertSql,
  parseMaintenanceArgs,
} from "./demo-transfer.mjs";

export const resetOrder = [
  "telegram_demo_visit_drafts",
  "telegram_visit_drafts",
  "telegram_demo_sessions",
  "web_sessions",
  "stock_report_items",
  "stock_reports",
  "visits",
  "visit_schedules",
  "sales_force_supervisors",
  ...auditTables,
  "demo_fixture_state",
  "demo_user_ownership",
  "users",
  "sales_force",
  "outlets",
  "products",
];
export function resetSql(before, now = Date.now()) {
  const operation = `demo-reset:${now}`,
    fixture = fixtureState(now),
    statements = [
      "UPDATE database_metadata SET maintenance=1 WHERE singleton=1 AND realm='demo';",
    ];
  // Business audits have restrictive actor/target FKs. Archive canonical values
  // first, retain archives indefinitely, then clear active business history.
  for (const table of auditTables)
    for (const row of before[table])
      statements.push(
        insertSql("maintenance_archive", {
          operation_id: operation,
          table_name: table,
          record_key: recordKey(table, row),
          record_json: canonical(row),
        })
      );
  for (const table of resetOrder) statements.push(`DELETE FROM "${table}";`);
  for (const table of tables)
    for (const row of fixture.desired[table]) {
      statements.push(insertSql(table, row));
      statements.push(
        insertSql("demo_fixture_state", {
          table_name: table,
          record_key: keyOf(table, row),
          record_json: canonical(row),
        })
      );
    }
  statements.push(
    "UPDATE database_metadata SET maintenance=0 WHERE singleton=1 AND realm='demo';"
  );
  return { sql: statements.join("\n"), fixture, operation };
}
export async function resetDemo({
  target = "dev",
  apply = false,
  confirm,
  backupManifest,
  run,
  output = console.log,
  now = Date.now(),
} = {}) {
  const pair = validateDatabasePair(readConfig(target), {
    local: target === "local",
  });
  run ??= await databaseExecutor(target, "DEMO_DB");
  const [marker, identities, bootstrap, ownerBootstrap, recovery] = await run(
    "SELECT realm FROM database_metadata WHERE singleton=1;SELECT count(*) AS n FROM telegram_identities;SELECT count(*) AS n FROM first_admin_bootstrap;SELECT count(*) AS n FROM first_owner_bootstrap;SELECT count(*) AS n FROM owner_recovery_receipt;"
  );
  if (
    marker.results[0]?.realm !== "demo" ||
    identities.results[0]?.n ||
    bootstrap.results[0]?.n ||
    ownerBootstrap.results[0]?.n ||
    recovery.results[0]?.n
  )
    throw new Error(
      "Refusing reset: dedicated demo DB without real identities/bootstrap is required"
    );
  const before = await snapshot(run),
    hash = fingerprint(before),
    plan = resetSql(before, now);
  const counts = await run(
    resetOrder.map((t) => `SELECT count(*) AS n FROM "${t}"`).join(";") + ";"
  );
  output(
    `Database: ${demoName}; snapshot SHA256: ${hash}; audit retention: permanent maintenance_archive; migration history/schema preserved.`
  );
  output(
    JSON.stringify(
      Object.fromEntries(resetOrder.map((t, i) => [t, counts[i].results[0].n]))
    )
  );
  if (!apply) return plan;
  if (confirm !== demoName)
    throw new Error("Reset requires --apply --confirm=sales-visit-demo");
  if (!backupManifest)
    throw new Error(
      "Reset requires a verified private backup manifest and maintenance write freeze"
    );
  const evidence = JSON.parse(readFileSync(backupManifest, "utf8")),
    backup = evidence.destinationBackup;
  if (
    evidence.destinationUUID !== pair.demo.database_id ||
    evidence.destinationSnapshotSHA256 !== hash ||
    evidence.restoreVerified !== true ||
    evidence.writeFreeze !== true ||
    !backup?.file ||
    createHash("sha256").update(readFileSync(backup.file)).digest("hex") !==
      backup.sha256
  )
    throw new Error("Reset backup/restore/freeze evidence mismatch");
  if (fingerprint(await snapshot(run)) !== hash)
    throw new Error("Demo data changed after planning; reset refused");
  await run(plan.sql, true);
  const after = await snapshot(run);
  for (const table of tables)
    if (
      fingerprint({ [table]: after[table] }) !==
      fingerprint({ [table]: plan.fixture.desired[table] })
    )
      throw new Error(`Reset canonical verification failed: ${table}`);
  if ((await run("PRAGMA foreign_key_check;"))[0].results.length)
    throw new Error("Reset FK verification failed");
  const sessions = await run(
    "SELECT count(*) AS n FROM web_sessions;SELECT count(*) AS n FROM telegram_demo_sessions;SELECT count(*) AS n FROM telegram_demo_visit_drafts;"
  );
  if (sessions.some((s) => s.results[0].n))
    throw new Error("Reset session invalidation verification failed");
  output(
    "Demo reset verified. Real Telegram routing tombstones remain fail-closed until explicit logout/re-login."
  );
  return plan;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const args = parseMaintenanceArgs(process.argv.slice(2));
    if (args.verifyOnly) throw new Error("Use --dry-run to inspect reset");
    await resetDemo(args);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
