import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

import { readConfig } from "../../../scripts/database-targets.mjs";
import { sqlStatements } from "../../../scripts/demo-refresh-preflight.mjs";
import {
  makePlan,
  recoverOwner,
  authorizationPayload,
  sha,
  stable,
} from "../../../scripts/owner-recovery.mjs";
import { createApp } from "../src/index.ts";
import { issueSession } from "../src/web-auth.ts";
import { migrateDatabase } from "./helpers/dual-d1.mjs";
import { populateLegacyOwner, legacyOwner } from "./helpers/legacy-owner.mjs";
async function bundle(path) {
  return (
    await build({
      entryPoints: [fileURLToPath(new URL(path, import.meta.url))],
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
      target: "es2022",
      external: ["cloudflare:workers"],
    })
  ).outputFiles[0].text;
}
const apiScript = await bundle("../src/worker.ts"),
  botScript = await bundle("../../bot/src/index.ts");
test("actual webhook/RPC restores legacy Admin; signed native D1 recovery preserves sessions, data, other Admins and demo isolation", async (t) => {
  const sent = [];
  let n = 0;
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: "api",
          modules: true,
          script: apiScript,
          compatibilityDate: "2026-11-02",
          d1Databases: { DB: "legacy-real", DEMO_DB: "legacy-demo" },
          bindings: {
            ID_TELEGRAM_OWNER_PERTAMA: "871331604",
            APP_ENV: "staging",
            ACCOUNT_REALM_MODE: "dual-d1",
            DEMO_AUTH_ENABLED: "true",
            DEMO_WRITE_ENABLED: "true",
          },
        },
        {
          name: "bot",
          modules: true,
          script: botScript,
          compatibilityDate: "2026-11-02",
          bindings: {
            TELEGRAM_BOT_TOKEN: "123:synthetic",
            TELEGRAM_WEBHOOK_SECRET: "synthetic",
          },
          serviceBindings: {
            IDENTITY: { name: "api", entrypoint: "BotIdentity" },
          },
          outboundService: async (r) => {
            if (r.url.endsWith("/getMe"))
              return Response.json({
                ok: true,
                result: {
                  id: 123,
                  is_bot: true,
                  first_name: "Test",
                  username: "test_bot",
                },
              });
            if (r.url.endsWith("/setMyCommands"))
              return Response.json({ ok: true, result: true });
            const b = await r.json();
            sent.push(b.text);
            return Response.json({
              ok: true,
              result: {
                message_id: ++n,
                date: 1,
                chat: { id: 871331604, type: "private" },
                text: b.text,
              },
            });
          },
        },
      ],
    })
  );
  t.after(() => mf.dispose());
  const real = await mf.getD1Database("DB", "api"),
    demo = await mf.getD1Database("DEMO_DB", "api");
  for (const db of [real, demo]) await migrateDatabase(db);
  await demo.prepare("UPDATE database_metadata SET realm='demo'").run();
  await populateLegacyOwner(real);
  await demo
    .prepare(
      "INSERT INTO users(id,display_name,status,role) VALUES('demo-owner-01','Pemilik Demo','active','owner')"
    )
    .run();
  const bot = await mf.getWorker("bot");
  let id = 0;
  const command = (text) =>
    bot.fetch("https://bot/", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": "synthetic" },
      body: JSON.stringify({
        update_id: ++id,
        message: {
          message_id: id,
          date: 1,
          from: { id: 871331604, is_bot: false, first_name: "Legacy" },
          chat: { id: 871331604, type: "private" },
          text,
          entities: [
            {
              type: "bot_command",
              offset: 0,
              length: text.split(" ")[0].length,
            },
          ],
        },
      }),
    });
  assert.equal((await command("/me")).status, 200);
  assert.match(sent.at(-1), /Role: admin/);
  assert.equal((await command("/help")).status, 200);
  assert.equal((await command("/pending")).status, 200);
  assert.equal(
    (await real.prepare("SELECT count(*) n FROM first_owner_bootstrap").first())
      .n,
    0
  );
  assert.equal((await command("/demo_login demo-owner-01")).status, 200);
  assert.equal((await command("/me")).status, 200);
  assert.match(sent.at(-1), /Role: Owner/);
  assert.equal(
    (
      await real
        .prepare("SELECT role FROM users WHERE id='tg-871331604'")
        .first()
    ).role,
    "admin"
  );
  assert.equal((await command("/demo_logout")).status, 200);
  const env = {
    DB: real,
    DEMO_DB: demo,
    APP_ENV: "local",
    ID_TELEGRAM_OWNER_PERTAMA: legacyOwner.telegramUserId,
  };
  const session = await issueSession(real, {
    id: "tg-871331604",
    status: "active",
    role: "admin",
  });
  const app = createApp(),
    profile = () =>
      app.request(
        "https://api/auth/me",
        { headers: { Authorization: "Bearer " + session.token } },
        env
      );
  assert.equal((await (await profile()).json()).account.role, "admin");
  const run = (sql, _write = false) =>
    real.batch(sqlStatements(sql).map((s) => real.prepare(s)));
  const a = generateKeyPairSync("ed25519"),
    b = generateKeyPairSync("ed25519"),
    config = readConfig("local"),
    policy = {
      version: 1,
      localClientId: "123",
      approvers: {
        a: a.publicKey.export({ format: "pem", type: "spki" }),
        b: b.publicKey.export({ format: "pem", type: "spki" }),
      },
    };
  const now = Date.now(),
    plan = await makePlan({
      run,
      target: "local",
      userId: "tg-871331604",
      config,
      policy,
      now,
    });
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }),
    header = Buffer.from(
      JSON.stringify({ alg: "RS256", kid: "native" })
    ).toString("base64url"),
    body = Buffer.from(
      JSON.stringify({
        id: "871331604",
        iss: "https://oauth.telegram.org",
        aud: "123",
        nonce: "b".repeat(64),
        iat: Math.floor(now / 1000),
        exp: Math.floor(now / 1000) + 600,
      })
    ).toString("base64url");
  const identityProof = Buffer.from(
      JSON.stringify({
        idToken:
          header +
          "." +
          body +
          "." +
          sign(
            "RSA-SHA256",
            Buffer.from(header + "." + body),
            rsa.privateKey
          ).toString("base64url"),
      })
    ),
    backup = Buffer.from("native backup fingerprint"),
    freeze = Buffer.from(
      JSON.stringify({
        accountId: "local",
        databaseId: plan.database.id,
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
        "Two independently approved break-glass recovery of the known legacy Admin.",
      now,
    }),
    authorization = {
      payload,
      signatures: [
        [a, "a"],
        [b, "b"],
      ].map(([k, keyId]) => ({
        keyId,
        signature: sign(
          null,
          Buffer.from(stable(payload)),
          k.privateKey
        ).toString("base64"),
      })),
    };
  const options = {
    target: "local",
    mode: "apply",
    confirm: "recover-owner:sales-visit-dev",
    config,
    policy,
    run,
    plan,
    authorization,
    identityProof,
    backup,
    freeze,
    now,
    jwks: {
      keys: [
        {
          ...rsa.publicKey.export({ format: "jwk" }),
          kid: "native",
          alg: "RS256",
          use: "sig",
        },
      ],
    },
  };
  assert.equal(
    (
      await recoverOwner({
        ...options,
        mode: "arm",
        confirm: "arm-owner:sales-visit-dev",
      })
    ).status,
    "armed"
  );
  assert.equal((await recoverOwner(options)).status, "verified");
  assert.equal(
    (await (await profile()).json()).account.role,
    "owner",
    "same session gets live newly authorized role"
  );
  assert.equal((await command("/me")).status, 200);
  assert.match(sent.at(-1), /Role: Owner/);
  assert.equal((await command("/help")).status, 200);
  assert.equal(
    (
      await demo
        .prepare("SELECT role FROM users WHERE id='demo-owner-01'")
        .first()
    ).role,
    "owner"
  );
  assert.equal(
    (
      await demo
        .prepare("SELECT count(*) n FROM owner_recovery_receipt")
        .first()
    ).n,
    0
  );
  await real
    .prepare(
      "INSERT INTO users(id,status,role) VALUES('second-owner','active','owner')"
    )
    .run();
  await real
    .prepare(
      "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES('second-owner','999')"
    )
    .run();
  await real
    .prepare("UPDATE users SET role='admin' WHERE id='tg-871331604'")
    .run();
  assert.equal((await command("/me")).status, 200);
  assert.match(sent.at(-1), /Role: admin/);
  assert.equal(
    (await (await profile()).json()).account.role,
    "admin",
    "same session loses Owner authority on demotion"
  );
  await assert.rejects(() => recoverOwner(options), /recovery_state_invalid/);
  assert.equal(
    (
      await real
        .prepare("SELECT role FROM users WHERE id='tg-871331604'")
        .first()
    ).role,
    "admin",
    "receipt permanently prevents re-promotion"
  );
});
