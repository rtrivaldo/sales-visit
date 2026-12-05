import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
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

import { populateLegacyOwner } from "../apps/api/tests/helpers/legacy-owner.mjs";
import {
  readConfig,
  validateDatabasePair,
  realTarget,
} from "./database-targets.mjs";
import { sqlStatements } from "./demo-refresh-preflight.mjs";
import { approvalMain } from "./owner-recovery-approval.mjs";
import {
  makePlan,
  recoverOwner,
  authorizationPayload,
  validateAuthorization,
  validatePolicy,
  verifyIdentityProof,
  sha,
  stable,
  RecoveryError,
  parseRecoveryArgs,
  recoveryMain,
} from "./owner-recovery.mjs";
const config = readConfig("local"),
  now = Date.now();
const keyA = generateKeyPairSync("ed25519"),
  keyB = generateKeyPairSync("ed25519");
const policy = {
  version: 1,
  cloudflareAccountId: "a".repeat(32),
  localClientId: "123",
  approvers: {
    reviewerA: keyA.publicKey.export({ format: "pem", type: "spki" }),
    reviewerB: keyB.publicKey.export({ format: "pem", type: "spki" }),
  },
};
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }),
  jwks = {
    keys: [
      {
        ...rsa.publicKey.export({ format: "jwk" }),
        kid: "test",
        alg: "RS256",
        use: "sig",
      },
    ],
  };
const proof = (claims = {}) => {
  const h = Buffer.from(JSON.stringify({ alg: "RS256", kid: "test" })).toString(
      "base64url"
    ),
    p = Buffer.from(
      JSON.stringify({
        iss: "https://oauth.telegram.org",
        aud: "123",
        id: "871331604",
        nonce: "a".repeat(64),
        iat: Math.floor(now / 1000),
        exp: Math.floor(now / 1000) + 600,
        ...claims,
      })
    ).toString("base64url");
  return Buffer.from(
    JSON.stringify({
      idToken:
        h +
        "." +
        p +
        "." +
        sign("RSA-SHA256", Buffer.from(h + "." + p), rsa.privateKey).toString(
          "base64url"
        ),
    })
  );
};
function signed(payload) {
  return {
    payload,
    signatures: [
      [keyA, "reviewerA"],
      [keyB, "reviewerB"],
    ].map(([k, keyId]) => ({
      keyId,
      signature: sign(
        null,
        Buffer.from(stable(payload)),
        k.privateKey
      ).toString("base64"),
    })),
  };
}
async function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec("PRAGMA foreign_keys=ON");
  for (const file of readdirSync("packages/db/migrations")
    .filter((f) => f.endsWith(".sql"))
    .toSorted())
    db.exec(readFileSync("packages/db/migrations/" + file, "utf8"));
  const adapter = {
    prepare(sql) {
      let args = [];
      return {
        bind(...v) {
          args = v;
          return this;
        },
        run() {
          return db.prepare(sql).run(...args);
        },
      };
    },
  };
  await populateLegacyOwner(adapter);
  let writes = 0;
  const run = async (sql, write = false) => {
    if (write) {
      writes++;
      db.exec(sql);
      return [{ success: true, results: [] }];
    }
    return sqlStatements(sql).map((statement) => ({
      success: true,
      results: db
        .prepare(statement)
        .all()
        .map((r) => ({ ...r })),
    }));
  };
  const plan = await makePlan({
    run,
    target: "local",
    config,
    policy,
    userId: "tg-871331604",
    now,
  });
  const backup = Buffer.from("isolated complete backup"),
    identityProof = proof(),
    freeze = Buffer.from(
      JSON.stringify({
        databaseId: realTarget.id,
        accountId: "local",
        startedAt: now - 120000,
        allWritersStopped: true,
        webWritesBlocked: true,
        botReturns503: true,
        restoreVerified: true,
        backupSha256: sha(backup),
        snapshotSha256: plan.snapshotSha256,
      })
    );
  const payload = authorizationPayload(plan, {
    identityProof,
    backup,
    freeze,
    reason:
      "Explicit two-person break-glass grant; historical authority is unknown.",
    now,
  });
  return {
    db,
    run,
    plan,
    config,
    policy,
    now,
    backup,
    identityProof,
    freeze,
    jwks,
    authorization: signed(payload),
    target: "local",
    mode: "apply",
    confirm: "recover-owner:sales-visit-dev",
    writes: () => writes,
  };
}
const arm = (f) =>
  recoverOwner({ ...f, mode: "arm", confirm: "arm-owner:sales-visit-dev" });
