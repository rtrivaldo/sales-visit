import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

import { sqlStatements } from "../../../scripts/demo-refresh-preflight.mjs";

async function events(worker) {
  return (await worker.fetch("https://test/_test_diagnostics")).json();
}
async function bundle(contents) {
  return (
    await build({
      stdin: {
        contents,
        resolveDir: fileURLToPath(new URL("../../bot/src/", import.meta.url)),
      },
      bundle: true,
      write: false,
      format: "esm",
      platform: "browser",
      target: "es2022",
      external: ["cloudflare:workers"],
    })
  ).outputFiles[0].text;
}
const helper = await bundle(
  `export {initializeBot} from './diagnostics.ts';export {installCommands} from './commands.ts';`
);
const { initializeBot, installCommands } = await import(
  "data:text/javascript;base64," + Buffer.from(helper).toString("base64")
);
const collector = `const events=[]; console.error=(value)=>{try{events.push(JSON.parse(value));}catch{events.push({unsafe:true});}};`;
const botScript = await bundle(
  `import worker from './index.ts';${collector} export default {fetch(request,env){if(new URL(request.url).pathname==='/_test_diagnostics')return Response.json(events.splice(0));return worker.fetch(request,env);}};`
);
const apiScript = await bundle(
  `import worker,{BotIdentity} from '../../api/src/worker.ts';export {BotIdentity};${collector} export default {fetch(request,env,ctx){if(new URL(request.url).pathname==='/_test_diagnostics')return Response.json(events.splice(0));return worker.fetch(request,env,ctx);}};`
);

test("initialization has its own abort deadline, which grammY webhook processing timeout does not cover", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let signal,
    settled = false;
  const promise = initializeBot({
    init: async (s) => {
      signal = s;
      await new Promise((_, reject) =>
        s.addEventListener("abort", () => reject(s.reason), { once: true })
      );
    },
  });
  promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    }
  );
  t.mock.timers.tick(7999);
  await Promise.resolve();
  assert.equal(settled, false);
  assert.equal(signal.aborted, false);
  t.mock.timers.tick(1);
  await assert.rejects(promise, (e) => e.name === "TimeoutError");
  assert.equal(signal.aborted, true);
  await initializeBot({ init: async (s) => assert.equal(s.aborted, false) });
});

