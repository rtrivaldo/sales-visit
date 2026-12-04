import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { visitQuestions } from "@sales-visit/contracts";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

import { visitReport } from "../../../packages/contracts/tests/visit-fixture.mjs";
import { sqlStatements } from "../../../scripts/demo-refresh-preflight.mjs";
import { demoWriteEnabled } from "../src/demo-auth.ts";
import { createApp } from "../src/index.ts";
import { migrateDatabase } from "./helpers/dual-d1.mjs";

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

test("write gate requires both exact flags and an approved environment", () => {
  for (const APP_ENV of [
    undefined,
    "",
    "production",
    "development",
    "LOCAL",
    "preview",
  ])
    assert.equal(
      demoWriteEnabled({
        APP_ENV,
        DEMO_AUTH_ENABLED: "true",
        DEMO_WRITE_ENABLED: "true",
      }),
      false
    );
  for (const APP_ENV of ["local", "staging"])
    for (const DEMO_AUTH_ENABLED of [undefined, "false", "TRUE", "true"])
      for (const DEMO_WRITE_ENABLED of [undefined, "false", "TRUE", "true"])
        assert.equal(
          demoWriteEnabled({ APP_ENV, DEMO_AUTH_ENABLED, DEMO_WRITE_ENABLED }),
          DEMO_AUTH_ENABLED === "true" && DEMO_WRITE_ENABLED === "true"
        );
});

async function setup(t) {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      compatibilityDate: "2026-11-02",
      script: 'export default {fetch(){return new Response("fixture")}}',
      d1Databases: { DB: "real-writable", DEMO_DB: "writable" },
    })
  );
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DEMO_DB");
  const real = await mf.getD1Database("DB");
  await migrateDatabase(real);
  const execute = (sql) =>
    db.batch(
      sqlStatements(sql.replace(/^\s*--.*$/gm, ""))
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => db.prepare(s))
    );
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
  await real
    .prepare(
      "INSERT INTO outlets(id,business_id,name) VALUES ('real-outlet','REAL','Real Outlet')"
    )
    .run();
  await execute(
    "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday,demo_only) VALUES ('report-plan','demo-sf-01','demo-out-01',1,1)"
  );
  const env = {
    DB: real,
    DEMO_DB: db,
    ACCOUNT_REALM_MODE: "dual-d1",
    APP_ENV: "local",
    DEMO_AUTH_ENABLED: "true",
    DEMO_WRITE_ENABLED: "true",
  };
  const app = createApp();
  const actor = { telegramUserId: "900" };
  const api = botService(env);
  const request = (path, token, body, overrides = {}, headers = {}) =>
    app.request(
      path,
      {
        method: body === undefined ? "GET" : "POST",
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      { ...env, ...overrides }
    );
  const login = async (userId) => {
    const response = await request("/auth/demo/login", null, { userId });
    assert.equal(response.status, 200);
    return (await response.json()).token;
  };
  return { db, env, api, actor, request, login };
}

test("demo Web visit and stock writes persist, are audited and synchronize with authorized Telegram monitors", async (t) => {
  const f = await setup(t);
  const token = await f.login("demo-sf-01");
  const permission = await (
    await f.request("/visits/entry-permission", token)
  ).json();
  assert.equal(permission.allowed, true);
  const input = {
    ...visitReport,
    outletId: "demo-out-01",
    visitedAt: new Date().toISOString(),
  };
  const headers = { "Idempotency-Key": crypto.randomUUID() };
  const response = await f.request("/visits", token, input, {}, headers);
  assert.equal(response.status, 201, await response.clone().text());
  const visit = await response.json();
  assert.ok(
    await f.db
      .prepare(
        "SELECT 1 FROM visits WHERE id=? AND sales_force_id='demo-sf-01'"
      )
      .bind(visit.id)
      .first()
  );
  assert.equal(
    (await f.request("/visits", token, input, {}, headers)).status,
    200
  );
  const product = await f.db.prepare("SELECT id FROM products LIMIT 1").first();
  const reportResponse = await f.request(
    "/stock-reports",
    token,
    {
      outletId: input.outletId,
      visitId: visit.id,
      reportedAt: input.visitedAt,
      items: [{ productId: product.id, quantity: 5 }],
    },
    {},
    { "Idempotency-Key": crypto.randomUUID() }
  );
  assert.equal(reportResponse.status, 201, await reportResponse.clone().text());
  const report = await reportResponse.json();
  assert.ok(
    await f.db
      .prepare("SELECT 1 FROM stock_reports WHERE id=?")
      .bind(report.id)
      .first()
  );
  const audit = await f.db
    .prepare("SELECT * FROM demo_write_audit ORDER BY operation")
    .all();
  assert.equal(audit.results.length, 2);
  assert.ok(
    audit.results.every(
      (r) =>
        r.effective_user_id === "demo-sf-01" &&
        r.actor_id.startsWith("browser:") &&
        !JSON.stringify(r).includes(token)
    )
  );
  await f.api.demoLogin(f.actor, "demo-supervisor-01");
  const monitored = await f.api.business(f.actor, {
    path: `/visits/${visit.id}`,
  });
  assert.equal(monitored.ok, true);
  const stocks = await f.api.business(f.actor, {
    path: `/stock-reports/${report.id}`,
  });
  assert.equal(stocks.ok, true);
  await f.api.demoLogin(f.actor, "demo-supervisor-02");
  assert.equal(
    (await f.api.business(f.actor, { path: `/visits/${visit.id}` })).ok,
    false
  );
  assert.equal(
    (
      await f.request(
        "/visits",
        token,
        { ...input, outletId: "real-outlet" },
        {},
        { "Idempotency-Key": crypto.randomUUID() }
      )
    ).status,
    404
  );
  for (const overrides of [
    { DEMO_WRITE_ENABLED: undefined },
    { DEMO_WRITE_ENABLED: "TRUE" },
    { DEMO_WRITE_ENABLED: "false" },
  ])
    assert.equal(
      (await f.request("/visits", token, input, overrides, headers)).status,
      403
    );
  for (const overrides of [
    { APP_ENV: "production" },
    { DEMO_AUTH_ENABLED: "false" },
  ]) {
    assert.equal(
      (await f.request("/auth/me", token, undefined, overrides)).status,
      401
    );
    assert.equal(
      (await f.request("/visits", token, input, overrides, headers)).status,
      401
    );
  }
  const admin = await f.login("demo-admin-01");
  assert.equal((await f.request("/admin/users", admin)).status, 200);
  assert.equal(
    (await f.request("/admin/outlets/create", admin, {})).status,
    400
  );
  const supervisor = await f.login("demo-supervisor-01");
  assert.equal(
    (await f.request("/visits", supervisor, input, {}, headers)).status,
    403
  );
  const switched = await f.request("/auth/demo/login", token, {
    userId: "demo-sf-02",
  });
  assert.equal(switched.status, 200);
  const next = await switched.json();
  assert.equal(
    (await f.request("/visits", token, input, {}, headers)).status,
    401
  );
  assert.equal(
    (await f.request(`/visits/${visit.id}`, next.token)).status,
    404
  );
  await f.db
    .prepare(
      "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES ('demo-sf-02','777')"
    )
    .run();
  assert.equal((await f.request("/auth/me", next.token)).status, 401);
});

