import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as XLSX from "@e965/xlsx";
import { visitQuestions } from "@sales-visit/contracts";
import { build } from "esbuild";

import { createApp } from "../src/index.ts";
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
import { visitReport } from "../../../packages/contracts/tests/visit-fixture.mjs";
import { issueSession, liveAccount } from "../src/web-auth.ts";

const all = async (db, sql) => (await db.prepare(sql).all()).results;
const count = async (db, table) =>
  (await db.prepare(`SELECT count(*) AS n FROM ${table}`).first()).n;
const credential = async (db, id, demo = false) =>
  (await issueSession(db, await liveAccount(db, id, demo), demo)).token;
function http(env) {
  const app = createApp();
  return (path, token, body, key = crypto.randomUUID()) =>
    app.request(
      "https://api.example" + path,
      {
        method: body === undefined ? "GET" : "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      env
    );
}

test("verified original Admin upgrade preserves immutable receipt/relationships; Owner capabilities and concurrent realm-local lifecycle guards", async (t) => {
  const f = await dualD1(t),
    env = { ...f.env, ID_TELEGRAM_OWNER_PERTAMA: "871331604" },
    owner = { telegramUserId: "871331604" },
    bot = botService(env);
  await f.real.batch([
    f.real.prepare(
      "INSERT INTO users(id,status,role) VALUES('original','active','admin')"
    ),
    f.real.prepare(
      "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES('original','871331604')"
    ),
    f.real.prepare(
      "INSERT INTO first_admin_bootstrap(singleton,user_id,telegram_user_id) VALUES(1,'original','871331604')"
    ),
    f.real.prepare(
      "INSERT INTO access_audit(id,actor_user_id,target_user_id,action,before_state,after_state) VALUES('history','original','original','register','null','{\"role\":\"admin\"}')"
    ),
  ]);
  const original = await all(f.real, "SELECT * FROM first_admin_bootstrap");
  assert.equal((await bot.me(owner)).data.role, "owner");
  await Promise.all([bot.me(owner), bot.register(owner)]);
  assert.deepEqual(
    await all(f.real, "SELECT * FROM first_admin_bootstrap"),
    original
  );
  assert.equal(await count(f.real, "first_owner_bootstrap"), 1);
  assert.equal(await count(f.real, "access_audit"), 2);
  assert.equal(
    (await f.real.prepare("SELECT kind FROM first_owner_bootstrap").first())
      .kind,
    "upgrade"
  );
  const web = http(env),
    token = await credential(f.real, "original");
  for (const path of [
    "/admin/users",
    "/admin/sales-force",
    "/outlets",
    "/admin/outlets/operations/new",
    "/supervisors",
    "/dashboard/overview",
    "/dashboard/summary",
  ])
    assert.equal((await web(path, token)).status, 200, path);
  const admin = { telegramUserId: "900" },
    second = { telegramUserId: "901" },
    pending = { telegramUserId: "902" };
  for (const actor of [admin, second, pending]) await bot.register(actor);
  assert.equal(
    (await bot.approve(owner, { telegramUserId: "900", role: "admin" })).ok,
    true
  );
  assert.equal(
    (await bot.approve(admin, { telegramUserId: "902", role: "owner" })).code,
    "forbidden"
  );
  assert.equal(
    (await bot.approve(owner, { telegramUserId: "901", role: "owner" })).ok,
    true
  );
  assert.equal(
    (await bot.disable(admin, { telegramUserId: "901" })).code,
    "forbidden"
  );
  assert.equal(
    (await bot.setRole(admin, { telegramUserId: "900", role: "owner" })).code,
    "forbidden"
  );
  // Owner can change an Admin protected from ordinary Admin mutation.
  assert.equal(
    (await bot.setRole(owner, { telegramUserId: "900", role: "supervisor" }))
      .ok,
    true
  );
  assert.equal(
    (await bot.setRole(owner, { telegramUserId: "900", role: "admin" })).ok,
    true
  );
  const secondAccount = (await bot.me(second)).data,
    secondToken = await credential(f.real, secondAccount.id);
  const outcomes = await Promise.all([
    bot.disable(owner, { telegramUserId: "901" }),
    bot.disable(second, { telegramUserId: "871331604" }),
  ]);
  assert.equal(outcomes.filter((r) => r.ok).length, 1);
  const active = await f.real
    .prepare(
      "SELECT t.telegram_user_id AS id,u.id AS userId FROM users u JOIN telegram_identities t ON t.user_id=u.id WHERE role='owner' AND status='active'"
    )
    .first();
  assert.equal(
    (
      await all(
        f.real,
        "SELECT * FROM users WHERE role='owner' AND status='active'"
      )
    ).length,
    1
  );
  assert.equal(
    (
      await bot.disable(
        { telegramUserId: active.id },
        { telegramUserId: active.id }
      )
    ).code,
    "last_owner"
  );
  assert.equal(
    (
      await bot.setRole(
        { telegramUserId: active.id },
        { telegramUserId: active.id, role: "admin" }
      )
    ).code,
    "last_owner"
  );
  assert.equal(
    (await web("/auth/me", active.id === "901" ? token : secondToken)).status,
    401
  );
  const liveToken = await credential(f.real, active.userId);
  await bot.setRole(
    { telegramUserId: active.id },
    { telegramUserId: "900", role: "supervisor" }
  );
  assert.equal(
    (
      await web(
        "/admin/users",
        await credential(f.real, (await bot.me(admin)).data.id)
      )
    ).status,
    403
  );
  assert.equal((await web("/admin/users", liveToken)).status, 200);
  await f.demo
    .prepare(
      "INSERT INTO users(id,display_name,status,role) VALUES('demo-owner','Pemilik Demo','active','owner')"
    )
    .run();
  assert.equal((await bot.demoLogin(admin, "demo-owner")).ok, true);
  assert.equal(
    (await bot.disable(admin, { telegramUserId: "demo-owner" })).code,
    "last_owner",
    "real Owner cannot satisfy the demo invariant"
  );
  const demoToken = await credential(f.demo, "demo-owner", true);
  const operationId = (
    await (await web("/admin/users/operations/new", demoToken)).json()
  ).operationId;
  assert.equal(
    (
      await web("/admin/users/demo", demoToken, {
        displayName: "Pemilik Kedua",
        role: "owner",
        operationId,
      })
    ).status,
    201
  );
  const ticket = async (tok) =>
    (await (await web("/admin/users/operations/new", tok)).json()).operationId;
  const demoAdminResponse = await web("/admin/users/demo", demoToken, {
    displayName: "Admin Sandbox",
    role: "admin",
    operationId: await ticket(demoToken),
  });
  const demoAdminId = (await demoAdminResponse.json()).id,
    demoAdminToken = await credential(f.demo, demoAdminId, true);
  assert.equal(
    (
      await web("/admin/users/demo", demoAdminToken, {
        displayName: "Escalation",
        role: "owner",
        operationId: await ticket(demoAdminToken),
      })
    ).status,
    403
  );
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet([
      ["telegram_id", "nama", "role", "kode_sf"],
      ["1234567", "Owner Impor", "owner", ""],
    ]),
    "Pengguna"
  );
  const file = {
    filename: "owner.xlsx",
    content: Buffer.from(
      XLSX.write(book, { type: "array", bookType: "xlsx" })
    ).toString("base64"),
  };
  assert.equal(
    (await web("/admin/user-import/preview", demoAdminToken, file)).status,
    403
  );
  assert.equal(
    (await web("/admin/user-import/preview", demoToken, file)).status,
    200
  );
  assert.equal(
    (
      await web("/admin/user-import/commit", demoToken, {
        ...file,
        operationId: await ticket(demoToken),
        confirm: true,
        confirmAdmins: true,
      })
    ).status,
    201
  );
  assert.equal(
    (
      await f.demo
        .prepare("SELECT role FROM users WHERE display_name='Owner Impor'")
        .first()
    ).role,
    "owner"
  );
  await bot.setRole(
    { telegramUserId: active.id },
    { telegramUserId: "900", role: "admin" }
  );
  const realAdminToken = await credential(
    f.real,
    (
      await f.real
        .prepare(
          "SELECT user_id FROM telegram_identities WHERE telegram_user_id='900'"
        )
        .first()
    ).user_id
  );
  assert.equal(
    (await web("/admin/user-import/preview", realAdminToken, file)).status,
    403
  );
  // Demotion after middleware must still fence Owner creation inside its batch.
  const operation = await ticket(demoToken);
  let raced = false;
  const wrapper = {
    prepare: f.demo.prepare.bind(f.demo),
    withSession: f.demo.withSession.bind(f.demo),
    batch: async (statements) => {
      if (!raced) {
        raced = true;
        await f.demo
          .prepare("UPDATE users SET role='admin' WHERE id='demo-owner'")
          .run();
      }
      return f.demo.batch(statements);
    },
  };
  const stale = await http({ ...env, DEMO_DB: wrapper })(
    "/admin/users/demo",
    demoToken,
    { displayName: "Stale escalation", role: "owner", operationId: operation }
  );
  assert.equal(stale.status, 409);
  assert.equal(
    (
      await f.demo
        .prepare(
          "SELECT count(*) AS n FROM users WHERE display_name='Stale escalation'"
        )
        .first()
    ).n,
    0
  );
  const importedId = (
    await f.demo
      .prepare("SELECT id FROM users WHERE display_name='Owner Impor'")
      .first()
  ).id;
  const importedToken = await credential(f.demo, importedId, true);
  const demoted = await web("/admin/users/role", importedToken, {
    userId: importedId,
    role: "supervisor",
    operationId: await ticket(importedToken),
  });
  assert.equal(
    demoted.status,
    200,
    "self-demotion returns its committed result even after losing management authority"
  );
  assert.equal((await demoted.json()).role, "supervisor");
  assert.equal((await web("/admin/users", importedToken)).status, 403);
  assert.equal(
    (
      await f.demo
        .prepare(
          "SELECT effective_role FROM demo_write_audit WHERE target_id=? AND operation='setrole'"
        )
        .bind(importedId)
        .first()
    ).effective_role,
    "owner"
  );
  assert.equal(await count(f.demo, "telegram_identities"), 0);
  assert.equal(
    (
      await bot.disable(
        { telegramUserId: active.id },
        { telegramUserId: active.id }
      )
    ).code,
    "last_owner",
    "Demo Owners cannot satisfy real invariant"
  );
  assert.deepEqual(await all(f.real, "PRAGMA foreign_key_check"), []);
  assert.deepEqual(await all(f.demo, "PRAGMA foreign_key_check"), []);
});