test("local reproduction fixture, read-only plan, signed atomic recovery and canonical verification preserve all unrelated data", async (t) => {
  const f = await fixture(t);
  assert.equal(f.writes(), 0);
  assert.equal(
    f.db.prepare("SELECT count(*) n FROM users WHERE role='admin'").get().n,
    9
  );
  assert.equal(
    f.db.prepare("SELECT count(*) n FROM first_admin_bootstrap").get().n,
    0
  );
  assert.equal((await arm(f)).status, "armed");
  const result = await recoverOwner(f);
  assert.equal(result.status, "verified");
  assert.equal(f.writes(), 2);
  assert.equal(
    f.db.prepare("SELECT role FROM users WHERE id='tg-871331604'").get().role,
    "owner"
  );
  assert.equal(
    f.db.prepare("SELECT count(*) n FROM users WHERE role='admin'").get().n,
    8
  );
  const audit = f.db.prepare("SELECT * FROM owner_recovery_audit").get();
  assert.equal(
    JSON.parse(audit.authorization_json).payload.mode,
    "break_glass"
  );
  assert.equal("actor_user_id" in audit, false);
  assert.equal(f.db.prepare("SELECT count(*) n FROM access_audit").get().n, 1);
  assert.equal(
    f.db.prepare("SELECT count(*) n FROM first_admin_bootstrap").get().n,
    0
  );
  assert.equal(
    f.db.prepare("SELECT count(*) n FROM first_owner_bootstrap").get().n,
    0
  );
  assert.equal(
    (await recoverOwner({ ...f, mode: "verify-only", now: now + 86400000 }))
      .status,
    "verified"
  );
  await recoverOwner(f);
  assert.equal(f.writes(), 2, "repeat verifies without any SQL mutation");
  assert.throws(
    () => f.db.exec("DELETE FROM owner_recovery_receipt"),
    /immutable_owner_recovery/
  );
  assert.throws(
    () => f.db.exec("UPDATE users SET role='admin' WHERE id='tg-871331604'"),
    /last_active_owner/
  );
});
test("authorization, identity proof, confirmation, configuration and evidence failures never write", async (t) => {
  const f = await fixture(t);
  for (const [patch, code] of [
    [{ confirm: "wrong" }, "explicit_confirmation_required"],
    [
      { authorization: { ...f.authorization, signatures: [] } },
      "two_independent_approvals_required",
    ],
    [
      {
        authorization: {
          ...f.authorization,
          signatures: [
            f.authorization.signatures[0],
            f.authorization.signatures[0],
          ],
        },
      },
      "invalid_approval_signature",
    ],
    [
      {
        authorization: {
          ...f.authorization,
          payload: { ...f.authorization.payload, reason: "changed" },
        },
      },
      "invalid_authorization",
    ],
    [{ backup: Buffer.from("changed") }, "evidence_fingerprint_mismatch"],
    [{ identityProof: proof({ id: "900" }) }, "evidence_fingerprint_mismatch"],
    [{ now: now + 1800001 }, "stale_or_invalid_plan"],
    [{ target: "dev" }, "stale_or_invalid_plan"],
    [
      {
        config: {
          ...config,
          vars: { ...config.vars, ID_TELEGRAM_OWNER_PERTAMA: "900" },
        },
      },
      "stale_or_invalid_plan",
    ],
  ])
    await assert.rejects(
      () => recoverOwner({ ...f, ...patch }),
      (e) => e instanceof RecoveryError && e.code === code,
      code
    );
  for (const claims of [
    { id: "900" },
    { aud: "bad" },
    { iss: "bad" },
    { iat: Math.floor(now / 1000) - 601 },
    { exp: 1 },
    { nonce: "" },
  ])
    await assert.rejects(
      () => verifyIdentityProof(proof(claims), f.plan, { now, jwks }),
      /identity_proof_invalid/
    );
  const corrupt = JSON.parse(proof().toString());
  corrupt.idToken = corrupt.idToken.slice(0, -4) + "abcd";
  await assert.rejects(
    () =>
      verifyIdentityProof(Buffer.from(JSON.stringify(corrupt)), f.plan, {
        now,
        jwks,
      }),
    /identity_proof_invalid/
  );
  assert.equal(f.writes(), 0);
});
test("eligibility refuses wrong realm, disabled/pending/non-Admin, demo ownership, Owner and receipt conflicts and invalid FK", async (t) => {
  for (const [sql, code] of [
    [
      "PRAGMA foreign_keys=OFF;UPDATE visits SET outlet_id='missing';PRAGMA foreign_keys=ON",
      "foreign_key_integrity",
    ],
    [
      "UPDATE users SET status='disabled' WHERE id='tg-871331604'",
      "target_not_active_admin",
    ],
    [
      "UPDATE users SET status='pending' WHERE id='tg-871331604'",
      "target_not_active_admin",
    ],
    [
      "UPDATE users SET role='supervisor' WHERE id='tg-871331604'",
      "target_not_active_admin",
    ],
    [
      "UPDATE telegram_identities SET telegram_user_id='123' WHERE user_id='tg-871331604'",
      "identity_mismatch",
    ],
    ["UPDATE database_metadata SET realm='demo'", "real_realm_required"],
    [
      "INSERT INTO demo_user_ownership(user_id) VALUES('tg-871331604')",
      "demo_owned_target",
    ],
    [
      "INSERT INTO users(id,status,role) VALUES('other-owner','active','owner')",
      "owner_conflict",
    ],
    [
      "INSERT INTO first_admin_bootstrap(singleton,user_id,telegram_user_id) VALUES(1,'admin-0','900')",
      "bootstrap_receipt_conflict",
    ],
    [
      "INSERT INTO first_owner_bootstrap(singleton,user_id,telegram_user_id,kind) VALUES(1,'admin-0','900','fresh')",
      "bootstrap_receipt_conflict",
    ],
  ])
    await t.test(code + sql.slice(0, 20), async (sub) => {
      const f = await fixture(sub);
      f.db.exec(sql);
      await assert.rejects(
        () =>
          makePlan({
            run: f.run,
            target: "local",
            config,
            policy,
            userId: "tg-871331604",
            now,
          }),
        (e) => e.code === code
      );
      assert.equal(f.writes(), 0);
    });
});
test("epoch rejects stale plans and final-statement races, including ABA updates and newly inserted operational rows", async (t) => {
  const f = await fixture(t);
  await arm(f);
  f.db.exec(
    "UPDATE users SET display_name='temporary' WHERE id='admin-0';UPDATE users SET display_name=NULL WHERE id='admin-0'"
  );
  await assert.rejects(() => recoverOwner(f), /stale_plan/);
  assert.equal(f.writes(), 1);
  const g = await fixture(t);
  await arm(g);
  let raced = false;
  const run = async (sql, write) => {
    if (write && !raced) {
      raced = true;
      g.db.exec("INSERT INTO products(id,name) VALUES('racing','Racing')");
    }
    return g.run(sql, write);
  };
  await assert.rejects(
    () => recoverOwner({ ...g, run }),
    /write_outcome_uncertain/
  );
  assert.equal(
    g.db.prepare("SELECT count(*) n FROM owner_recovery_receipt").get().n,
    0
  );
  assert.equal(
    g.db.prepare("SELECT role FROM users WHERE id='tg-871331604'").get().role,
    "admin"
  );
});
test("lost response verifies canonical committed outcome; concurrent attempts do not create duplicate audits", async (t) => {
  const f = await fixture(t),
    run = async (sql, write) => {
      const result = await f.run(sql, write);
      if (write) throw new Error("PRIVATE transport failure");
      return result;
    };
  await arm(f);
  assert.equal((await recoverOwner({ ...f, run })).status, "verified");
  assert.equal(f.writes(), 2);
  const g = await fixture(t);
  await arm(g);
  const results = await Promise.allSettled([recoverOwner(g), recoverOwner(g)]);
  assert.ok(results.some((r) => r.status === "fulfilled"));
  assert.equal(
    g.db.prepare("SELECT count(*) n FROM owner_recovery_receipt").get().n,
    1
  );
  assert.equal(
    g.db.prepare("SELECT count(*) n FROM owner_recovery_audit").get().n,
    1
  );
});
test("single statement rolls back receipt, audit and user if a trigger fails; demo rejects the same recovery statement", async (t) => {
  const f = await fixture(t);
  await arm(f);
  f.db.exec(
    "CREATE TRIGGER fail_recovery AFTER UPDATE OF role ON users WHEN NEW.role='owner' BEGIN SELECT RAISE(ABORT,'injected_failure');END;"
  );
  const doc = stable(f.authorization).replaceAll("'", "''");
  const sql = `INSERT INTO owner_recovery_receipt(singleton,recovery_id,user_id,telegram_user_id,plan_sha256,snapshot_sha256,expected_revision,authorization_json,expires_at) VALUES(1,'test','tg-871331604','871331604','${f.plan.planSha256}','${f.plan.snapshotSha256}',${f.plan.revision},'${doc}',${f.authorization.payload.expiresAt})`;
  assert.throws(() => f.db.exec(sql), /injected_failure/);
  assert.equal(
    f.db.prepare("SELECT count(*) n FROM owner_recovery_receipt").get().n,
    0
  );
  assert.equal(
    f.db.prepare("SELECT count(*) n FROM owner_recovery_audit").get().n,
    0
  );
  assert.equal(
    f.db.prepare("SELECT role FROM users WHERE id='tg-871331604'").get().role,
    "admin"
  );
  f.db.exec("UPDATE database_metadata SET realm='demo'");
  assert.throws(() => f.db.exec(sql), /owner_recovery_ineligible/);
});
test("target/policy validation rejects remote overrides, wrong account, unprovisioned policy and reserved/demo targets", async () => {
  assert.throws(
    () =>
      validatePolicy(
        { version: 1, approvers: {} },
        "dev",
        {},
        readConfig("dev")
      ),
    /reviewed_authorization/
  );
  assert.throws(
    () =>
      validatePolicy(
        policy,
        "dev",
        { CLOUDFLARE_ACCOUNT_ID: "b".repeat(32) },
        readConfig("dev")
      ),
    /expected_cloudflare/
  );
  assert.throws(
    () =>
      validatePolicy(
        {
          ...policy,
          approvers: {
            a: policy.approvers.reviewerA,
            b: policy.approvers.reviewerA,
          },
        },
        "local",
        {},
        config
      ),
    /independent/
  );
  assert.throws(
    () =>
      validateDatabasePair(
        {
          ...config,
          d1_databases: config.d1_databases.map((d) =>
            d.binding === "DB" ? { ...d, database_name: "sales-visit-demo" } : d
          ),
        },
        { local: true }
      ),
    /Unapproved/
  );
  assert.throws(
    () => parseRecoveryArgs(["--apply", "--env=production"]),
    /invalid_arguments/
  );
  await assert.rejects(
    () =>
      recoveryMain("dev", ["--apply", "--local-policy=/private/policy"], {}),
    /remote_policy_override/
  );
  await assert.rejects(
    () => recoveryMain("dev", ["--dry-run"], { WRANGLER_CONFIG: "private" }),
    /overrides/
  );
});
test("approval helper creates canonical signed grants without printing private proof or key material", async (t) => {
  const f = await fixture(t),
    dir = mkdtempSync(join(tmpdir(), "owner-approval-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, data] of Object.entries({
    plan: JSON.stringify(f.plan),
    proof: f.identityProof,
    backup: f.backup,
    freeze: f.freeze,
    reason:
      "Explicit authorized break-glass grant following independent review.",
    key: keyA.privateKey.export({ format: "pem", type: "pkcs8" }),
  }))
    writeFileSync(join(dir, name), data, { mode: 0o600 });
  await approvalMain("prepare", [
    "--plan=" + join(dir, "plan"),
    "--identity-proof=" + join(dir, "proof"),
    "--backup=" + join(dir, "backup"),
    "--freeze=" + join(dir, "freeze"),
    "--reason=" + join(dir, "reason"),
    "--out=" + join(dir, "payload"),
  ]);
  await approvalMain("sign", [
    "--payload=" + join(dir, "payload"),
    "--key=" + join(dir, "key"),
    "--key-id=reviewerA",
    "--out=" + join(dir, "signature"),
  ]);
  const payload = JSON.parse(readFileSync(join(dir, "payload"), "utf8")),
    signature = JSON.parse(readFileSync(join(dir, "signature"), "utf8"));
  assert.equal(payload.identityProofSha256, sha(f.identityProof));
  assert.equal(signature.keyId, "reviewerA");
  assert.doesNotMatch(JSON.stringify(payload), /idToken|PRIVATE KEY/);
  assert.throws(
    () =>
      validateAuthorization(
        { payload, signatures: [signature] },
        f.plan,
        policy
      ),
    /two_independent/
  );
});
test("implemented local command entrypoints dry-run/apply/verify enforce files and authorization without stdout credentials", async (t) => {
  const f = await fixture(t),
    dir = mkdtempSync(join(tmpdir(), "owner-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name, data) => {
    const path = join(dir, name);
    writeFileSync(
      path,
      typeof data === "object" && !Buffer.isBuffer(data)
        ? JSON.stringify(data)
        : data,
      { mode: 0o600 }
    );
    return path;
  };
  const policyPath = file("policy", policy),
    planPath = join(dir, "plan"),
    identityPath = file("identity", f.identityProof),
    backupPath = file("backup", f.backup),
    jwksPath = file("jwks", jwks);
  const logs = [];
  t.mock.method(console, "log", (message) => logs.push(JSON.parse(message)));
  const deps = {
    databaseExecutor: async (target, binding) => {
      assert.equal(target, "local");
      assert.equal(binding, "DB");
      return f.run;
    },
  };
  assert.equal(
    await recoveryMain(
      "local",
      [
        "--dry-run",
        "--user-id=tg-871331604",
        "--plan=" + planPath,
        "--local-policy=" + policyPath,
      ],
      {},
      deps
    ),
    2
  );
  assert.equal(f.writes(), 0);
  const plan = JSON.parse(readFileSync(planPath, "utf8")),
    freeze = Buffer.from(
      JSON.stringify({
        accountId: "local",
        databaseId: plan.database.id,
        startedAt: plan.createdAt - 120000,
        allWritersStopped: true,
        webWritesBlocked: true,
        botReturns503: true,
        restoreVerified: true,
        backupSha256: sha(f.backup),
        snapshotSha256: plan.snapshotSha256,
      })
    );
  const freezePath = file("freeze", freeze),
    authorization = signed(
      authorizationPayload(plan, {
        identityProof: f.identityProof,
        backup: f.backup,
        freeze,
        reason:
          "Two authorized custodians reviewed this exact break-glass plan.",
      })
    ),
    authorizationPath = file("authorization", authorization);
  const common = [
    "--plan=" + planPath,
    "--authorization=" + authorizationPath,
    "--local-policy=" + policyPath,
  ];
  assert.equal(
    await recoveryMain(
      "local",
      [
        "--arm",
        ...common,
        "--confirm=arm-owner:sales-visit-dev",
        "--identity-proof=" + identityPath,
        "--backup=" + backupPath,
        "--freeze=" + freezePath,
        "--local-jwks=" + jwksPath,
      ],
      {},
      deps
    ),
    0
  );
  assert.equal(
    await recoveryMain(
      "local",
      [
        "--apply",
        ...common,
        "--confirm=recover-owner:sales-visit-dev",
        "--identity-proof=" + identityPath,
        "--backup=" + backupPath,
        "--freeze=" + freezePath,
        "--local-jwks=" + jwksPath,
      ],
      {},
      deps
    ),
    0
  );
  assert.equal(
    await recoveryMain("local", ["--verify-only", ...common], {}, deps),
    0
  );
  assert.equal(f.writes(), 2);
  assert.equal(
    await recoveryMain(
      "local",
      ["--disarm", ...common, "--confirm=disarm-owner:sales-visit-dev"],
      {},
      deps
    ),
    0
  );
  assert.equal(f.writes(), 3);
  assert.equal(logs[0].status, "eligible_for_approval");
  assert.equal(logs.at(-1).status, "disarmed");
  assert.doesNotMatch(
    JSON.stringify(logs),
    /idToken|PRIVATE KEY|private-challenge/
  );
});
