import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

import { sqlStatements } from "../../../scripts/demo-refresh-preflight.mjs";
import { createApp } from "../src/index.ts";
import { hashToken } from "../src/web-auth.ts";
import { dualD1 } from "./helpers/dual-d1.mjs";
const bundle = await build({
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
    Buffer.from(bundle.outputFiles[0].text).toString("base64")
);
const execute = (db, sql) =>
  db.batch(
    sqlStatements(sql)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => db.prepare(s))
  );
async function setup(t) {
  const f = await dualD1(t),
    app = createApp(),
    actor = { telegramUserId: "900" },
    bot = botService(f.env);
  const seed = readFileSync(
    new URL("../seeds/demo.sql", import.meta.url),
    "utf8"
  ).replace(/^\s*--.*$/gm, "");
  await execute(f.demo, seed);
  await execute(f.real, seed); // legacy real source kept until verified cleanup
  await execute(
    f.real,
    `INSERT INTO sales_force(id,name) VALUES('real-sf','Private staff');INSERT INTO outlets(id,business_id,name) VALUES('real-out','PRIVATE','Private Outlet');
    INSERT INTO users(id,display_name,status,role) VALUES('real-admin','Real owner','active','admin');INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES('real-admin','900');
    INSERT INTO visits(id,sales_force_id,outlet_id,visited_at,submission_channel) VALUES('real-visit','real-sf','real-out',${Date.now()},'telegram');`
  );
  const realToken = "a".repeat(64);
  await f.real
    .prepare(
      "INSERT INTO web_sessions(token_hash,user_id,created_at,expires_at) VALUES(?,'real-admin',?,?)"
    )
    .bind(await hashToken(realToken), Date.now(), Date.now() + 3600000)
    .run();
  const request = (path, token, body) =>
    app.request(
      path,
      {
        method: body === undefined ? "GET" : "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      f.env
    );
  const login = async (id) => {
    const r = await request("/auth/demo/login", null, { userId: id });
    assert.equal(r.status, 200);
    return (await r.json()).token;
  };
  return { ...f, app, actor, bot, request, login, realToken, execute, seed };
}
test("Web and Telegram share demo accounts, schedules, outlets and live team scopes in the dedicated database", async (t) => {
  const f = await setup(t),
    choices = await (await f.request("/auth/demo/accounts")).json();
  assert.equal(choices.items.length, 21);
  assert.equal((await f.bot.demoAccounts(f.actor)).items.length, 21);
  for (const id of ["demo-admin-01", "demo-supervisor-01", "demo-sf-01"]) {
    const token = await f.login(id);
    assert.ok((await f.bot.demoLogin(f.actor, id)).ok);
    const web = await (await f.request("/auth/me", token)).json();
    const bot = await f.bot.me(f.actor);
    assert.equal(web.account.id, bot.data.id);
    assert.equal(web.account.role, bot.data.role);
    const schedules = await (await f.request("/schedules", token)).json();
    const plans = await f.bot[
      id.startsWith("demo-sf") ? "ownSchedule" : "listSchedules"
    ](f.actor);
    assert.equal(plans.ok, true);
    assert.deepEqual(
      schedules.items.map((r) => r.id).toSorted(),
      plans.data.items.map((r) => r.id).toSorted()
    );
    const outlet = plans.data.items[0];
    assert.equal(
      (await f.bot.getOutlet(f.actor, { id: outlet.outletId })).data.name,
      outlet.outletName
    );
  }
  const sf = await f.login("demo-sf-01");
  await f.bot.demoLogin(f.actor, "demo-sf-01");
  await f.demo
    .prepare("UPDATE users SET status='disabled' WHERE id='demo-sf-01'")
    .run();
  assert.equal((await f.request("/schedules", sf)).status, 401);
  assert.equal((await f.bot.ownSchedule(f.actor)).code, "forbidden");
  assert.equal((await f.bot.demoStatus(f.actor)).code, "expired");
});
test("legacy real/mixed records stay out of demo channels, real compatibility filters remain and identities are unchanged", async (t) => {
  const f = await setup(t),
    identities = (
      await f.real.prepare("SELECT * FROM telegram_identities").all()
    ).results;
  await f.execute(
    f.real,
    "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday,demo_only) VALUES('mixed-source','demo-sf-01','real-out',1,1);UPDATE users SET display_name='Source legacy only' WHERE id='demo-admin-01';"
  );
  const token = await f.login("demo-admin-01");
  await f.bot.demoLogin(f.actor, "demo-admin-01");
  for (const path of [
    "/outlets",
    "/visits?view=page&limit=100",
    "/sales-force?view=page",
    "/dashboard/summary",
  ]) {
    const web = await f.request(path, token);
    assert.equal(web.status, 200);
    assert.doesNotMatch(
      await web.text(),
      /Private|real-visit|real-sf|Source legacy only/
    );
    const bot = await f.bot.business(f.actor, { path });
    assert.equal(bot.ok, true);
    assert.doesNotMatch(
      JSON.stringify(bot.data),
      /Private|real-visit|real-sf|Source legacy only/
    );
  }
  const realVisits = await (
    await f.request("/visits?view=page", f.realToken)
  ).json();
  assert.deepEqual(
    realVisits.items.map((r) => r.id),
    ["real-visit"]
  );
  assert.equal((await f.request("/visits/real-visit", token)).status, 404);
  assert.equal(
    (await f.bot.business(f.actor, { path: "/visits/real-visit" })).ok,
    false
  );
  assert.deepEqual(
    (await f.real.prepare("SELECT * FROM telegram_identities").all()).results,
    identities
  );
  assert.equal(
    (
      await f.demo
        .prepare("SELECT count(*) AS n FROM telegram_identities")
        .first()
    ).n,
    0
  );
});
test("database isolation replaces fixture provenance as demo authorization; reseeding preserves edits and ordinary unmarked records", async (t) => {
  const f = await setup(t),
    before = (await f.real.prepare("SELECT * FROM users ORDER BY id").all())
      .results;
  await f.execute(
    f.demo,
    `INSERT INTO sales_force(id,name) VALUES('custom-sf','New staff');INSERT INTO users(id,display_name,status,role,sales_force_id) VALUES('custom-user','New demo account','active','sales_force','custom-sf');INSERT INTO outlets(id,business_id,name) VALUES('custom-out','CUSTOM','New outlet');INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday) VALUES('custom-plan','custom-sf','custom-out',1);UPDATE users SET display_name='Preserved edit' WHERE id='demo-admin-01';`
  );
  const token = await f.login("custom-user");
  assert.ok((await f.bot.demoLogin(f.actor, "custom-user")).ok);
  assert.ok(
    (await (await f.request("/schedules", token)).json()).items.some(
      (r) => r.id === "custom-plan"
    )
  );
  assert.ok(
    (await f.bot.ownSchedule(f.actor)).data.items.some(
      (r) => r.id === "custom-plan"
    )
  );
  await f.execute(f.demo, f.seed);
  await f.execute(f.demo, f.seed);
  assert.equal(
    (
      await f.demo
        .prepare("SELECT display_name FROM users WHERE id='demo-admin-01'")
        .first()
    ).display_name,
    "Preserved edit"
  );
  assert.ok(
    await f.demo.prepare("SELECT 1 FROM users WHERE id='custom-user'").first()
  );
  assert.deepEqual(
    (await f.real.prepare("SELECT * FROM users ORDER BY id").all()).results,
    before
  );
  assert.equal(
    (await f.real.prepare("PRAGMA foreign_key_check").all()).results.length,
    0
  );
  assert.equal(
    (await f.demo.prepare("PRAGMA foreign_key_check").all()).results.length,
    0
  );
});