test("missing, mismatched or disabled original bootstrap evidence never promotes an existing account", async (t) => {
  const { real, env } = await dualD1(t),
    actor = { telegramUserId: "871331604" };
  for (const kind of ["missing", "mismatched", "disabled"]) {
    await real
      .prepare(
        `INSERT INTO users(id,status,role) VALUES('${kind}','${kind === "disabled" ? "disabled" : "active"}','admin')`
      )
      .run();
    await real
      .prepare(
        "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES(?,?)"
      )
      .bind(kind, actor.telegramUserId)
      .run();
    if (kind !== "missing")
      await real
        .prepare(
          "INSERT INTO first_admin_bootstrap(singleton,user_id,telegram_user_id) VALUES(1,?,?)"
        )
        .bind(kind, kind === "mismatched" ? "999" : actor.telegramUserId)
        .run();
    const before = await all(real, "SELECT * FROM users");
    const attempt = botService({
      ...env,
      ID_TELEGRAM_OWNER_PERTAMA: actor.telegramUserId,
    }).me(actor);
    if (kind === "missing") {
      const result = await attempt;
      assert.equal(result.ok, true);
      assert.equal(result.data.id, kind);
      assert.equal(result.data.role, "admin");
      assert.equal(result.data.status, "active");
    } else await assert.rejects(attempt, /bootstrap|evidence/);
    assert.deepEqual(await all(real, "SELECT * FROM users"), before);
    assert.equal(await count(real, "first_owner_bootstrap"), 0);
    assert.equal(await count(real, "access_audit"), 0);
    await real.batch(
      [
        "DELETE FROM first_admin_bootstrap",
        "DELETE FROM telegram_identities",
        "DELETE FROM users",
      ].map((s) => real.prepare(s))
    );
  }
});

