import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import {
  databaseExecutor,
  readConfig,
  validateDatabasePair,
  demoName,
  realTarget,
} from "./database-targets.mjs";
import { tables, primary, keyOf, canonical } from "./demo-fixtures.mjs";

export const auditTables = [
  "access_audit",
  "sales_force_master_audit",
  "outlet_master_audit",
  "supervisor_assignment_audit",
  "demo_write_audit",
  "visit_schedule_audit",
  "product_master_audit",
  "operational_mutation_receipts",
];
export const transferTables = [
  ...tables,
  "demo_user_ownership",
  "demo_fixture_state",
  ...auditTables,
];
const keys = {
  ...primary,
  demo_user_ownership: ["user_id"],
  demo_fixture_state: ["table_name", "record_key"],
};
export const stages = (rows, size = 25) =>
  Array.from({ length: Math.ceil(rows.length / size) }, (_, i) =>
    rows.slice(i * size, (i + 1) * size)
  );
export const recordKey = (table, row) =>
  JSON.stringify((keys[table] ?? ["id"]).map((k) => row[k]));
export function literal(value) {
  if (value === null) return "NULL";
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new Error("Unsafe numeric field");
    return String(value);
  }
  if (typeof value !== "string")
    throw new Error("Unsupported canonical field type");
  // SQLite SQL text cannot embed NUL literals, but historical identifiers/notes
  // may contain them. UTF-8 hex preserves exact bytes without normalization.
  if (value.includes("\u0000"))
    return `CAST(X'${Buffer.from(value, "utf8").toString("hex")}' AS TEXT)`;
  return `'${value.replaceAll("'", "''")}'`;
}
export const insertSql = (table, row) =>
  `INSERT INTO "${table}" (${Object.keys(row)
    .map((k) => `"${k}"`)
    .join(
      ","
    )}) VALUES(${Object.values(row).map(literal).join(",")}) ON CONFLICT DO NOTHING;`;
export const fingerprint = (rowsByTable) =>
  createHash("sha256")
    .update(
      JSON.stringify(
        Object.fromEntries(
          Object.entries(rowsByTable)
            .toSorted(([a], [b]) => a.localeCompare(b))
            .map(([table, rows]) => [table, rows.map(canonical).toSorted()])
        )
      )
    )
    .digest("hex");
export async function snapshot(run) {
  const queries = [
    ...transferTables.map((table) => `SELECT * FROM ${table}`),
    "SELECT user_id,telegram_user_id FROM telegram_identities",
    "SELECT user_id FROM demo_owned_user_ids",
    "SELECT * FROM telegram_demo_sessions",
    "SELECT * FROM telegram_demo_visit_drafts",
  ];
  const result = await run(
    [
      ...queries,
      ...queries.map((sql) => `SELECT count(*) AS n FROM (${sql})`),
    ].join(";\n") + ";"
  );
  const names = [
    ...transferTables,
    "identity_users",
    "owned_users",
    "legacy_sessions",
    "legacy_drafts",
  ];
  if (
    result.length !== names.length * 2 ||
    result.some((r) => r.success !== true || !Array.isArray(r.results))
  )
    throw new Error("Incomplete transfer snapshot");
  for (let i = 0; i < names.length; i++) {
    const count = result[i + names.length].results[0]?.n;
    if (!Number.isSafeInteger(count) || count !== result[i].results.length)
      throw new Error(
        "Truncated or inconsistent transfer snapshot; no writes are permitted"
      );
  }
  return Object.fromEntries(names.map((name, i) => [name, result[i].results]));
}
const relationship = (rows, left, right) =>
  rows.filter((row) => {
    const a = left(row),
      b = right(row);
    if (a !== b) throw new Error("Mixed or ambiguous operational relationship");
    return a;
  });
