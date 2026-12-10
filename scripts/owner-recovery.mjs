import { createHash, createPublicKey, verify, randomUUID } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  readdirSync,
  createReadStream,
  statSync,
  realpathSync,
  existsSync,
} from "node:fs";
import { resolve, relative, isAbsolute, dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  databaseExecutor,
  readConfig,
  validateDatabasePair,
  rejectOverrides,
  realTarget,
  root,
} from "./database-targets.mjs";
import { literal } from "./demo-transfer.mjs";

export class RecoveryError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
const fail = (code) => {
  throw new RecoveryError(code);
};
export const stable = (value) =>
  JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).toSorted(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0
          )
        )
      : item
  );
export const sha = (value) =>
  createHash("sha256")
    .update(
      typeof value === "string" || Buffer.isBuffer(value)
        ? value
        : stable(value)
    )
    .digest("hex");
export async function digestFile(path) {
  privatePath(path);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return { digest: hash.digest("hex") };
}
const evidenceSha = (value) =>
  value && typeof value === "object" && hex(value.digest)
    ? value.digest
    : sha(value);
const identifier = (name) => '"' + name.replaceAll('"', '""') + '"';
const hex = (value) =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const rows = async (run, sql) => {
  const result = await run(sql);
  if (
    result.length !== 1 ||
    result[0].success !== true ||
    !Array.isArray(result[0].results)
  )
    fail("incomplete_query");
  return result[0].results;
};
export function privateJson(path) {
  if (!path) fail("private_file_required");
  privatePath(path);
  return JSON.parse(readFileSync(path, "utf8"));
}
const schemaSql =
  "SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*' AND name<>'d1_migrations' ORDER BY type,name";
const normalizeSchema = (data) =>
  data.map((row) => ({
    ...row,
    sql: row.sql?.replaceAll("\r\n", "\n").trim(),
  }));
