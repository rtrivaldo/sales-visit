import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";

import {
  IdentityOperations,
  FirstOwnerBootstrapError,
} from "../src/identity.ts";
import { createApp } from "../src/index.ts";
import { dualD1 } from "./helpers/dual-d1.mjs";
import { legacyOwner, populateLegacyOwner } from "./helpers/legacy-owner.mjs";
const bundled = await build({
  entryPoints: [
    fileURLToPath(new URL("../src/bot-service.ts", import.meta.url)),
  ],
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  target: "es2022",
});
const { botService } = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundled.outputFiles[0].text).toString("base64")
);
async function fixture(t) {
  const f = await dualD1(t);
  await populateLegacyOwner(f.real);
  f.env.ID_TELEGRAM_OWNER_PERTAMA = legacyOwner.telegramUserId;
  return f;
}
test("P0 deploys safely on the incident 0022 schema before recovery migration", async (t) => {
  const { real, env } = await dualD1(t, { through: "0022" });
  await populateLegacyOwner(real);
  env.ID_TELEGRAM_OWNER_PERTAMA = legacyOwner.telegramUserId;
  assert.equal(
    (
      await real
        .prepare(
          "SELECT count(*) n FROM sqlite_master WHERE name='owner_recovery_receipt'"
        )
        .first()
    ).n,
    0
  );
  const result = await new IdentityOperations(real, env).me(legacyOwner);
  assert.equal(result.ok, true);
  assert.equal(result.data.role, "admin");
  assert.equal(
    (await real.prepare("SELECT count(*) n FROM first_owner_bootstrap").first())
      .n,
    0
  );
});
test("incident regression: missing receipts/history allows verified existing Admin access, not Owner authority or fabricated history", async (t) => {
  const { real, env } = await fixture(t),
    identity = new IdentityOperations(real, env);
  const logs = [];
  t.mock.method(console, "error", (line) => logs.push(JSON.parse(line)));
  for (const invoke of [
    () => identity.me(legacyOwner),
    () => identity.register(legacyOwner),
    () => botService(env).me(legacyOwner),
  ]) {
    const result = await invoke();
    assert.equal(result.ok, true);
    assert.equal(result.data.id, "tg-871331604");
    assert.equal(result.data.role, "admin");
    assert.equal(result.data.status, "active");
  }
  assert.equal((await botService(env).pending(legacyOwner)).ok, true);
  assert.equal(
    (
      await identity.setRole(legacyOwner, {
        telegramUserId: "900",
        role: "owner",
      })
    ).ok,
    false
  );
  for (const table of [
    "first_admin_bootstrap",
    "first_owner_bootstrap",
    "owner_recovery_receipt",
  ])
    assert.equal(
      (await real.prepare(`SELECT count(*) n FROM ${table}`).first()).n,
      0
    );
  assert.equal(
    (
      await real
        .prepare(
          "SELECT count(*) n FROM access_audit WHERE target_user_id='tg-871331604'"
        )
        .first()
    ).n,
    0
  );
  assert.ok(
    logs.some(
      (l) =>
        l.classification === "legacy_bootstrap_conflict" && l.handled === true
    )
  );
  assert.doesNotMatch(
    JSON.stringify(logs),
    /871331604|Legacy Admin|first_name/
  );
});
test("verified OIDC login and existing session restore remain Admin until separately authorized recovery", async (t) => {
  const { real, env } = await fixture(t);
  Object.assign(env, {
    TELEGRAM_CLIENT_ID: "123",
    AUTH_IP_LIMITER: { limit: async () => ({ success: true }) },
    AUTH_GLOBAL_LIMITER: { limit: async () => ({ success: true }) },
  });
  const { privateKey, publicKey } = await generateKeyPair("RS256"),
    keys = createLocalJWKSet({
      keys: [
        {
          ...(await exportJWK(publicKey)),
          kid: "local",
          alg: "RS256",
          use: "sig",
        },
      ],
    });
  const app = createApp(undefined, keys),
    post = (path, body) =>
      app.request(
        "https://api.test" + path,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "CF-Connecting-IP": "192.0.2.1",
          },
          body: JSON.stringify(body),
        },
        env
      );
  const challenge = await (await post("/auth/challenge", {})).json();
  const idToken = await new SignJWT({
    id: legacyOwner.telegramUserId,
    nonce: challenge.nonce,
  })
    .setProtectedHeader({ alg: "RS256", kid: "local" })
    .setIssuer("https://oauth.telegram.org")
    .setAudience("123")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
  const response = await post("/auth/telegram", {
    idToken,
    challenge: challenge.challenge,
  });
  assert.equal(response.status, 200);
  const session = await response.json();
  assert.equal(session.account.role, "admin");
  const me = await app.request(
    "https://api.test/auth/me",
    { headers: { Authorization: "Bearer " + session.token } },
    env
  );
  assert.equal(me.status, 200);
  assert.equal((await me.json()).account.role, "admin");
  assert.equal(
    (await post("/auth/telegram", { idToken, challenge: challenge.challenge }))
      .status,
    401,
    "replay is still denied"
  );
  assert.equal(
    (await real.prepare("SELECT count(*) n FROM first_owner_bootstrap").first())
      .n,
    0
  );
});
test("pending/disabled/rejected targets, malformed config and unsafe evidence still fail closed", async (t) => {
  for (const status of ["pending", "disabled", "rejected"])
    await t.test(status, async (sub) => {
      const { real, env } = await fixture(sub);
      await real
        .prepare("UPDATE users SET status=? WHERE id='tg-871331604'")
        .bind(status)
        .run();
      await assert.rejects(
        () => new IdentityOperations(real, env).me(legacyOwner),
        FirstOwnerBootstrapError
      );
      assert.equal(
        (
          await real
            .prepare("SELECT role FROM users WHERE id='tg-871331604'")
            .first()
        ).role,
        "admin"
      );
    });
  const { real, env } = await fixture(t);
  await assert.rejects(
    () =>
      new IdentityOperations(real, {
        ...env,
        ID_TELEGRAM_OWNER_PERTAMA: "bad",
      }).me(legacyOwner),
    FirstOwnerBootstrapError
  );
  await real
    .prepare(
      "INSERT INTO first_admin_bootstrap(singleton,user_id,telegram_user_id) VALUES(1,'admin-0','900')"
    )
    .run();
  await assert.rejects(
    () => new IdentityOperations(real, env).me(legacyOwner),
    /Unsafe original bootstrap evidence/
  );
});
test("demo-owned/mixed identities and infrastructure failures are never converted into normal real Admin authentication", async (t) => {
  const { real, env } = await fixture(t);
  await real
    .prepare("INSERT INTO demo_user_ownership(user_id) VALUES('tg-871331604')")
    .run();
  await assert.rejects(
    () => new IdentityOperations(real, env).me(legacyOwner),
    FirstOwnerBootstrapError
  );
  const broken = {
    prepare() {
      throw new Error("D1_ERROR: synthetic schema failure");
    },
  };
  await assert.rejects(
    () => new IdentityOperations(broken, env).me(legacyOwner),
    /D1_ERROR/
  );
  assert.equal(
    (await botService(env).me({ telegramUserId: "unverified" })).ok,
    false
  );
});
