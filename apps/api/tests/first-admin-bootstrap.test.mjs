import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { getPlatformProxy } from "wrangler";

import { sqlStatements } from "../../../scripts/demo-refresh-preflight.mjs";
import { createApp } from "../src/index.ts";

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

const owner = { telegramUserId: "871331604" };

test("one-time first Admin initialization through verified Web and trusted Bot adapters", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "first-admin-"));
  const proxy = await getPlatformProxy({
    configPath: fileURLToPath(new URL("../wrangler.jsonc", import.meta.url)),
    persist: { path: dir },
  });
  t.after(async () => {
    await proxy.dispose();
    rmSync(dir, { recursive: true, force: true });
  });
  const env = {
    ...proxy.env,
    TELEGRAM_CLIENT_ID: "123456",
    ID_TELEGRAM_OWNER_PERTAMA: owner.telegramUserId,
    AUTH_IP_LIMITER: { limit: async () => ({ success: true }) },
    AUTH_GLOBAL_LIMITER: { limit: async () => ({ success: true }) },
  };
  const db = env.DB;
  const migrations = new URL(
    "../../../packages/db/migrations/",
    import.meta.url
  );
  for (const file of readdirSync(migrations)
    .filter((f) => f.endsWith(".sql"))
    .toSorted()) {
    const statements = sqlStatements(
      readFileSync(new URL(file, migrations), "utf8").replace(/^\s*--.*$/gm, "")
    )
      .map((s) => s.trim())
      .filter(Boolean);
    await db.batch(statements.map((sql) => db.prepare(sql)));
  }
  const reset = async () => {
    // Only the disposable local D1 instance obtained above, never a CLI target.
    await db.batch(
      [
        "web_sessions",
        "web_login_challenges",
        "first_owner_bootstrap",
        "first_admin_bootstrap",
        "demo_user_ownership",
        "access_audit",
        "telegram_identities",
        "users",
      ].map((table) => db.prepare(`DELETE FROM ${table}`))
    );
  };
  const count = async (table) =>
    (await db.prepare(`SELECT count(*) AS n FROM ${table}`).first()).n;
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const keys = createLocalJWKSet({
    keys: [
      {
        ...(await exportJWK(publicKey)),
        kid: "test",
        alg: "RS256",
        use: "sig",
      },
    ],
  });
  const app = createApp(undefined, keys);
  const post = (path, body) =>
    app.request(
      `https://api.example${path}`,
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
  const login = async (id = owner.telegramUserId) => {
    const challenge = await (await post("/auth/challenge", {})).json();
    const token = await new SignJWT({ id, nonce: challenge.nonce })
      .setProtectedHeader({ alg: "RS256", kid: "test" })
      .setIssuer("https://oauth.telegram.org")
      .setAudience(env.TELEGRAM_CLIENT_ID)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
    return post("/auth/telegram", {
      idToken: token,
      challenge: challenge.challenge,
    });
  };
  const assertSingleton = async () => {
    assert.equal(await count("users"), 1);
    assert.equal(await count("telegram_identities"), 1);
    assert.equal(await count("first_owner_bootstrap"), 1);
    assert.equal(await count("first_admin_bootstrap"), 0);
    assert.equal(await count("access_audit"), 1);
    assert.equal(
      (await db.prepare("PRAGMA foreign_key_check").all()).results.length,
      0
    );
  };

  await t.test(
    "Web-first login creates active real Admin; Bot sees the same account and permissions",
    async () => {
      const response = await login();
      assert.equal(response.status, 200);
      const session = await response.json();
      assert.equal(session.account.role, "owner");
      assert.equal(session.account.demo, undefined);
      const bot = botService(env);
      const account = await bot.me(owner);
      assert.equal(account.data.id, session.account.id);
      assert.equal(account.data.status, "active");
      assert.equal(account.data.telegramUserId, owner.telegramUserId);
      assert.equal((await bot.pending(owner)).ok, true);
      assert.equal((await bot.register(owner)).data.id, session.account.id);
      assert.equal((await login()).status, 200);
      await assertSingleton();
    }
  );
  await t.test(
    "Bot-first bootstrap and concurrent Web/Bot logins are idempotent",
    async () => {
      await reset();
      const bot = botService(env);
      const results = await Promise.all(
        Array.from({ length: 5 }, () => bot.register(owner))
      );
      assert.equal(new Set(results.map((r) => r.data.id)).size, 1);
      const responses = await Promise.all([login(), login(), login()]);
      assert.ok(responses.every((r) => r.status === 200));
      const sessions = await Promise.all(responses.map((r) => r.json()));
      assert.ok(sessions.every((s) => s.account.id === results[0].data.id));
      await assertSingleton();
    }
  );
  await t.test(
    "browser-supplied numeric ID and unsigned proof cannot initialize Admin",
    async () => {
      await reset();
      assert.equal(
        (await post("/auth/telegram", { telegramUserId: owner.telegramUserId }))
          .status,
        400
      );
      assert.equal(
        (
          await post("/auth/telegram", {
            idToken: "forged",
            challenge: "a".repeat(64),
          })
        ).status,
        401
      );
      assert.equal((await login("999999")).status, 401);
      assert.equal(await count("users"), 0);
      const other = await botService(env).register({
        telegramUserId: "999999",
      });
      assert.equal(other.data.status, "pending");
      assert.equal(other.data.role, null);
      assert.equal(await count("first_admin_bootstrap"), 0);
    }
  );
  await t.test("pre-existing identity is never silently promoted", async () => {
    await reset();
    await botService({ ...env, ID_TELEGRAM_OWNER_PERTAMA: "" }).register(owner);
    await assert.rejects(botService(env).me(owner), /bootstrap conflict/);
    assert.equal((await login()).status, 503);
    const account = await db.prepare("SELECT status, role FROM users").first();
    assert.deepEqual(account, { status: "pending", role: null });
    assert.equal(await count("first_admin_bootstrap"), 0);
  });
  await t.test(
    "existing real Admin closes initialization without a second privileged account",
    async () => {
      await reset();
      await db.batch([
        db.prepare(
          "INSERT INTO users(id,status,role) VALUES('existing','active','admin')"
        ),
        db.prepare(
          "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES('existing','999999')"
        ),
        // Even stale/mixed legacy metadata cannot hide a real Telegram Admin.
        db.prepare(
          "INSERT INTO demo_user_ownership(user_id) VALUES('existing')"
        ),
      ]);
      assert.equal((await login()).status, 401);
      const registered = await botService(env).register(owner);
      assert.equal(registered.data.status, "pending");
      assert.equal(registered.data.role, null);
      assert.equal(await count("first_admin_bootstrap"), 0);
    }
  );
  await t.test(
    "receipt prevents re-promotion after role/status changes",
    async () => {
      await reset();
      await botService(env).register(owner);
      await assert.rejects(
        db.prepare("UPDATE users SET status='disabled'").run(),
        /last_active_owner/
      );
      const second = { telegramUserId: "999991" };
      await botService(env).register(second);
      assert.equal(
        (
          await botService(env).approve(owner, {
            telegramUserId: second.telegramUserId,
            role: "owner",
          })
        ).ok,
        true
      );
      assert.equal(
        (
          await botService(env).disable(second, {
            telegramUserId: owner.telegramUserId,
          })
        ).ok,
        true
      );
      assert.equal((await botService(env).me(owner)).data.status, "disabled");
      assert.equal((await login()).status, 401);
      assert.equal(
        (
          await db
            .prepare(
              "SELECT status FROM users WHERE id=(SELECT user_id FROM first_owner_bootstrap)"
            )
            .first()
        ).status,
        "disabled"
      );
      assert.equal(await count("first_owner_bootstrap"), 1);
      assert.equal(await count("users"), 2);
      assert.deepEqual(
        (await db.prepare("PRAGMA foreign_key_check").all()).results,
        []
      );
    }
  );
  await t.test(
    "independently owned demo Admin does not block the first real Admin",
    async () => {
      await reset();
      await db.batch([
        db.prepare(
          "INSERT INTO users(id,display_name,status,role) VALUES('sandbox','Akun contoh','active','admin')"
        ),
        db.prepare(
          "INSERT INTO demo_user_ownership(user_id) VALUES('sandbox')"
        ),
      ]);
      const result = await botService(env).register(owner);
      assert.equal(result.data.role, "owner");
      assert.notEqual(result.data.id, "sandbox");
      assert.equal(await count("users"), 2);
      assert.equal(await count("telegram_identities"), 1);
      assert.equal(await count("first_owner_bootstrap"), 1);
      assert.equal(
        (
          await db
            .prepare(
              "SELECT count(*) AS n FROM telegram_identities WHERE user_id='sandbox'"
            )
            .first()
        ).n,
        0
      );
    }
  );
  await t.test(
    "changing the configured initial ID cannot create another Owner after initialization",
    async () => {
      await reset();
      await botService(env).register(owner);
      const changed = botService({
        ...env,
        ID_TELEGRAM_OWNER_PERTAMA: "999992",
      });
      const account = await changed.register({ telegramUserId: "999992" });
      assert.equal(account.data.status, "pending");
      assert.equal(account.data.role, null);
      assert.equal(
        (
          await db
            .prepare(
              "SELECT count(*) AS n FROM users WHERE role='owner' AND status='active'"
            )
            .first()
        ).n,
        1
      );
      assert.equal(
        (
          await db
            .prepare("SELECT telegram_user_id FROM first_owner_bootstrap")
            .first()
        ).telegram_user_id,
        owner.telegramUserId
      );
    }
  );
  await t.test("malformed bootstrap configuration fails closed", async () => {
    await reset();
    await assert.rejects(
      botService({ ...env, ID_TELEGRAM_OWNER_PERTAMA: "0871331604" }).register(
        owner
      ),
      /Invalid ID_TELEGRAM/
    );
    assert.equal(await count("users"), 0);
  });
});