let expectedSchema;
export function referenceSchema() {
  if (expectedSchema) return expectedSchema;
  if (
    readdirSync(new URL("packages/db/migrations/", root))
      .filter((f) => f.endsWith(".sql"))
      .toSorted()
      .at(-1) !== "0024_delegated_planning_products.sql"
  )
    fail("recovery_tool_requires_schema_review");
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    for (const file of readdirSync(new URL("packages/db/migrations/", root))
      .filter((f) => f.endsWith(".sql"))
      .toSorted())
      db.exec(
        readFileSync(new URL("packages/db/migrations/" + file, root), "utf8")
      );
    expectedSchema = normalizeSchema(db.prepare(schemaSql).all());
    return expectedSchema;
  } finally {
    db.close();
  }
}
// Lossless dictionary encoding, not schema normalization or a weaker digest.
// D1's 100 KB statement limit also applies to the atomic schema guard. Rebuild
// the EXACT signed JSON in SQLite with replace(), rather than embedding >100 KB
// of repeated epoch trigger clauses. Reject future unreviewed/oversized schemas.
export function schemaManifestExpression() {
  const manifest = JSON.stringify(referenceSchema());
  const fragments = [
    "EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real')",
    "EXISTS(SELECT 1 FROM owner_recovery_epoch WHERE singleton=1 AND window_until>unixepoch('subsec')*1000 AND authorization_json IS NOT NULL)",
    "NOT EXISTS(SELECT 1 FROM first_owner_bootstrap)",
    "NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)",
    "BEGIN UPDATE owner_recovery_epoch SET revision=revision+1 WHERE singleton=1; END",
  ];
  let encoded = manifest;
  const substitutions = fragments.map((fragment, index) => {
    const token = "__SV_SCHEMA_FRAGMENT_" + index + "__";
    if (manifest.includes(token)) fail("recovery_tool_requires_schema_review");
    const escaped = JSON.stringify(fragment).slice(1, -1);
    encoded = encoded.replaceAll(escaped, token);
    return { token, escaped };
  });
  const expression = substitutions.reduce(
    (accumulator, { token, escaped }) =>
      `replace(${accumulator},${literal(token)},${literal(escaped)})`,
    literal(encoded)
  );
  if (Buffer.byteLength(expression) > 80000)
    fail("recovery_tool_requires_schema_review");
  return expression;
}
export async function recoverySnapshot(run, userId) {
  const schema = normalizeSchema(await rows(run, schemaSql));
  if (stable(schema) !== stable(referenceSchema())) fail("schema_incompatible");
  if ((await rows(run, "PRAGMA foreign_key_check")).length)
    fail("foreign_key_integrity");
  const revision = (
    await rows(
      run,
      "SELECT revision FROM owner_recovery_epoch WHERE singleton=1"
    )
  )[0]?.revision;
  if (!Number.isSafeInteger(revision)) fail("invalid_revision");
  const names = schema.filter((r) => r.type === "table").map((r) => r.name);
  if (
    (
      await rows(
        run,
        "SELECT 1 FROM sqlite_master WHERE name='d1_migrations' AND type='table'"
      )
    ).length
  )
    names.push("d1_migrations");
  const counts = await run(
    names.map((name) => `SELECT count(*) n FROM ${identifier(name)}`).join(";")
  );
  if (
    counts.length !== names.length ||
    counts.some((r) => r.success !== true || r.results?.length !== 1)
  )
    fail("incomplete_snapshot_counts");
  const hashes = {};
  let target;
  for (const [index, name] of names.entries()) {
    const count = counts[index].results[0]?.n;
    if (!Number.isSafeInteger(count)) fail("invalid_count");
    const hash = createHash("sha256"),
      withoutTarget = createHash("sha256");
    for (let offset = 0; offset < count; offset += 100) {
      const page = await rows(
        run,
        `SELECT * FROM ${identifier(name)} ORDER BY rowid LIMIT 100 OFFSET ${offset}`
      );
      if (page.length !== Math.min(100, count - offset))
        fail("snapshot_truncated");
      for (const row of page) {
        // The authorized maintenance window itself is not application data;
        // its counter is, and must remain bound to the reviewed plan.
        const canonicalRow =
          name === "owner_recovery_epoch"
            ? { singleton: row.singleton, revision: row.revision }
            : row;
        hash.update(stable(canonicalRow) + "\n");
        if (name === "users" && row.id === userId) target = row;
        else withoutTarget.update(stable(row) + "\n");
      }
    }
    hashes[name] = { count, sha256: hash.digest("hex") };
    if (name === "users")
      hashes.usersExceptTarget = {
        count: count - (target ? 1 : 0),
        sha256: withoutTarget.digest("hex"),
      };
  }
  const end = (
    await rows(
      run,
      "SELECT revision FROM owner_recovery_epoch WHERE singleton=1"
    )
  )[0]?.revision;
  if (
    revision !== end ||
    stable(normalizeSchema(await rows(run, schemaSql))) !== stable(schema)
  )
    fail("snapshot_changed");
  const metadata = await rows(run, "SELECT * FROM database_metadata");
  if (
    metadata.length !== 1 ||
    metadata[0].realm !== "real" ||
    metadata[0].maintenance !== 0
  )
    fail("real_realm_required");
  const identity = await rows(
    run,
    `SELECT * FROM telegram_identities WHERE user_id=${literal(userId)}`
  );
  const receipts = await rows(run, "SELECT * FROM owner_recovery_receipt");
  const audit = await rows(run, "SELECT * FROM owner_recovery_audit");
  return {
    revision,
    hashes,
    target,
    identity,
    receipts,
    audit,
    schemaSha256: sha(schema),
    snapshotSha256: sha({ revision, hashes, schemaSha256: sha(schema) }),
  };
}
export async function eligible(run, state, userId, telegramId) {
  if (!/^[1-9][0-9]{0,19}$/.test(telegramId ?? ""))
    fail("owner_configuration_invalid");
  if (
    !state.target ||
    state.target.id !== userId ||
    state.target.role !== "admin" ||
    state.target.status !== "active"
  )
    fail("target_not_active_admin");
  if (
    state.identity.length !== 1 ||
    state.identity[0].telegram_user_id !== telegramId
  )
    fail("identity_mismatch");
  if (
    (
      await rows(
        run,
        `SELECT 1 FROM demo_owned_user_ids WHERE user_id=${literal(userId)}`
      )
    ).length
  )
    fail("demo_owned_target");
  if (
    !(
      await rows(
        run,
        `SELECT 1 FROM management_user_scope WHERE user_id=${literal(userId)} AND demo_mode=0`
      )
    ).length
  )
    fail("unsafe_relationship");
  for (const table of [
    "first_admin_bootstrap",
    "first_owner_bootstrap",
    "owner_recovery_receipt",
  ])
    if ((await rows(run, `SELECT 1 FROM ${table}`)).length)
      fail("bootstrap_receipt_conflict");
  if ((await rows(run, "SELECT 1 FROM users WHERE role='owner'")).length)
    fail("owner_conflict");
}
export function validatePolicy(policy, target, env, config) {
  if (
    policy.version !== 1 ||
    !policy.approvers ||
    Object.keys(policy.approvers).length < 2
  )
    fail("reviewed_authorization_policy_required");
  if (
    target === "dev" &&
    (!/^[a-f0-9]{32}$/.test(policy.cloudflareAccountId ?? "") ||
      policy.cloudflareAccountId !== env.CLOUDFLARE_ACCOUNT_ID)
  )
    fail("expected_cloudflare_account_required");
  if (
    !config.vars?.TELEGRAM_CLIENT_ID &&
    !(target === "local" && policy.localClientId)
  )
    fail("oidc_client_required");
  for (const [id, key] of Object.entries(policy.approvers)) {
    if (
      !/^[a-zA-Z0-9_-]{1,64}$/.test(id) ||
      createPublicKey(key).asymmetricKeyType !== "ed25519"
    )
      fail("invalid_approver_key");
  }
  if (
    new Set(
      Object.values(policy.approvers).map((k) =>
        createPublicKey(k)
          .export({ format: "der", type: "spki" })
          .toString("hex")
      )
    ).size < 2
  )
    fail("independent_approvers_required");
}
export async function makePlan({
  run,
  target,
  userId,
  config,
  policy,
  now = Date.now(),
}) {
  const state = await recoverySnapshot(run, userId),
    telegramId = config.vars.ID_TELEGRAM_OWNER_PERTAMA;
  await eligible(run, state, userId, telegramId);
  const plan = {
    version: 1,
    target,
    database: realTarget,
    accountId: target === "dev" ? policy.cloudflareAccountId : "local",
    userId,
    telegramId,
    clientId: config.vars.TELEGRAM_CLIENT_ID || policy.localClientId,
    configSha256: sha(config),
    policySha256: sha(policy),
    createdAt: now,
    expiresAt: now + 30 * 60 * 1000,
    revision: state.revision,
    schemaSha256: state.schemaSha256,
    snapshotSha256: state.snapshotSha256,
    tableHashes: state.hashes,
    targetSha256: sha(state.target),
    identitySha256: sha(state.identity),
  };
  return { ...plan, planSha256: sha(plan) };
}
function validatePlan(
  plan,
  { target, config, policy, now },
  historical = false
) {
  const { planSha256, ...content } = plan;
  if (
    !hex(planSha256) ||
    sha(content) !== planSha256 ||
    plan.version !== 1 ||
    plan.target !== target ||
    stable(plan.database) !== stable(realTarget) ||
    plan.configSha256 !== sha(config) ||
    plan.policySha256 !== sha(policy) ||
    plan.telegramId !== config.vars.ID_TELEGRAM_OWNER_PERTAMA ||
    plan.accountId !==
      (target === "dev" ? policy.cloudflareAccountId : "local") ||
    plan.clientId !==
      (config.vars.TELEGRAM_CLIENT_ID || policy.localClientId) ||
    !Number.isSafeInteger(plan.createdAt) ||
    !Number.isSafeInteger(plan.expiresAt) ||
    plan.expiresAt - plan.createdAt !== 1800000 ||
    (!historical && (plan.createdAt > now + 30000 || plan.expiresAt <= now))
  )
    fail("stale_or_invalid_plan");
}
function validateFreeze(plan, freeze, backup, now) {
  let f;
  try {
    f = JSON.parse(freeze.toString("utf8"));
  } catch {
    fail("freeze_evidence_required");
  }
  if (
    f.databaseId !== plan.database.id ||
    f.accountId !== plan.accountId ||
    f.allWritersStopped !== true ||
    f.webWritesBlocked !== true ||
    f.botReturns503 !== true ||
    f.restoreVerified !== true ||
    f.backupSha256 !== evidenceSha(backup) ||
    f.snapshotSha256 !== plan.snapshotSha256 ||
    !Number.isSafeInteger(f.startedAt) ||
    f.startedAt > plan.createdAt - 60000 ||
    now - f.startedAt > 1800000
  )
    fail("freeze_evidence_invalid");
}
function proofDeadline(bytes) {
  try {
    const token = JSON.parse(bytes.toString("utf8")).idToken;
    const p = JSON.parse(Buffer.from(token.split(".")[1], "base64url"));
    if (!Number.isSafeInteger(p.iat) || !Number.isSafeInteger(p.exp))
      fail("identity_proof_invalid");
    return Math.min(p.exp * 1000, p.iat * 1000 + 300000);
  } catch {
    fail("identity_proof_invalid");
  }
}
export function authorizationPayload(
  plan,
  {
    identityProof,
    backup,
    freeze,
    reason,
    mode = "break_glass",
    historicalEvidence,
    now = Date.now(),
  }
) {
  if (
    typeof reason !== "string" ||
    reason.trim().length < 20 ||
    reason.length > 2000
  )
    fail("documented_reason_required");
  if (
    !["break_glass", "historical_evidence"].includes(mode) ||
    (mode === "historical_evidence" && !historicalEvidence)
  )
    fail("authority_evidence_required");
  validateFreeze(plan, freeze, backup, now);
  return {
    version: 1,
    purpose: "recover-owner",
    planSha256: plan.planSha256,
    snapshotSha256: plan.snapshotSha256,
    database: plan.database,
    accountId: plan.accountId,
    userId: plan.userId,
    telegramId: plan.telegramId,
    issuedAt: now,
    expiresAt: Math.min(
      now + 900000,
      plan.expiresAt,
      proofDeadline(identityProof)
    ),
    mode,
    reason,
    newAuthorityGrant: mode === "break_glass",
    historicalAuthorityUnknown: mode === "break_glass",
    identityProofSha256: sha(identityProof),
    backupSha256: evidenceSha(backup),
    freezeSha256: sha(freeze),
    historicalEvidenceSha256: historicalEvidence
      ? sha(historicalEvidence)
      : null,
    restoreVerified: true,
    ingressFrozen: true,
  };
}
export function validateAuthorization(
  document,
  plan,
  policy,
  now = Date.now(),
  historical = false
) {
  const p = document?.payload;
  const keysAllowed = [
    "version",
    "purpose",
    "planSha256",
    "snapshotSha256",
    "database",
    "accountId",
    "userId",
    "telegramId",
    "issuedAt",
    "expiresAt",
    "mode",
    "reason",
    "newAuthorityGrant",
    "historicalAuthorityUnknown",
    "identityProofSha256",
    "backupSha256",
    "freezeSha256",
    "historicalEvidenceSha256",
    "restoreVerified",
    "ingressFrozen",
  ];
  if (
    !document ||
    Object.keys(document).some((k) => !["payload", "signatures"].includes(k)) ||
    !p ||
    Object.keys(p).some((k) => !keysAllowed.includes(k)) ||
    keysAllowed.some((k) => !(k in p))
  )
    fail("invalid_authorization");
  if (
    !p ||
    p.version !== 1 ||
    p.purpose !== "recover-owner" ||
    p.planSha256 !== plan.planSha256 ||
    p.snapshotSha256 !== plan.snapshotSha256 ||
    stable(p.database) !== stable(realTarget) ||
    p.accountId !== plan.accountId ||
    p.userId !== plan.userId ||
    p.telegramId !== plan.telegramId ||
    !Number.isSafeInteger(p.issuedAt) ||
    !Number.isSafeInteger(p.expiresAt) ||
    p.expiresAt <= p.issuedAt ||
    p.expiresAt - p.issuedAt > 900000 ||
    p.expiresAt > plan.expiresAt ||
    p.issuedAt < plan.createdAt ||
    (!historical && (p.issuedAt > now + 30000 || p.expiresAt <= now)) ||
    p.restoreVerified !== true ||
    p.ingressFrozen !== true ||
    typeof p.reason !== "string" ||
    p.reason.trim().length < 20 ||
    p.reason.length > 2000 ||
    !["break_glass", "historical_evidence"].includes(p.mode) ||
    (p.mode === "break_glass" &&
      (p.newAuthorityGrant !== true ||
        p.historicalAuthorityUnknown !== true)) ||
    (p.mode === "historical_evidence" && !hex(p.historicalEvidenceSha256)) ||
    ![p.identityProofSha256, p.backupSha256, p.freezeSha256].every(hex)
  )
    fail("invalid_authorization");
  const keys = new Set();
  for (const approval of document.signatures ?? []) {
    if (
      Object.keys(approval).some((k) => !["keyId", "signature"].includes(k)) ||
      keys.has(approval.keyId) ||
      !policy.approvers[approval.keyId] ||
      typeof approval.signature !== "string" ||
      !verify(
        null,
        Buffer.from(stable(p)),
        createPublicKey(policy.approvers[approval.keyId]),
        Buffer.from(approval.signature, "base64")
      )
    )
      fail("invalid_approval_signature");
    keys.add(approval.keyId);
  }
  if (keys.size < 2) fail("two_independent_approvals_required");
  return p;
}
export async function verifyIdentityProof(
  bytes,
  plan,
  { now = Date.now(), jwks, fetcher = fetch } = {}
) {
  let token;
  try {
    token = JSON.parse(bytes.toString("utf8")).idToken;
  } catch {
    fail("identity_proof_invalid");
  }
  if (
    typeof token !== "string" ||
    token.length > 20000 ||
    !token.split(".").every((p) => /^[A-Za-z0-9_-]+$/.test(p)) ||
    token.split(".").length !== 3
  )
    fail("identity_proof_invalid");
  const [header, payload, signature] = token.split(".");
  let h, p;
  try {
    h = JSON.parse(Buffer.from(header, "base64url"));
    p = JSON.parse(Buffer.from(payload, "base64url"));
  } catch {
    fail("identity_proof_invalid");
  }
  if (
    h.alg !== "RS256" ||
    h.crit !== undefined ||
    h.b64 !== undefined ||
    typeof h.kid !== "string" ||
    h.kid.length > 128
  )
    fail("identity_proof_invalid");
  if (!jwks) {
    const response = await fetcher(
      "https://oauth.telegram.org/.well-known/jwks.json",
      { redirect: "error", signal: AbortSignal.timeout(15000) }
    );
    if (response.status !== 200) fail("identity_verifier_unavailable");
    const text = await response.text();
    if (text.length > 262144) fail("identity_verifier_unavailable");
    jwks = JSON.parse(text);
  }
  const keys =
    jwks.keys?.filter(
      (k) =>
        k.kid === h.kid &&
        k.kty === "RSA" &&
        (!k.alg || k.alg === "RS256") &&
        (!k.use || k.use === "sig")
    ) ?? [];
  if (keys.length !== 1) fail("identity_proof_invalid");
  const verificationKey = createPublicKey({ key: keys[0], format: "jwk" });
  if (
    verificationKey.asymmetricKeyType !== "rsa" ||
    !(verificationKey.asymmetricKeyDetails?.modulusLength >= 2048)
  )
    fail("identity_proof_invalid");
  if (
    !verify(
      "RSA-SHA256",
      Buffer.from(header + "." + payload),
      verificationKey,
      Buffer.from(signature, "base64url")
    ) ||
    p.iss !== "https://oauth.telegram.org" ||
    !(Array.isArray(p.aud)
      ? p.aud.includes(plan.clientId)
      : p.aud === plan.clientId) ||
    String(p.id) !== plan.telegramId ||
    !Number.isSafeInteger(p.iat) ||
    p.iat * 1000 < now - 300000 ||
    p.iat * 1000 > now + 30000 ||
    !Number.isSafeInteger(p.exp) ||
    p.exp * 1000 <= now ||
    typeof p.nonce !== "string" ||
    !/^[a-f0-9]{64}$/.test(p.nonce) ||
    !(
      (typeof p.id === "string" && /^[1-9][0-9]*$/.test(p.id)) ||
      (typeof p.id === "number" && Number.isSafeInteger(p.id) && p.id > 0)
    ) ||
    (p.nbf !== undefined &&
      (!Number.isSafeInteger(p.nbf) || p.nbf * 1000 > now + 30000))
  )
    fail("identity_proof_invalid");
}
export async function verifyRecovery(run, plan, document, policy) {
  const state = await recoverySnapshot(run, plan.userId),
    r = state.receipts[0],
    a = state.audit[0];
  if (
    state.receipts.length !== 1 ||
    state.audit.length !== 1 ||
    r.user_id !== plan.userId ||
    r.telegram_user_id !== plan.telegramId ||
    r.plan_sha256 !== plan.planSha256 ||
    r.snapshot_sha256 !== plan.snapshotSha256 ||
    r.expected_revision !== plan.revision ||
    r.authorization_json !== stable(document) ||
    a.id !== r.recovery_id ||
    a.target_user_id !== plan.userId ||
    a.authorization_json !== r.authorization_json ||
    a.created_at !== r.created_at
  )
    fail("recovery_receipt_invalid");
  const payload = validateAuthorization(
    document,
    plan,
    policy,
    r.created_at,
    true
  );
  if (
    r.created_at < payload.issuedAt ||
    r.created_at >= payload.expiresAt ||
    r.expires_at !== payload.expiresAt
  )
    fail("recovery_receipt_invalid");
  const before = JSON.parse(a.before_state),
    after = JSON.parse(a.after_state);
  if (
    sha(before) !== plan.targetSha256 ||
    stable(after) !==
      stable({ ...before, role: "owner", updated_at: r.created_at }) ||
    stable(state.target) !== stable(after) ||
    state.target.status !== "active" ||
    sha(state.identity) !== plan.identitySha256
  )
    fail("recovery_state_invalid");
  for (const [table, hash] of Object.entries(plan.tableHashes)) {
    if (
      ["users", "owner_recovery_receipt", "owner_recovery_audit"].includes(
        table
      )
    )
      continue;
    if (stable(state.hashes[table]) !== stable(hash))
      fail("unrelated_data_changed");
  }
  return {
    status: "verified",
    userId: plan.userId,
    role: "owner",
    recoveryId: r.recovery_id,
  };
}
export async function recoverOwner({
  target,
  mode,
  confirm,
  plan,
  authorization,
  policy,
  config,
  run,
  userId,
  identityProof,
  backup,
  freeze,
  historicalEvidence,
  jwks,
  now = Date.now(),
  fetcher,
} = {}) {
  if (
    !["local", "dev"].includes(target) ||
    !["dry-run", "arm", "disarm", "apply", "verify-only"].includes(mode)
  )
    fail("invalid_recovery_mode");
  if (mode === "dry-run")
    return makePlan({ run, target, userId, config, policy, now });
  validatePlan(
    plan,
    { target, config, policy, now },
    mode === "verify-only" || mode === "disarm"
  );
  if (mode === "verify-only")
    return verifyRecovery(run, plan, authorization, policy);
  const verb = mode === "apply" ? "recover" : mode;
  if (confirm !== `${verb}-owner:${realTarget.name}`)
    fail("explicit_confirmation_required");
  if (mode === "disarm") {
    validateAuthorization(authorization, plan, policy, now, true);
    await run(
      `UPDATE owner_recovery_epoch SET authorization_json=NULL,window_until=0 WHERE singleton=1 AND authorization_json=${literal(stable(authorization))}`,
      true
    );
    const window = (
      await rows(run, "SELECT * FROM owner_recovery_epoch WHERE singleton=1")
    )[0];
    if (window.authorization_json !== null || window.window_until !== 0)
      fail("window_not_owned");
    return { status: "disarmed", userId: plan.userId };
  }
  const existing = await rows(run, "SELECT 1 FROM owner_recovery_receipt");
  if (existing.length) return verifyRecovery(run, plan, authorization, policy); // no replay/re-promotion, including expired grants
  const payload = validateAuthorization(authorization, plan, policy, now);
  if (
    !identityProof ||
    !backup ||
    !freeze ||
    sha(identityProof) !== payload.identityProofSha256 ||
    evidenceSha(backup) !== payload.backupSha256 ||
    sha(freeze) !== payload.freezeSha256 ||
    (payload.mode === "historical_evidence" &&
      (!historicalEvidence ||
        sha(historicalEvidence) !== payload.historicalEvidenceSha256))
  )
    fail("evidence_fingerprint_mismatch");
  validateFreeze(plan, freeze, backup, now);
  await verifyIdentityProof(identityProof, plan, { now, jwks, fetcher });
  if (payload.expiresAt > proofDeadline(identityProof))
    fail("identity_proof_window_mismatch");
  const current = await recoverySnapshot(run, plan.userId);
  await eligible(run, current, plan.userId, plan.telegramId);
  if (
    current.snapshotSha256 !== plan.snapshotSha256 ||
    current.revision !== plan.revision
  )
    fail("stale_plan");
  const id = randomUUID();
  const schemaGuard = `(SELECT json_group_array(json_object('type',type,'name',name,'tbl_name',tbl_name,'sql',replace(trim(sql),char(13)||char(10),char(10)))) FROM (${schemaSql}))=${schemaManifestExpression()}`;
  if (mode === "arm") {
    let uncertain = false;
    try {
      await run(
        `UPDATE owner_recovery_epoch SET authorization_json=${literal(stable(authorization))},window_until=${payload.expiresAt}
      WHERE singleton=1 AND revision=${plan.revision} AND (window_until<=unixepoch('subsec')*1000 OR authorization_json=${literal(stable(authorization))}) AND ${schemaGuard}
      AND EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='real' AND maintenance=0)
      AND NOT EXISTS(SELECT 1 FROM first_admin_bootstrap) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt)
      AND NOT EXISTS(SELECT 1 FROM users WHERE role='owner') AND NOT EXISTS(SELECT 1 FROM pragma_foreign_key_check);`,
        true
      );
    } catch {
      uncertain = true;
    }
    const window = (
      await rows(run, "SELECT * FROM owner_recovery_epoch WHERE singleton=1")
    )[0];
    if (
      window.authorization_json !== stable(authorization) ||
      window.window_until !== payload.expiresAt
    )
      fail(uncertain ? "window_outcome_unknown" : "window_not_owned");
    if (
      (await recoverySnapshot(run, plan.userId)).snapshotSha256 !==
      plan.snapshotSha256
    )
      fail("stale_plan_disarm_before_unfreeze");
    return {
      status: "armed",
      userId: plan.userId,
      expiresAt: payload.expiresAt,
    };
  }
  const window = (
    await rows(run, "SELECT * FROM owner_recovery_epoch WHERE singleton=1")
  )[0];
  if (
    window.authorization_json !== stable(authorization) ||
    window.window_until !== payload.expiresAt ||
    window.window_until <= now
  )
    fail("signed_recovery_window_required");
  const sql = `INSERT INTO owner_recovery_receipt(singleton,recovery_id,user_id,telegram_user_id,plan_sha256,snapshot_sha256,expected_revision,authorization_json,expires_at)
    SELECT 1,${literal(id)},${literal(plan.userId)},${literal(plan.telegramId)},${literal(plan.planSha256)},${literal(plan.snapshotSha256)},${plan.revision},${literal(stable(authorization))},${payload.expiresAt}
    WHERE ${schemaGuard} AND NOT EXISTS(SELECT 1 FROM pragma_foreign_key_check);`;
  try {
    await run(sql, true);
  } catch {
    try {
      return await verifyRecovery(run, plan, authorization, policy);
    } catch {
      fail("write_outcome_uncertain_verify_before_retry");
    }
  }
  return verifyRecovery(run, plan, authorization, policy);
}
export function parseRecoveryArgs(args) {
  const result = {};
  for (const arg of args) {
    const match = /^--([a-z-]+)(?:=(.+))?$/.exec(arg);
    if (!match || result[match[1]] !== undefined) fail("invalid_arguments");
    result[match[1]] = match[2] ?? true;
  }
  const allowed = [
    "dry-run",
    "arm",
    "disarm",
    "apply",
    "verify-only",
    "confirm",
    "plan",
    "authorization",
    "user-id",
    "identity-proof",
    "backup",
    "freeze",
    "historical-evidence",
    "local-policy",
    "local-jwks",
  ];
  if (
    Object.keys(result).some((k) => !allowed.includes(k)) ||
    ["dry-run", "arm", "disarm", "apply", "verify-only"].filter(
      (k) => result[k] === true
    ).length !== 1
  )
    fail("invalid_arguments");
  return result;
}
export async function recoveryMain(
  target,
  args,
  env = process.env,
  dependencies = {}
) {
  const options = parseRecoveryArgs(args);
  rejectOverrides(env);
  if (target === "dev" && (options["local-policy"] || options["local-jwks"]))
    fail("remote_policy_override_forbidden");
  const config = readConfig(target),
    pair = validateDatabasePair(config, { local: target === "local" });
  if (
    target === "dev" &&
    pair.demo.database_id !== "d313490f-a701-4a14-bf4a-397d1ab00de5"
  )
    fail("database_pair_mismatch");
  const policy = options["local-policy"]
    ? privateJson(options["local-policy"])
    : JSON.parse(
        readFileSync(new URL("config/owner-recovery-policy.json", root), "utf8")
      );
  validatePolicy(policy, target, env, config);
  const executor = await (dependencies.databaseExecutor ?? databaseExecutor)(
    target,
    "DB",
    { env }
  );
  const run = async (sql, write = false) => {
    const currentPolicy = options["local-policy"]
      ? privateJson(options["local-policy"])
      : JSON.parse(
          readFileSync(
            new URL("config/owner-recovery-policy.json", root),
            "utf8"
          )
        );
    if (sha(currentPolicy) !== sha(policy))
      fail("authorization_policy_changed");
    return executor(sql, write);
  };
  const mode = options["dry-run"]
    ? "dry-run"
    : options.arm
      ? "arm"
      : options.disarm
        ? "disarm"
        : options.apply
          ? "apply"
          : "verify-only";
  const input = {
    target,
    mode,
    config,
    policy,
    run,
    userId: options["user-id"],
    confirm: options.confirm,
  };
  if (
    mode === "dry-run" &&
    [
      "authorization",
      "confirm",
      "identity-proof",
      "backup",
      "freeze",
      "historical-evidence",
      "local-jwks",
    ].some((k) => options[k] !== undefined)
  )
    fail("irrelevant_mode_arguments");
  if (
    mode === "verify-only" &&
    [
      "confirm",
      "identity-proof",
      "backup",
      "freeze",
      "historical-evidence",
      "local-jwks",
      "user-id",
    ].some((k) => options[k] !== undefined)
  )
    fail("irrelevant_mode_arguments");
  if (mode === "dry-run") {
    if (
      typeof options["plan"] !== "string" ||
      typeof input.userId !== "string" ||
      !input.userId ||
      input.userId.length > 256
    )
      fail("plan_path_and_target_required");
    privatePath(options.plan);
    const plan = await recoverOwner(input);
    writeFileSync(options.plan, JSON.stringify(plan, null, 2), {
      mode: 0o600,
      flag: "wx",
    });
    console.log(
      JSON.stringify({
        status: "eligible_for_approval",
        database: realTarget,
        userId: plan.userId,
        telegramId: plan.telegramId,
        role: "admin",
        transition: "admin_to_owner",
        receipts: "absent",
        schema: "compatible",
        foreignKeys: "valid",
        planSha256: plan.planSha256,
        authorization: "two_signatures_and_fresh_oidc_required",
      })
    );
    return 2;
  }
  input.plan = privateJson(options.plan);
  if (
    options["user-id"] !== undefined &&
    options["user-id"] !== input.plan.userId
  )
    fail("target_account_mismatch");
  input.authorization = privateJson(options.authorization);
  if (mode === "apply" || mode === "arm") {
    for (const [key, arg] of [
      ["identityProof", "identity-proof"],
      ["backup", "backup"],
      ["freeze", "freeze"],
      ["historicalEvidence", "historical-evidence"],
    ])
      if (options[arg]) {
        privatePath(options[arg]);
        input[key] =
          key === "backup"
            ? await digestFile(options[arg])
            : readFileSync(options[arg]);
      }
    if (options["local-jwks"]) input.jwks = privateJson(options["local-jwks"]);
  }
  const result = await recoverOwner(input);
  console.log(JSON.stringify(result));
  return 0;
}
export function privatePath(path) {
  if (typeof path !== "string") fail("private_file_required");
  const resolved = existsSync(path)
    ? realpathSync(path)
    : resolve(realpathSync(dirname(resolve(path))), path.split(/[\\/]/).at(-1));
  if (existsSync(path)) {
    const stat = statSync(path);
    if (
      !stat.isFile() ||
      (process.platform !== "win32" && (stat.mode & 0o077) !== 0)
    )
      fail("private_file_permissions_required");
  }
  const rel = relative(fileURLToPath(root), resolved);
  if (
    !(
      rel === ".." ||
      rel.startsWith("../") ||
      rel.startsWith("..\\") ||
      isAbsolute(rel)
    )
  )
    fail("evidence_must_be_outside_repository");
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    process.exitCode = await recoveryMain(
      process.argv[2],
      process.argv.slice(3)
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "owner_recovery",
        status: "blocked",
        classification:
          error instanceof RecoveryError
            ? error.code
            : "owner_recovery_infrastructure",
      })
    );
    process.exitCode = 1;
  }
}
