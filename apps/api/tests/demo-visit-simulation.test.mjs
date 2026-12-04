import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { visitQuestions } from "@sales-visit/contracts";
import { createDb } from "@sales-visit/db";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

import { visitReport } from "../../../packages/contracts/tests/visit-fixture.mjs";
import { sqlStatements } from "../../../scripts/demo-refresh-preflight.mjs";
import { createApp } from "../src/index.ts";
import { createVisit } from "../src/operations.ts";
import { hashToken } from "../src/web-auth.ts";
import { migrateDatabase } from "./helpers/dual-d1.mjs";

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
const apiScript = await bundle("../src/worker.ts");
const botScript = await bundle("../../bot/src/index.ts");

test("Sales Force demo wizard simulates complete reports with session isolation and zero operational writes", async (t) => {
  const deliveries = [];
  let seq = 0;
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        {
          name: "api",
          modules: true,
          compatibilityDate: "2026-11-02",
          script: apiScript,
          d1Databases: { DB: "real-simulation", DEMO_DB: "simulation" },
          bindings: {
            APP_ENV: "local",
            ACCOUNT_REALM_MODE: "dual-d1",
            DEMO_AUTH_ENABLED: "true",
          },
        },
        {
          name: "bot",
          modules: true,
          compatibilityDate: "2026-11-02",
          script: botScript,
          bindings: {
            TELEGRAM_BOT_TOKEN: "123:synthetic",
            TELEGRAM_WEBHOOK_SECRET: "test",
          },
          serviceBindings: {
            IDENTITY: { name: "api", entrypoint: "BotIdentity" },
          },
          outboundService: async (request) => {
            const method = new URL(request.url).pathname.split("/").at(-1);
            if (method === "getMe")
              return Response.json({
                ok: true,
                result: {
                  id: 123,
                  is_bot: true,
                  first_name: "Test",
                  username: "test_bot",
                },
              });
            const body = await request.json();
            deliveries.push({ method, body });
            if (method !== "sendMessage")
              return Response.json({ ok: true, result: true });
            assert.ok(body.text.length <= 4096);
            return Response.json({
              ok: true,
              result: {
                message_id: ++seq,
                date: 1,
                chat: { id: body.chat_id, type: "private" },
                text: body.text,
              },
            });
          },
        },
        {
          name: "caller",
          modules: true,
          compatibilityDate: "2026-11-02",
          script: `export default {async fetch(r,e){const {actor,input}=await r.json();return Response.json(await e.IDENTITY.visitWizard(actor,input))}}`,
          serviceBindings: {
            IDENTITY: { name: "api", entrypoint: "BotIdentity" },
          },
        },
      ],
    })
  );
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DEMO_DB", "api"),
    realDB = await mf.getD1Database("DB", "api");
  await migrateDatabase(realDB);
  async function execute(sql) {
    await db.batch(
      sqlStatements(sql.replace(/^\s*--.*$/gm, ""))
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => db.prepare(s))
    );
  }
  const migrations = new URL(
    "../../../packages/db/migrations/",
    import.meta.url
  );
  for (const file of readdirSync(migrations)
    .filter((f) => f.endsWith(".sql"))
    .toSorted())
    await execute(readFileSync(new URL(file, migrations), "utf8"));
  await execute("UPDATE database_metadata SET realm='demo'");
  await execute(
    readFileSync(new URL("../seeds/demo.sql", import.meta.url), "utf8")
  );
  await realDB.batch([
    realDB.prepare(
      "INSERT INTO sales_force(id,name) VALUES('real-sf','Real SF')"
    ),
    realDB.prepare(
      "INSERT INTO outlets(id,name,business_id) VALUES('real-outlet','Real Outlet','000REAL')"
    ),
    realDB.prepare(
      "INSERT INTO users(id,display_name,status,role,sales_force_id) VALUES('real','Real SF','active','sales_force','real-sf')"
    ),
    realDB.prepare(
      "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES('real','900')"
    ),
    realDB.prepare(
      "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday) VALUES('real-plan','real-sf','real-outlet',1)"
    ),
  ]);
  await execute(
    "INSERT INTO sales_force(id,name) VALUES('custom-sf','Unlinked demo account association');INSERT INTO users(id,display_name,status,role,sales_force_id) VALUES('custom-demo','Custom demo','active','sales_force','custom-sf');"
  );
  const demoOutlet = await db
    .prepare(
      "SELECT id,name,business_id FROM outlets WHERE demo_only=1 ORDER BY id LIMIT 1"
    )
    .first();
  await execute("UPDATE sales_force SET demo_only=1 WHERE id='custom-sf'");
  await db.batch(
    ["demo-sf-01", "custom-sf"].map((sf) =>
      db
        .prepare(
          "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday,demo_only) VALUES (?,?,?,1,1)"
        )
        .bind(`test-plan-${sf}`, sf, demoOutlet.id)
    )
  );
  const bot = await mf.getWorker("bot");
  const text = () =>
    deliveries.filter((d) => d.method === "sendMessage").at(-1)?.body.text ??
    "";
  const menu = () =>
    deliveries.filter((d) => d.method === "setMyCommands").at(-1)?.body
      .commands;
  const button = (label) => {
    const data = deliveries
      .filter((d) => d.method === "sendMessage")
      .at(-1)
      ?.body.reply_markup?.inline_keyboard.flat()
      .find((b) => b.text === label)?.callback_data;
    assert.ok(data, label);
    assert.ok(data.length <= 64);
    return data;
  };
  async function deliver(update) {
    assert.equal(
      (
        await bot.fetch("https://bot/", {
          method: "POST",
          headers: {
            "X-Telegram-Bot-Api-Secret-Token": "test",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(update),
        })
      ).status,
      200
    );
    return text();
  }
  async function command(value, id = 900) {
    const n = ++seq;
    return deliver({
      update_id: n,
      message: {
        message_id: n,
        date: 1,
        chat: { id, type: "private" },
        from: { id, is_bot: false, first_name: "Test" },
        text: value,
        ...(value.startsWith("/")
          ? {
              entities: [
                {
                  type: "bot_command",
                  offset: 0,
                  length: value.split(" ")[0].length,
                },
              ],
            }
          : {}),
      },
    });
  }
  function callback(data, id = 900) {
    const n = ++seq;
    return {
      update_id: n,
      callback_query: {
        id: String(n),
        from: { id, is_bot: false, first_name: "Test" },
        chat_instance: "test",
        data,
        message: { message_id: n, date: 1, chat: { id, type: "private" } },
      },
    };
  }
  async function rpc(input, id = 900) {
    return (
      await (
        await mf.getWorker("caller")
      ).fetch("https://rpc/", {
        method: "POST",
        body: JSON.stringify({
          actor: { telegramUserId: String(id) },
          input: { messageId: ++seq, ...input },
        }),
      })
    ).json();
  }
  const realDraft = () =>
    realDB
      .prepare("SELECT * FROM telegram_visit_drafts WHERE user_id='real'")
      .first();
  const demoDraft = (id = 900) =>
    db
      .prepare("SELECT * FROM telegram_demo_visit_drafts WHERE user_id=?")
      .bind(String(id))
      .first();
  const protectedTables = (
    await db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT IN ('telegram_demo_sessions','telegram_demo_visit_drafts') ORDER BY name"
      )
      .all()
  ).results.map((r) => r.name);
  const snapshot = async () =>
    Object.fromEntries(
      await Promise.all(
        protectedTables.map(async (name) => [
          name,
          (await db.prepare(`SELECT * FROM "${name}"`).all()).results,
        ])
      )
    );
  const visitCommands = [
    "buatlaporankunjungan",
    "salesvisit",
    "konfirmasi",
    "batal",
  ];
  const hasCommands = () =>
    visitCommands.every((name) => menu().some((c) => c.command === name));
  const noCommands = () =>
    visitCommands.every((name) => !menu().some((c) => c.command === name));
  let frozenReal, baseline;

  await t.test(
    "demo login/help/start expose only SF simulation and keep the real draft isolated",
    async () => {
      await command("/salesvisit");
      await command("000REAL");
      frozenReal = await realDraft();
      baseline = await snapshot();
      await command("/demo_login demo-sf-01");
      assert.ok(hasCommands());
      // Even a previously-started real submission is atomically denied if a
      // demo login wins before its INSERT, not merely at the routing preflight.
      await realDB
        .prepare(
          "UPDATE telegram_visit_drafts SET step='submitting' WHERE user_id='real'"
        )
        .run();
      try {
        await assert.rejects(
          () =>
            createVisit(
              createDb(realDB),
              { salesForceId: "real-sf", submissionChannel: "telegram" },
              frozenReal.submission_key,
              {
                ...visitReport,
                outletId: "real-outlet",
                visitedAt: new Date().toISOString(),
              },
              {
                telegramUserId: "900",
                userId: "real",
                draftKey: frozenReal.submission_key,
              }
            ),
          { status: 401 }
        );
      } finally {
        await realDB
          .prepare(
            "UPDATE telegram_visit_drafts SET step='notes' WHERE user_id='real'"
          )
          .run();
      }
      assert.match(
        menu().find((c) => c.command === "buatlaporankunjungan").description,
        /Simulasi/
      );
      await command("/help");
      for (const name of visitCommands)
        assert.match(text(), new RegExp("/" + name));
      await command("/start");
      assert.match(text(), /simulasi laporan kunjungan/);
      await command("/buatlaporankunjungan");
      assert.match(
        text(),
        /Anda dapat mencoba seluruh proses pembuatan laporan kunjungan/
      );
      const key = (await demoDraft()).submission_key;
      await command("/salesvisit");
      assert.equal((await demoDraft()).submission_key, key);
      assert.match(await command("000REAL"), /tidak ditemukan/);
      assert.equal((await demoDraft()).step, "outlet");
      await command(demoOutlet.business_id);
      assert.match(text(), new RegExp(demoOutlet.name));
      assert.match(button("Minggu 2"), /^dv:/);
      assert.deepEqual(await realDraft(), frozenReal);
      assert.deepEqual(await snapshot(), baseline);
    }
  );
  let confirmation;
  await t.test(
    "all shared questions, validation, inline choices and repeated confirmations produce only a simulation receipt",
    async () => {
      const week = button("Minggu 2");
      await deliver(callback(week));
      const afterWeek = await demoDraft();
      await deliver(callback(week));
      assert.match(text(), /tombol lama/);
      assert.equal((await demoDraft()).revision, afterWeek.revision);
      for (const invalid of ["-1", "1,5", "Rp abc", "9007199254740992"]) {
        await command(invalid);
        assert.match(text(), /tidak valid/);
        assert.equal((await demoDraft()).revision, afterWeek.revision);
      }
      await command("Rp 0");
      for (const [field] of visitQuestions.slice(2, 11)) {
        assert.ok(field);
        await command("0");
      }
      await deliver(callback(button("Ya")));
      await deliver(callback(button("Tidak")));
      await deliver(callback(button("Ya")));
      await command("Rp 1.234.000");
      assert.equal((await demoDraft()).step, "stockChoice");
      await command("Lewati");
      assert.equal((await demoDraft()).step, "review");
      assert.match(text(), /KONFIRMASI SIMULASI/);
      confirmation = callback(button("Konfirmasi Simulasi"));
      await Promise.all([deliver(confirmation), deliver(confirmation)]);
      assert.match(
        text(),
        /✅ Simulasi laporan kunjungan berhasil\.\n\nLaporan ini merupakan simulasi dalam Demo Mode dan tidak disimpan sebagai data operasional\./
      );
      for (const label of [
        "Saldo Digipos: Rp 0",
        "Perdana SA",
        "VF Data",
        "VF Voice",
        "CVM: Ya",
        "Voice: Tidak",
        "Digital: Ya",
        "Total Belanja: Rp 1.234.000",
        "Minggu ke-2",
      ])
        assert.ok(text().includes(label), label);
      assert.doesNotMatch(text(), /Kunjungan berhasil disimpan|ID: visit-/);
      assert.equal((await demoDraft()).step, "submitted");
      const revision = (await demoDraft()).revision;
      await deliver(confirmation);
      assert.equal((await demoDraft()).revision, revision);
      const result = await rpc({ action: "confirm", demo: true });
      assert.equal(result.data.draft.simulation, true);
      assert.equal(result.data.draft.visitId, null);
      assert.deepEqual(await snapshot(), baseline);
    }
  );
  await t.test(
    "switches rotate session generations, clear drafts and refresh menus without advertising simulation to monitors",
    async () => {
      const previous = await demoDraft();
      await command("/demo_login missing");
      assert.deepEqual(await demoDraft(), previous);
      assert.ok(hasCommands());
      for (const selected of ["demo-admin-01", "demo-supervisor-01"]) {
        await command("/demo_login " + selected);
        assert.ok(noCommands());
        assert.equal(await demoDraft(), null);
        for (const name of visitCommands)
          assert.match(await command("/" + name), /Akses ditolak/);
      }
      await command("/demo_login demo-sf-02");
      assert.ok(hasCommands());
      await command("/salesvisit");
      const current = (await demoDraft()).submission_key;
      await deliver(confirmation);
      assert.match(text(), /tombol lama/);
      assert.equal((await demoDraft()).submission_key, current);
      assert.equal((await demoDraft()).step, "outlet");
      // Re-login to the SAME persona is a new session as well.
      await command("/demo_login demo-sf-02");
      assert.equal(await demoDraft(), null);
      await command("/salesvisit");
      assert.notEqual((await demoDraft()).submission_key, current);
      await command("/batal");
      assert.equal((await demoDraft()).step, "cancelled");
      await command("/salesvisit");
      await deliver(callback(button("Batalkan")));
      assert.equal((await demoDraft()).step, "cancelled");
      await command("/demo_login demo-sf-01", 901);
      await command("/salesvisit", 901);
      const other = await demoDraft(901);
      assert.ok(other);
      await deliver(callback(confirmation.callback_query.data, 901));
      assert.equal((await demoDraft(901)).submission_key, other.submission_key);
      assert.equal((await demoDraft(901)).step, "outlet");
      await command("/demo_logout");
      assert.equal(await demoDraft(), null);
      assert.ok(hasCommands());
      assert.equal(
        menu().find((c) => c.command === "buatlaporankunjungan").description,
        "Membuat laporan kunjungan outlet"
      );
      await deliver(confirmation);
      assert.match(text(), /Sesi simulasi telah berakhir/);
      assert.deepEqual(await realDraft(), frozenReal);
      assert.deepEqual(await snapshot(), baseline);
    }
  );
  await t.test(
    "expired/invalidated sessions cannot submit or fall through to paused real reports",
    async () => {
      await command("/demo_login demo-sf-01");
      await command("/salesvisit");
      const row = await demoDraft();
      const expired = Date.now() - 1;
      await db
        .prepare(
          "UPDATE telegram_demo_sessions SET created_at=?,expires_at=? WHERE telegram_user_id='900'"
        )
        .bind(expired - 3600000, expired)
        .run();
      assert.match(
        await command("/konfirmasi"),
        /Sesi simulasi telah berakhir/
      );
      assert.equal(await demoDraft(), null);
      assert.match(await command("0"), /Sesi simulasi telah berakhir/);
      assert.equal(
        (
          await rpc({
            action: "confirm",
            demo: true,
            draftKey: row.submission_key,
            revision: row.revision,
          })
        ).code,
        "demo_expired"
      );
      assert.deepEqual(await realDraft(), frozenReal);
      assert.deepEqual(await snapshot(), baseline);
      await command("/demo_login demo-sf-01");
      await command("/salesvisit");
      await db
        .prepare("UPDATE users SET status='disabled' WHERE id='demo-sf-01'")
        .run();
      assert.equal((await rpc({ action: "start" })).code, "demo_expired");
      await db
        .prepare("UPDATE users SET status='active' WHERE id='demo-sf-01'")
        .run();
      assert.deepEqual(await snapshot(), baseline);
    }
  );
  await t.test(
    "explicit logout restores real reporting; persisted Telegram reports remain visible in Web",
    async () => {
      await command("/demo_logout");
      await command("/salesvisit");
      assert.equal(
        (await realDraft()).submission_key,
        frozenReal.submission_key
      );
      for (const [, , kind] of visitQuestions)
        await command(
          kind === "boolean" ? "Tidak" : kind === "week" ? "1" : "0"
        );
      assert.equal((await realDraft()).step, "stockChoice");
      await command("Lewati");
      assert.equal((await realDraft()).step, "review");
      assert.match(button("Konfirmasi dan Simpan"), /^vw:/);
      await deliver(callback(button("Konfirmasi dan Simpan")));
      assert.match(text(), /Kunjungan berhasil disimpan/);
      const real = await realDraft();
      assert.ok(real.visit_id);
      const token = "a".repeat(64);
      await realDB
        .prepare(
          "INSERT INTO web_sessions(token_hash,user_id,created_at,expires_at) VALUES (?,'real',?,?)"
        )
        .bind(await hashToken(token), Date.now(), Date.now() + 60000)
        .run();
      const app = createApp(),
        headers = { Authorization: `Bearer ${token}` };
      const response = await app.request(
        `/visits/${real.visit_id}?include=references`,
        { headers },
        { DB: realDB }
      );
      assert.equal(response.status, 200);
      const visit = await response.json();
      assert.equal(visit.salesForceId, "real-sf");
      assert.equal(visit.submissionChannel, "telegram");
      assert.equal(visit.totalPurchase, 0);
      const history = await (
        await app.request("/visits?view=page", { headers }, { DB: realDB })
      ).json();
      assert.ok(history.items.some((v) => v.id === real.visit_id));
      assert.deepEqual(
        (await db.prepare("PRAGMA foreign_key_check").all()).results,
        []
      );
    }
  );
  await t.test(
    "existing eligible custom demo accounts do not need operational master-data edits",
    async () => {
      const protectedBefore = await snapshot();
      await command("/demo_login custom-demo");
      assert.ok(hasCommands());
      await command("/salesvisit");
      assert.match(text(), /Anda dapat mencoba seluruh proses/);
      await command(demoOutlet.business_id);
      assert.equal((await demoDraft()).sales_force_id, "custom-sf");
      await command("/batal");
      await command("/demo_logout");
      assert.deepEqual(await snapshot(), protectedBefore);
    }
  );
});