test("combined reporting is atomic, idempotent, realm-isolated, fully pageable and shared with stock-enabled Telegram wizard/simulation", async (t) => {
  const { real, demo, env } = await dualD1(t);
  for (const [db, name] of [
    [real, "real"],
    [demo, "demo"],
  ])
    await db.batch([
      db.prepare("INSERT INTO sales_force(id,name) VALUES('sf','Sales Force')"),
      db.prepare(
        "INSERT INTO outlets(id,name,business_id,no_rs) VALUES('out','Outlet','O','R')"
      ),
      db.prepare(
        "INSERT INTO users(id,display_name,status,role,sales_force_id) VALUES('person','Petugas','active','sales_force','sf')"
      ),
      db.prepare(
        "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday) VALUES('s','sf','out',1)"
      ),
      db.prepare("INSERT INTO products(id,name) VALUES(?,?)").bind("p", name),
    ]);
  await real
    .prepare(
      "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES('person','801')"
    )
    .run();
  await real
    .prepare("INSERT INTO products(id,name) VALUES('real-only','Never demo')")
    .run();
  const request = http(env),
    tokens = [
      await credential(real, "person"),
      await credential(demo, "person", true),
    ],
    date = new Date().toISOString(),
    input = { ...visitReport, outletId: "out", visitedAt: date },
    key = crypto.randomUUID();
  const ids = [];
  for (const [i, db] of [real, demo].entries()) {
    const token = tokens[i];
    assert.equal(
      (
        await request("/visits", token, {
          ...input,
          stockReport: { reportedAt: date, items: [] },
        })
      ).status,
      400
    );
    assert.equal(await count(db, "visits"), 0);
    const plain = await request("/visits", token, input);
    assert.equal(plain.status, 201);
    assert.equal((await plain.json()).stockReports.length, 0);
    const data = {
      ...input,
      stockReport: {
        reportedAt: date,
        items: [{ productId: "p", quantity: 0 }],
      },
    };
    const saved = await request("/visits", token, data, key);
    assert.equal(saved.status, 201, await saved.clone().text());
    const visit = await saved.json();
    ids.push(visit.id);
    assert.equal(visit.stockReports[0].visitId, visit.id);
    assert.equal(visit.stockReports[0].reporterSalesForceId, "sf");
    assert.equal((await request("/visits", token, data, key)).status, 200);
    assert.equal(
      (
        await request(
          "/visits",
          token,
          {
            ...data,
            stockReport: {
              ...data.stockReport,
              items: [{ productId: "p", quantity: 1 }],
            },
          },
          key
        )
      ).status,
      409
    );
    assert.equal(
      (await request("/visits", token, { ...input, outletId: "forbidden" }))
        .status,
      404
    );
    const before = await Promise.all(
      ["visits", "stock_reports", "stock_report_items", "demo_write_audit"].map(
        (table) => count(db, table)
      )
    );
    await db
      .prepare(
        "CREATE TRIGGER fail_stock BEFORE INSERT ON stock_report_items WHEN NEW.quantity=99 BEGIN SELECT RAISE(ABORT,'test_stock_failure'); END"
      )
      .run();
    assert.equal(
      (
        await request("/visits", token, {
          ...input,
          stockReport: {
            reportedAt: date,
            items: [{ productId: "p", quantity: 99 }],
          },
        })
      ).status,
      500
    );
    assert.deepEqual(
      await Promise.all(
        [
          "visits",
          "stock_reports",
          "stock_report_items",
          "demo_write_audit",
        ].map((table) => count(db, table))
      ),
      before
    );
    await db.prepare("DROP TRIGGER fail_stock").run();
    for (let n = 0; n < 105; n++)
      await db.batch([
        db
          .prepare(
            "INSERT INTO stock_reports(id,outlet_id,reporter_sales_force_id,visit_id,reported_at,submission_channel) VALUES(?,'out','sf',?,?,'web')"
          )
          .bind("history-" + n, visit.id, Date.now() + n),
        db
          .prepare(
            "INSERT INTO stock_report_items(stock_report_id,product_id,quantity) VALUES(?,'p',?)"
          )
          .bind("history-" + n, n),
      ]);
    assert.equal(
      (await (await request(`/visits/${visit.id}`, token)).json()).stockReports
        .length,
      106
    );
    assert.equal(
      (
        await (
          await request(`/visits/${visit.id}?stockPage=first`, token)
        ).json()
      ).stockReports.length,
      100
    );
    const page = await (
      await request(
        `/stock-reports?view=page&visitId=${visit.id}&limit=100&offset=100`,
        token
      )
    ).json();
    assert.equal(page.total, 106);
    assert.equal(page.items.length, 6);
    await db
      .prepare(
        "INSERT INTO stock_reports(id,outlet_id,reporter_sales_force_id,reported_at,submission_channel) VALUES('unlinked','out','sf',1,'telegram')"
      )
      .run();
    const unlinked = await (
      await request("/stock-reports?view=page&unlinked=true", token)
    ).json();
    assert.equal(unlinked.total, 1);
    assert.equal(unlinked.items[0].visitId, undefined);
  }
  assert.equal(ids[0], ids[1]);
  assert.equal(
    (
      await request("/visits", tokens[1], {
        ...input,
        stockReport: {
          reportedAt: date,
          items: [{ productId: "real-only", quantity: 1 }],
        },
      })
    ).status,
    404
  );
  const bot = botService(env),
    actorReal = { telegramUserId: "801" },
    actorDemo = { telegramUserId: "802" };
  async function wizard(service, actor, include) {
    let messageId = 1,
      result;
    const call = async (action, value) =>
      (result = await service.visitWizard(actor, {
        action,
        value,
        messageId: messageId++,
      }));
    await call("start");
    await call("answer", "O");
    for (const [field] of visitQuestions)
      await call(
        "answer",
        typeof input[field] === "boolean"
          ? input[field]
            ? "Y"
            : "N"
          : String(input[field])
      );
    assert.equal(result.data.draft.step, "stockChoice");
    await call("answer", include ? "Ya" : "Lewati");
    if (include) {
      assert.equal(result.data.draft.step, "stockItems");
      await call("answer", "p -1");
      assert.equal(result.data.notice, "invalid_input");
      await call("answer", "p 7");
      await call("answer", "Selesai");
    }
    assert.equal(result.data.draft.step, "review");
    await call("confirm");
    assert.equal(result.data.draft.step, "submitted");
    return result.data.draft;
  }
  const realDraft = await wizard(bot, actorReal, true);
  assert.equal(
    (await (await request(`/visits/${realDraft.visitId}`, tokens[0])).json())
      .stockReports[0].items[0].quantity,
    7
  );
  await bot.demoLogin(actorDemo, "person");
  const demoDraft = await wizard(bot, actorDemo, true);
  assert.equal(
    (await (await request(`/visits/${demoDraft.visitId}`, tokens[1])).json())
      .stockReports[0].items[0].quantity,
    7
  );
  const readonly = botService({ ...env, DEMO_WRITE_ENABLED: "false" });
  await readonly.demoLogin(actorDemo, "person");
  const before = await count(demo, "visits"),
    simulation = await wizard(readonly, actorDemo, true);
  assert.equal(simulation.simulation, true);
  assert.equal(await count(demo, "visits"), before);
  const realUsers = await count(real, "users");
  const unavailable = botService({ ...env, DEMO_DB: undefined });
  assert.equal((await unavailable.me(actorDemo)).code, "demo_unavailable");
  assert.equal(
    (await unavailable.register(actorDemo)).code,
    "demo_unavailable"
  );
  assert.equal((await bot.register(actorDemo)).code, "demo_active");
  const expired = Date.now() - 1;
  await demo
    .prepare(
      "UPDATE telegram_demo_sessions SET created_at=?,expires_at=? WHERE telegram_user_id=?"
    )
    .bind(expired - 3600000, expired, actorDemo.telegramUserId)
    .run();
  assert.equal((await bot.me(actorDemo)).code, "demo_expired");
  assert.equal((await bot.register(actorDemo)).code, "demo_expired");
  assert.equal(
    await count(real, "users"),
    realUsers,
    "unavailable/expired demo cannot register or fall back to a real account"
  );
});