test("real Worker webhook/RPC diagnoses getMe, delivery, menu, bootstrap and D1 failures; every command dispatches in all four roles/realms", async (t) => {
  let mode = "ok",
    getMeCalls = 0,
    messageId = 0;
  const menus = [],
    replies = [];
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: "api",
          modules: true,
          compatibilityDate: "2026-11-02",
          script: apiScript,
          bindings: {
            APP_ENV: "staging",
            DEMO_AUTH_ENABLED: "true",
            DEMO_WRITE_ENABLED: "true",
            ACCOUNT_REALM_MODE: "dual-d1",
            ID_TELEGRAM_OWNER_PERTAMA: "871331604",
          },
          d1Databases: { DB: "runtime-real", DEMO_DB: "runtime-demo" },
        },
        {
          name: "bot",
          modules: true,
          compatibilityDate: "2026-11-02",
          script: botScript,
          bindings: {
            TELEGRAM_BOT_TOKEN: "123:PRIVATE_TOKEN",
            TELEGRAM_WEBHOOK_SECRET: "PRIVATE_SECRET",
          },
          serviceBindings: {
            IDENTITY: { name: "api", entrypoint: "BotIdentity" },
          },
          outboundService: async (request) => {
            if (request.url.endsWith("/getMe")) {
              getMeCalls++;
              return mode === "getMe"
                ? Response.json(
                    {
                      ok: false,
                      error_code: 401,
                      description:
                        "PRIVATE_BODY PRIVATE_PERSON https://api.telegram.org/bot123:PRIVATE_TOKEN/getMe",
                    },
                    { status: 401 }
                  )
                : Response.json({
                    ok: true,
                    result: {
                      id: 123,
                      is_bot: true,
                      first_name: "Test",
                      username: "test_bot",
                    },
                  });
            }
            if (request.url.endsWith("/setMyCommands")) {
              menus.push(await request.json());
              return mode === "menu"
                ? Response.json(
                    { ok: false, error_code: 400, description: "PRIVATE_BODY" },
                    { status: 400 }
                  )
                : Response.json({ ok: true, result: true });
            }
            if (mode === "delivery")
              return Response.json(
                {
                  ok: false,
                  error_code: 403,
                  description: "PRIVATE_PERSON PRIVATE_SECRET",
                },
                { status: 403 }
              );
            if (request.url.endsWith("/answerCallbackQuery"))
              return Response.json({ ok: true, result: true });
            const payload = request.headers
              .get("content-type")
              ?.includes("application/json")
              ? await request.json()
              : {};
            replies.push(payload.text ?? "");
            return Response.json({
              ok: true,
              result: {
                message_id: ++messageId,
                date: 1,
                chat: { id: payload.chat_id ?? 900, type: "private" },
                text: payload.text ?? "",
              },
            });
          },
        },
      ],
    })
  );
  t.after(() => mf.dispose());
  const bot = await mf.getWorker("bot"),
    api = await mf.getWorker("api");
  let updateId = 0;
  async function post(text, actor = 871331604, id = ++updateId) {
    return bot.fetch("https://test/", {
      method: "POST",
      headers: { "X-Telegram-Bot-Api-Secret-Token": "PRIVATE_SECRET" },
      body: JSON.stringify({
        update_id: id,
        message: {
          message_id: id + 1,
          date: 1,
          from: { id: actor, is_bot: false, first_name: "PRIVATE_PERSON" },
          chat: { id: actor, type: "private" },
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
  }
  const health = await bot.fetch("https://test/health");
  assert.equal(health.status, 200);
  assert.equal(
    (await bot.fetch("https://test/", { method: "POST", body: "PRIVATE_BODY" }))
      .status,
    401
  );
  assert.equal(getMeCalls, 0);
  assert.equal(
    (
      await bot.fetch("https://test/", {
        method: "POST",
        headers: { "X-Telegram-Bot-Api-Secret-Token": "PRIVATE_SECRET" },
        body: "PRIVATE_BODY",
      })
    ).status,
    400
  );
  assert.equal(getMeCalls, 0);
  const parsing = await events(bot);
  assert.equal(parsing.at(-1).stage, "request_parsing");
  assert.equal(parsing.at(-1).httpStatus, 400);
  mode = "getMe";
  const retryId = ++updateId;
  assert.equal((await post("/me", 871331604, retryId)).status, 500);
  const initialization = await events(bot);
  assert.equal(initialization.at(-1).stage, "bot_initialization");
  assert.equal(initialization.at(-1).operation, "getMe");
  assert.equal(initialization.at(-1).telegramErrorCode, 401);
  assert.equal(initialization.at(-1).updateId, retryId);
  assert.deepEqual(await events(api), []);
  mode = "ok";
  const real = await mf.getD1Database("DB", "api"),
    demo = await mf.getD1Database("DEMO_DB", "api");
  const dir = new URL("../../../packages/db/migrations/", import.meta.url);
  for (const database of [real, demo])
    for (const file of readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .toSorted())
      await database.batch(
        sqlStatements(readFileSync(new URL(file, dir), "utf8")).map((sql) =>
          database.prepare(sql)
        )
      );
  await demo.prepare("UPDATE database_metadata SET realm='demo'").run();
  await demo.batch(
    sqlStatements(
      readFileSync(new URL("../seeds/demo.sql", import.meta.url), "utf8")
    ).map((sql) => demo.prepare(sql))
  );
  await real
    .prepare(
      "INSERT INTO users(id,status,role) VALUES('original','active','admin')"
    )
    .run();
  await real
    .prepare(
      "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES('original','871331604')"
    )
    .run();
  await real
    .prepare(
      "INSERT INTO first_admin_bootstrap(singleton,user_id,telegram_user_id) VALUES(1,'original','871331604')"
    )
    .run();
  assert.equal(
    (await post("/me", 871331604, retryId)).status,
    200,
    "same pending update succeeds after initialization recovers"
  );
  assert.equal(
    (await real.prepare("SELECT role FROM users WHERE id='original'").first())
      .role,
    "owner"
  );
  assert.equal(
    (await real.prepare("SELECT count(*) n FROM first_owner_bootstrap").first())
      .n,
    1
  );
  for (const [id, role] of [
    [900, "admin"],
    [901, "supervisor"],
    [902, "sales_force"],
  ]) {
    if (role === "sales_force")
      await real
        .prepare("INSERT INTO sales_force(id,name) VALUES('sf','SF')")
        .run();
    await real
      .prepare(
        "INSERT INTO users(id,status,role,sales_force_id) VALUES(?,?,?,?)"
      )
      .bind("u" + id, "active", role, role === "sales_force" ? "sf" : null)
      .run();
    await real
      .prepare(
        "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES(?,?)"
      )
      .bind("u" + id, String(id))
      .run();
  }
  const commands = new Set();
  installCommands(
    {
      use() {},
      on() {},
      callbackQuery() {},
      command(name) {
        commands.add(name);
      },
    },
    {}
  );
  const excluded = new Set(["demo_login", "demo_logout"]);
  for (const [role, actor, persona] of [
    ["owner", 871331604, "demo-owner-01"],
    ["admin", 900, "demo-admin-01"],
    ["supervisor", 901, "demo-supervisor-01"],
    ["sales_force", 902, "demo-sf-01"],
  ]) {
    for (const realm of ["real", "demo"]) {
      if (realm === "demo") {
        assert.equal((await post("/demo_login " + persona, actor)).status, 200);
        assert.match(replies.at(-1), /Demo Mode aktif/);
        assert.equal(
          (
            await demo
              .prepare(
                "SELECT user_id FROM telegram_demo_sessions WHERE telegram_user_id=?"
              )
              .bind(String(actor))
              .first()
          ).user_id,
          persona
        );
      }
      for (const command of commands) {
        if (excluded.has(command)) continue;
        const response = await post("/" + command, actor);
        assert.equal(response.status, 200, `${realm}/${role}/${command}`);
      }
      if (realm === "demo")
        assert.equal((await post("/demo_logout", actor)).status, 200);
    }
  }
  assert.equal((await post("/demo_login demo-owner-01")).status, 200);
  const expiredAt = Date.now() - 3600000;
  await demo
    .prepare(
      "UPDATE telegram_demo_sessions SET created_at=?,expires_at=? WHERE telegram_user_id=?"
    )
    .bind(expiredAt - 3600000, expiredAt, "871331604")
    .run();
  for (const command of ["me", "start", "help", "register"]) {
    assert.equal((await post("/" + command)).status, 200);
    assert.match(replies.at(-1), /Sesi Demo Mode telah berakhir/);
  }
  assert.equal((await post("/demo_logout")).status, 200);
  assert.ok(commands.size > 35);
  assert.ok(menus.some((m) => m.commands.some((c) => c.command === "approve")));
  assert.ok(
    menus.some((m) =>
      m.commands.some((c) => c.command === "buatlaporankunjungan")
    )
  );
  assert.deepEqual(
    await events(bot),
    [],
    "dispatch must not hide unexpected failures behind existing handled fallbacks"
  );
  assert.deepEqual(await events(api), []);
  mode = "menu";
  assert.equal((await post("/help")).status, 200);
  const menu = await events(bot);
  assert.equal(menu.at(-1).stage, "command_menu");
  assert.equal(menu.at(-1).handled, true);
  mode = "delivery";
  assert.equal((await post("/me")).status, 500);
  const delivery = await events(bot);
  assert.equal(delivery.at(-1).stage, "telegram_response");
  assert.equal(delivery.at(-1).telegramErrorCode, 403);
  mode = "ok";
  // Deliberately unsafe evidence in DISPOSABLE LOCAL D1: never auto-promote/repair.
  await real.prepare("DELETE FROM first_owner_bootstrap").run();
  await real
    .prepare("UPDATE first_admin_bootstrap SET telegram_user_id='123'")
    .run();
  assert.equal((await post("/me")).status, 500);
  const bootstrapBot = await events(bot),
    bootstrapApi = await events(api);
  assert.equal(bootstrapBot.at(-1).stage, "service_binding");
  assert.equal(bootstrapBot.at(-1).operation, "me");
  const rpcDiagnostic = bootstrapApi.find(
    (e) => e.stage === "identity_operation"
  );
  assert.ok(rpcDiagnostic.diagnosticId);
  assert.equal(bootstrapBot.at(-1).diagnosticId, rpcDiagnostic.diagnosticId);
  assert.ok(
    bootstrapApi.some(
      (e) =>
        e.stage === "owner_bootstrap" &&
        e.classification === "owner_evidence_unsafe"
    )
  );
  assert.equal(
    (await real.prepare("SELECT role FROM users WHERE id='original'").first())
      .role,
    "owner"
  );
  await real.prepare("DROP TABLE first_owner_bootstrap").run();
  assert.equal((await post("/me")).status, 500);
  const databaseBot = await events(bot),
    databaseApi = await events(api);
  assert.ok(
    databaseApi.some(
      (e) =>
        e.stage === "owner_bootstrap" && e.classification === "database_query"
    )
  );
  for (const event of [
    ...parsing,
    ...initialization,
    ...menu,
    ...delivery,
    ...bootstrapBot,
    ...bootstrapApi,
    ...databaseBot,
    ...databaseApi,
  ]) {
    const text = JSON.stringify(event);
    assert.equal(event.unsafe, undefined);
    assert.doesNotMatch(
      text,
      /PRIVATE_|871331604|https?:|authorization|chat_id/i
    );
  }
});