export function planTransfer(source, destination) {
  if (destination.identity_users?.length)
    throw new Error("Demo destination contains real Telegram identities");
  const selected = Object.fromEntries(transferTables.map((t) => [t, []])),
    archives = [];
  const owned = new Set((source.owned_users ?? []).map((r) => r.user_id));
  const realUsers = new Set(
    (source.identity_users ?? []).map((r) => r.user_id)
  );
  for (const id of owned)
    if (realUsers.has(id))
      throw new Error(
        "Mixed real/demo user ownership; manual investigation required"
      );
  selected.users = source.users.filter((u) => owned.has(u.id));
  selected.sales_force = source.sales_force.filter((sf) => sf.demo_only === 1);
  selected.outlets = source.outlets.filter((o) => o.demo_only === 1);
  selected.products = source.products; // independent snapshot of shared reference catalog; never removed from source
  const userIds = new Set(selected.users.map((u) => u.id)),
    sfIds = new Set(selected.sales_force.map((sf) => sf.id)),
    outletIds = new Set(selected.outlets.map((o) => o.id));
  for (const u of source.users) {
    if (
      userIds.has(u.id) &&
      u.sales_force_id !== null &&
      !sfIds.has(u.sales_force_id)
    )
      throw new Error("Demo user references an unverified Sales Force");
    if (!userIds.has(u.id) && sfIds.has(u.sales_force_id))
      throw new Error("Mixed real/demo Sales Force association");
  }
  for (const sf of sfIds)
    if (selected.users.filter((u) => u.sales_force_id === sf).length > 1)
      throw new Error("Ambiguous multiple-account Sales Force association");
  selected.sales_force_supervisors = relationship(
    source.sales_force_supervisors,
    (r) => sfIds.has(r.sales_force_id),
    (r) => userIds.has(r.supervisor_user_id)
  );
  selected.visit_schedules = relationship(
    source.visit_schedules,
    (r) => sfIds.has(r.sales_force_id),
    (r) => outletIds.has(r.outlet_id)
  );
  selected.visits = relationship(
    source.visits,
    (r) => sfIds.has(r.sales_force_id),
    (r) => outletIds.has(r.outlet_id)
  );
  const visitIds = new Set(selected.visits.map((v) => v.id));
  selected.stock_reports = relationship(
    source.stock_reports,
    (r) => sfIds.has(r.reporter_sales_force_id),
    (r) => outletIds.has(r.outlet_id)
  );
  for (const r of selected.stock_reports)
    if (r.visit_id !== null && !visitIds.has(r.visit_id))
      throw new Error("Demo stock report references a non-demo visit");
  const reportIds = new Set(selected.stock_reports.map((r) => r.id));
  selected.stock_report_items = source.stock_report_items.filter((r) =>
    reportIds.has(r.stock_report_id)
  );
  const products = new Set(selected.products.map((r) => r.id));
  for (const r of selected.stock_report_items)
    if (!products.has(r.product_id)) throw new Error("Missing stock product");
  selected.demo_user_ownership = source.demo_user_ownership.filter((r) =>
    userIds.has(r.user_id)
  );
  selected.demo_fixture_state = source.demo_fixture_state.filter((r) =>
    selected[r.table_name]?.some(
      (row) => keyOf(r.table_name, row) === r.record_key
    )
  );
  const applicable = {
    access_audit: (r) => userIds.has(r.target_user_id),
    sales_force_master_audit: (r) => sfIds.has(r.sales_force_id),
    outlet_master_audit: (r) => outletIds.has(r.outlet_id),
    supervisor_assignment_audit: (r) => sfIds.has(r.sales_force_id),
    demo_write_audit: (r) => userIds.has(r.effective_user_id),
    visit_schedule_audit: (r) => userIds.has(r.actor_user_id),
    product_master_audit: (r) => userIds.has(r.actor_user_id),
    operational_mutation_receipts: (r) => userIds.has(r.actor_user_id),
  };
  for (const table of auditTables)
    for (const row of source[table])
      if (applicable[table](row)) {
        const external = [
          row.actor_user_id,
          row.previous_supervisor_user_id,
          row.new_supervisor_user_id,
        ].some((id) => id !== null && id !== undefined && !userIds.has(id));
        if (external)
          archives.push({
            operation_id: "legacy-demo-transfer-v1",
            table_name: table,
            record_key: recordKey(table, row),
            record_json: canonical(row),
          });
        else selected[table].push(row);
      }
  // Legacy credentials never migrate. Retain business draft/receipt history in
  // a non-authorizing archive, then require explicit new logins after cutover.
  const actors = new Set(
    (source.legacy_sessions ?? [])
      .filter((s) => userIds.has(s.user_id))
      .map((s) => s.telegram_user_id)
  );
  for (const row of source.legacy_drafts ?? [])
    if (actors.has(row.user_id))
      archives.push({
        operation_id: "legacy-demo-transfer-v1",
        table_name: "telegram_demo_visit_drafts",
        record_key: JSON.stringify([row.user_id, row.session_key]),
        record_json: canonical(row),
      });
  for (const [table, column] of [
    ["outlets", "business_id"],
    ["demo_user_ownership", "sandbox_identity"],
  ]) {
    for (const row of selected[table])
      if (
        row[column] !== null &&
        (destination[table] ?? []).some(
          (existing) =>
            existing[column] !== null &&
            String(existing[column]).toLowerCase() ===
              String(row[column]).toLowerCase() &&
            recordKey(table, existing) !== recordKey(table, row)
        )
      )
        throw new Error(`Conflicting destination unique ${table} record`);
  }
  for (const user of destination.users ?? [])
    if (sfIds.has(user.sales_force_id) && !userIds.has(user.id))
      throw new Error("Conflicting destination Sales Force association");
  const missing = {};
  for (const table of transferTables) {
    for (const row of selected[table])
      for (const value of Object.values(row)) literal(value);
    const existing = new Map(
      (destination[table] ?? []).map((r) => [recordKey(table, r), r])
    );
    missing[table] = selected[table].filter((row) => {
      const found = existing.get(recordKey(table, row));
      if (found && canonical(found) !== canonical(row))
        throw new Error(
          `Conflicting destination ${table} record; no overwrite permitted`
        );
      return !found;
    });
  }
  const unclassifiedUsers = source.users.filter(
    (u) => !owned.has(u.id) && !realUsers.has(u.id)
  );
  return {
    selected,
    missing,
    archives,
    unclassifiedUsers,
    sourceFingerprint: fingerprint(source),
  };
}
export function verifyTransfer(plan, destination, archiveRows = []) {
  for (const table of transferTables) {
    const actual = new Map(
      (destination[table] ?? []).map((row) => [
        recordKey(table, row),
        canonical(row),
      ])
    );
    for (const row of plan.selected[table])
      if (actual.get(recordKey(table, row)) !== canonical(row))
        throw new Error(`Canonical transfer verification failed: ${table}`);
  }
  for (const row of plan.archives)
    if (
      !archiveRows.some(
        (r) =>
          r.operation_id === row.operation_id &&
          r.table_name === row.table_name &&
          r.record_key === row.record_key &&
          r.record_json === row.record_json
      )
    )
      throw new Error("Historical audit/draft archive verification failed");
  return true;
}
export function verifyBackup(path, sourceFingerprint, pair) {
  if (!path)
    throw new Error(
      "Apply requires --backup-manifest=<private-file> and a maintenance write freeze"
    );
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  if (
    manifest.sourceUUID !== pair.real.database_id ||
    manifest.destinationUUID !== pair.demo.database_id ||
    manifest.sourceSnapshotSHA256 !== sourceFingerprint ||
    manifest.restoreVerified !== true ||
    manifest.writeFreeze !== true
  )
    throw new Error(
      "Backup/restore/write-freeze evidence does not match the current targets/snapshot"
    );
  for (const backup of [manifest.sourceBackup, manifest.destinationBackup])
    if (
      !backup?.file ||
      !/^[a-f0-9]{64}$/.test(backup.sha256 ?? "") ||
      createHash("sha256").update(readFileSync(backup.file)).digest("hex") !==
        backup.sha256
    )
      throw new Error("Backup file fingerprint verification failed");
  return manifest;
}
export async function transfer({
  target = "dev",
  apply = false,
  confirm,
  verifyOnly = false,
  backupManifest,
  sourceRun,
  destinationRun,
  output = console.log,
} = {}) {
  if (apply && verifyOnly) throw new Error("Verification is read-only");
  const pair = validateDatabasePair(readConfig(target), {
    local: target === "local",
  });
  const from = sourceRun ?? (await databaseExecutor(target, "DB")),
    to = destinationRun ?? (await databaseExecutor(target, "DEMO_DB"));
  const marker = await to(
    "SELECT realm FROM database_metadata WHERE singleton=1;"
  );
  if (marker[0]?.results?.[0]?.realm !== "demo")
    throw new Error("Dedicated demo database marker required");
  if ((await from("PRAGMA foreign_key_check;"))[0].results.length)
    throw new Error(
      "Source foreign key integrity must be repaired by an operator before transfer"
    );
  const before = await snapshot(from),
    destination = await snapshot(to),
    plan = planTransfer(before, destination);
  const archived = (await to("SELECT * FROM maintenance_archive;"))[0].results;
  for (const row of plan.archives) {
    const existing = archived.find(
      (r) =>
        r.operation_id === row.operation_id &&
        r.table_name === row.table_name &&
        r.record_key === row.record_key
    );
    if (existing && existing.record_json !== row.record_json)
      throw new Error(
        "Conflicting destination archive record; no writes permitted"
      );
  }
  output(
    `Source: ${realTarget.name}; destination: ${demoName}; source snapshot SHA256: ${plan.sourceFingerprint}`
  );
  output(
    JSON.stringify(
      Object.fromEntries(
        transferTables.map((t) => [
          t,
          {
            verified: plan.selected[t].length,
            missing: plan.missing[t].length,
          },
        ])
      )
    )
  );
  output(
    `Historical archive rows: ${plan.archives.length}; credentials/sessions transferred: 0`
  );
  output(
    `Unclassified unlinked users retained in source for independent operator review: ${plan.unclassifiedUsers.length}`
  );
  if (apply) {
    if (confirm !== demoName)
      throw new Error("Apply requires --confirm=sales-visit-demo");
    verifyBackup(backupManifest, plan.sourceFingerprint, pair);
    if (fingerprint(await snapshot(from)) !== plan.sourceFingerprint)
      throw new Error("Source changed after planning; preserve write freeze");
    // Dependency-ordered staged inserts. Each insert is immutable and retryable;
    // failed/interrupted runs resume from verified canonical destination rows.
    for (const table of transferTables)
      for (const stage of stages(plan.missing[table]))
        await to(stage.map((row) => insertSql(table, row)).join("\n"), true);
    for (const stage of stages(plan.archives))
      await to(
        stage.map((row) => insertSql("maintenance_archive", row)).join("\n"),
        true
      );
  }
  if (apply || verifyOnly) {
    const after = await snapshot(to);
    planTransfer(before, after); // recheck unique/association conflicts after staged writes
    verifyTransfer(
      plan,
      after,
      (await to("SELECT * FROM maintenance_archive;"))[0].results
    );
    if ((await to("PRAGMA foreign_key_check;"))[0].results.length)
      throw new Error("Destination foreign key verification failed");
    if (fingerprint(await snapshot(from)) !== plan.sourceFingerprint)
      throw new Error(
        "Source changed during transfer; investigate before cutover"
      );
    output(
      "Canonical records, archives, FK integrity and unchanged source verified."
    );
  }
  return plan;
}
export function parseMaintenanceArgs(args) {
  const allowed = ["--dry-run", "--apply", "--verify-only", "--local-only"];
  if (
    args.some(
      (a) =>
        !allowed.includes(a) &&
        !a.startsWith("--confirm=") &&
        !a.startsWith("--backup-manifest=")
    )
  )
    throw new Error("Unknown maintenance arguments/target overrides");
  if (args.includes("--dry-run") && args.includes("--apply"))
    throw new Error("Conflicting execution modes");
  const names = args.map((a) => a.split("=")[0]);
  if (new Set(names).size !== names.length)
    throw new Error("Duplicate maintenance arguments are forbidden");
  return {
    target: args.includes("--local-only") ? "local" : "dev",
    apply: args.includes("--apply"),
    verifyOnly: args.includes("--verify-only"),
    confirm: args.find((a) => a.startsWith("--confirm="))?.slice(10),
    backupManifest: args
      .find((a) => a.startsWith("--backup-manifest="))
      ?.slice(18),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await transfer(parseMaintenanceArgs(process.argv.slice(2)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