test("Telegram writable wizard persists exactly once; switching, logout, expiry and revoked eligibility reject stale drafts", async (t) => {
  const f = await setup(t);
  let messageId = 0;
  const handle = (input) =>
    f.api.visitWizard(f.actor, { messageId: ++messageId, ...input });
  await f.api.demoLogin(f.actor, "demo-sf-01");
  let result = await handle({ action: "start" });
  assert.equal(result.data.draft.demo, true);
  assert.equal(result.data.draft.simulation, undefined);
  const draftKey = result.data.draft.draftKey;
  result = await handle({ action: "answer", value: "OUT-001" });
  // Use the fixture's actual external business code, not its internal key.
  if (result.data.notice === "outlet_missing") {
    const outlet = await f.db
      .prepare("SELECT business_id FROM outlets WHERE id='demo-out-01'")
      .first();
    result = await handle({ action: "answer", value: outlet.business_id });
  }
  for (const [key] of visitQuestions) {
    const value =
      typeof visitReport[key] === "boolean"
        ? visitReport[key]
          ? "Y"
          : "N"
        : String(visitReport[key]);
    result = await handle({ action: "answer", value });
    assert.equal(result.ok, true);
    assert.equal(result.data.notice, undefined, key);
  }
  assert.equal(result.data.draft.step, "stockChoice");
  result = await handle({ action: "answer", value: "Lewati" });
  assert.equal(result.data.draft.step, "review");
  const confirm = {
    action: "confirm",
    demo: true,
    draftKey,
    revision: result.data.draft.revision,
  };
  result = await handle(confirm);
  assert.equal(result.ok, true);
  assert.equal(result.data.draft.step, "submitted");
  const id = result.data.draft.visitId;
  assert.ok(id);
  assert.equal((await handle(confirm)).data.draft.visitId, id);
  const receipt = await f.db
    .prepare("SELECT * FROM demo_write_audit WHERE target_id=?")
    .bind(id)
    .first();
  assert.equal(receipt.actor_id, "telegram:900");
  assert.equal(receipt.effective_user_id, "demo-sf-01");
  const web = await f.login("demo-supervisor-01");
  assert.equal((await f.request(`/visits/${id}`, web)).status, 200);
  await f.api.demoLogin(f.actor, "demo-sf-02");
  assert.equal((await handle(confirm)).data.notice, "stale");
  await f.api.demoLogout(f.actor);
  assert.equal((await handle(confirm)).code, "demo_expired");
  await f.api.demoLogin(f.actor, "demo-sf-01");
  await f.db
    .prepare(
      "UPDATE telegram_demo_sessions SET created_at=?,expires_at=? WHERE telegram_user_id='900'"
    )
    .bind(Date.now() - 7200000, Date.now() - 3600000)
    .run();
  assert.equal((await handle(confirm)).code, "demo_expired");
  assert.equal((await f.api.createOutlet(f.actor, {})).code, "forbidden");
  await f.api.demoLogin(f.actor, "demo-sf-01");
  await f.db
    .prepare("UPDATE users SET status='disabled' WHERE id='demo-sf-01'")
    .run();
  assert.equal((await handle(confirm)).code, "demo_expired");
  assert.equal(
    (
      await f.db
        .prepare("SELECT count(*) AS n FROM demo_write_audit WHERE target_id=?")
        .bind(id)
        .first()
    ).n,
    1
  );
});
