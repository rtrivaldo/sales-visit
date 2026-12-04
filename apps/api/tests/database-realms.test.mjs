import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { read, utils } from "@e965/xlsx";
import { build } from "esbuild";

import { visitReport } from "../../../packages/contracts/tests/visit-fixture.mjs";
import { IdentityOperations } from "../src/identity.ts";
import { createApp } from "../src/index.ts";
import { hashToken, issueSession } from "../src/web-auth.ts";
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
const snapshot = async (db) => {
  const tables = [
    "users",
    "telegram_identities",
    "sales_force",
    "outlets",
    "products",
    "sales_force_supervisors",
    "visit_schedules",
    "visits",
    "stock_reports",
    "stock_report_items",
    "access_audit",
    "sales_force_master_audit",
    "outlet_master_audit",
    "demo_write_audit",
  ];
  return Object.fromEntries(
    await Promise.all(
      tables.map(async (table) => [
        table,
        (await db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all())
          .results,
      ])
    )
  );
};

test("two independent migrated databases: identical IDs, shared Web/Bot records, full Admin writes, isolation and failures", async (t) => {
  const { real, demo, env } = await dualD1(t),
    app = createApp(),
    bot = botService(env),
    sender = { telegramUserId: "900" };
  const schema =
    "SELECT type,name,sql FROM sqlite_master WHERE type IN ('table','view','index') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY type,name";
  assert.deepEqual(
    (await real.prepare(schema).all()).results,
    (await demo.prepare(schema).all()).results,
    "both realms use equivalent shared schema/migrations"
  );
  for (const [db, realm] of [
    [real, "real"],
    [demo, "demo"],
  ]) {
    await db.batch([
      db
        .prepare("INSERT INTO sales_force(id,name) VALUES('same-sf',?)")
        .bind(`${realm} staff`),
      db
        .prepare(
          "INSERT INTO outlets(id,business_id,name) VALUES('same-outlet','00001',?)"
        )
        .bind(`${realm} outlet`),
      db
        .prepare("INSERT INTO products(id,name) VALUES('same-product',?)")
        .bind(`${realm} product`),
      db
        .prepare(
          "INSERT INTO users(id,display_name,status,role) VALUES('same-admin',?,'active','admin'),('same-supervisor','Supervisor','active','supervisor')"
        )
        .bind(`${realm} Admin`),
      db.prepare(
        "INSERT INTO users(id,display_name,status,role,sales_force_id) VALUES('same-user','Petugas','active','sales_force','same-sf')"
      ),
      db.prepare(
        "INSERT INTO sales_force_supervisors(sales_force_id,supervisor_user_id) VALUES('same-sf','same-supervisor')"
      ),
      db.prepare(
        "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday) VALUES('same-schedule','same-sf','same-outlet',1)"
      ),
    ]);
  }
  await real.batch([
    real.prepare(
      "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES('same-admin','900'),('same-user','901'),('same-supervisor','902')"
    ),
  ]);
  const realAdmin = "a".repeat(64),
    realSf = "b".repeat(64);
  for (const [token, user] of [
    [realAdmin, "same-admin"],
    [realSf, "same-user"],
  ])
    await real
      .prepare(
        "INSERT INTO web_sessions(token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?)"
      )
      .bind(await hashToken(token), user, Date.now(), Date.now() + 3600000)
      .run();
  const request = (
    path,
    token,
    body,
    overrides = {},
    method = body === undefined ? "GET" : "POST",
    key
  ) =>
    app.request(
      `https://api.example${path}`,
      {
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(key ? { "Idempotency-Key": key } : {}),
          "Content-Type": "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      { ...env, ...overrides }
    );
  const login = async (id) => {
    const r = await request("/auth/demo/login", null, { userId: id });
    assert.equal(r.status, 200, await r.clone().text());
    return (await r.json()).token;
  };
  const demoAdmin = await login("same-admin"),
    demoSf = await login("same-user");
  assert.match(demoAdmin, /^demo\.[a-f0-9]{64}$/);
  const baseline = await snapshot(real);
  const lists = await Promise.all([
    request("/products", realAdmin),
    request("/products", demoAdmin),
  ]);
  assert.equal((await lists[0].json())[0].name, "real product");
  assert.equal((await lists[1].json())[0].name, "demo product");
  assert.equal(
    (await request("/auth/me", demoAdmin.slice(5))).status,
    401,
    "stripped demo token cannot authenticate real"
  );
  assert.equal(
    (await request("/auth/me", `demo.${realAdmin}`)).status,
    401,
    "wrapped real token cannot authenticate demo"
  );
  const ticket = async (path, token) => {
    const r = await request(`${path}/operations/new`, token);
    assert.equal(r.status, 200);
    return (await r.json()).operationId;
  };
  const sfTicket = await ticket("/admin/sales-force", demoAdmin);
  let r = await request("/admin/sales-force/create", demoAdmin, {
    id: "new-sf",
    name: "Petugas baru",
    operationId: sfTicket,
  });
  assert.equal(r.status, 201, await r.clone().text());
  r = await request("/admin/users/demo", demoAdmin, {
    displayName: "Supervisor baru",
    role: "supervisor",
    operationId: await ticket("/admin/users", demoAdmin),
  });
  assert.equal(r.status, 201, await r.clone().text());
  const supervisor = (await r.json()).id;
  r = await request(
    "/supervisor-assignments",
    demoAdmin,
    { salesForceId: "new-sf", supervisorUserId: supervisor },
    {},
    "PUT"
  );
  assert.equal(r.status, 200, await r.clone().text());
  r = await request("/admin/outlets/create", demoAdmin, {
    businessId: "00002",
    noRs: "00003",
    name: "Outlet baru",
    operationId: await ticket("/admin/outlets", demoAdmin),
  });
  assert.equal(r.status, 201, await r.clone().text());
  assert.equal(
    (
      await request("/admin/sales-force/create", demoSf, {
        id: "forbidden",
        name: "Tidak",
        operationId: sfTicket,
      })
    ).status,
    403
  );
  assert.equal(
    (
      await request("/admin/users/demo", realAdmin, {
        displayName: "Must not enter real DB",
        role: "supervisor",
        operationId: await ticket("/admin/users", realAdmin),
      })
    ).status,
    403
  );
  const realBotCredential = await issueSession(
    real,
    { id: "same-admin", name: "Real Admin", role: "admin", salesForceId: null },
    false,
    undefined,
    { actorId: sender.telegramUserId, generation: "real" },
    30000
  );
  assert.ok(realBotCredential);
  assert.equal((await bot.demoLogin(sender, "same-admin")).ok, true);
  assert.equal(
    (await request("/auth/me", realBotCredential.token)).status,
    401,
    "switching to demo atomically revokes in-flight real Bot credentials"
  );
  assert.equal(
    (await request("/auth/me", realAdmin)).status,
    200,
    "unrelated real browser sessions remain independent"
  );
  assert.equal(
    await issueSession(
      real,
      {
        id: "same-admin",
        name: "Real Admin",
        role: "admin",
        salesForceId: null,
      },
      false,
      undefined,
      { actorId: sender.telegramUserId, generation: "real" },
      30000
    ),
    null,
    "a stale real Bot preflight cannot issue credentials after demo routing wins"
  );
  r = await request("/admin/users/demo", demoAdmin, {
    displayName: "Menunggu uji",
    role: "supervisor",
    pending: true,
    operationId: await ticket("/admin/users", demoAdmin),
  });
  assert.equal(r.status, 201);
  const pendingUser = (await r.json()).id;
  assert.ok(
    (await bot.pending(sender)).data.accounts.some(
      (account) => account.id === pendingUser
    )
  );
  const approved = await bot.approve(sender, {
    telegramUserId: pendingUser,
    role: "supervisor",
  });
  assert.equal(approved.ok, true);
  assert.equal(approved.data.realm, "demo");
  const pendingWeb = await login(pendingUser);
  assert.equal((await request("/auth/me", pendingWeb)).status, 200);
  assert.equal(
    (await bot.disable(sender, { telegramUserId: pendingUser })).ok,
    true
  );
  assert.equal((await request("/auth/me", pendingWeb)).status, 401);
  assert.equal(
    (await bot.enable(sender, { telegramUserId: pendingUser })).ok,
    true
  );
  assert.equal(
    (
      await bot.setRole(sender, {
        telegramUserId: pendingUser,
        role: "supervisor",
      })
    ).ok,
    true
  );
  const botOutlet = await bot.createOutlet(sender, {
    businessId: "00004",
    noRs: "00005",
    name: "Outlet Telegram",
  });
  assert.equal(botOutlet.ok, true);
  assert.equal(
    (
      await bot.updateOutlet(sender, {
        id: botOutlet.data.id,
        name: "Nama diperbarui",
      })
    ).ok,
    true
  );
  assert.equal(
    (await (await request(`/outlets/${botOutlet.data.id}`, demoAdmin)).json())
      .name,
    "Nama diperbarui"
  );
  assert.equal(
    (
      await bot.createSchedule(sender, {
        salesForceId: "same-sf",
        outletId: botOutlet.data.id,
        weekday: 2,
      })
    ).ok,
    true
  );
  assert.ok(
    (await (await request("/schedules", demoAdmin)).json()).items.some(
      (schedule) => schedule.outletId === botOutlet.data.id
    )
  );
  const input = {
    ...visitReport,
    outletId: "same-outlet",
    visitedAt: new Date().toISOString(),
  };
  // Same idempotency key and staff ID intentionally produce the SAME persisted
  // report ID in both independent databases. Writes must not collide or leak.
  const key = crypto.randomUUID();
  const reports = await Promise.all([
    request("/visits", realSf, input, {}, "POST", key),
    request(
      "/visits",
      demoSf,
      { ...input, totalPurchase: 12345 },
      {},
      "POST",
      key
    ),
  ]);
  assert.ok(reports.every((v) => v.status === 201));
  const realVisit = await reports[0].json(),
    demoVisit = await reports[1].json();
  assert.equal(realVisit.id, demoVisit.id);
  assert.equal(
    (
      await request(
        "/visits",
        demoSf,
        { ...input, totalPurchase: 12345 },
        {},
        "POST",
        key
      )
    ).status,
    200
  );
  assert.equal((await bot.demoLogin(sender, "same-supervisor")).ok, true);
  const fromTelegram = await bot.business(sender, {
    path: `/visits/${demoVisit.id}`,
  });
  assert.equal(fromTelegram.ok, true);
  assert.equal(fromTelegram.data.totalPurchase, 12345);
  assert.equal(
    (
      await bot.business(
        { telegramUserId: "902" },
        { path: `/visits/${realVisit.id}` }
      )
    ).data.totalPurchase,
    input.totalPurchase
  );
  r = await request(
    "/stock-reports",
    demoSf,
    {
      outletId: "same-outlet",
      visitId: demoVisit.id,
      reportedAt: input.visitedAt,
      items: [{ productId: "same-product", quantity: 7 }],
    },
    {},
    "POST",
    crypto.randomUUID()
  );
  assert.equal(r.status, 201, await r.clone().text());
  const stock = await r.json();
  const telegramStock = await bot.business(sender, {
    path: `/stock-reports/${stock.id}`,
  });
  assert.equal(telegramStock.ok, true);
  assert.equal(telegramStock.data.items[0].quantity, 7);
  const exported = await request("/visits/export.xlsx", demoAdmin);
  assert.equal(exported.status, 200);
  const workbook = read(await exported.arrayBuffer(), { type: "array" });
  const rows = utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
  assert.ok(JSON.stringify(rows).includes("12345"));
  assert.equal((await request("/dashboard/summary", demoAdmin)).status, 200);
  assert.equal(
    (await bot.business(sender, { path: "/dashboard/summary" })).data.month
      .totalPurchase,
    12345
  );
  // Role/status changes are checked from authoritative rows on every interface.
  await demo
    .prepare("UPDATE users SET status='disabled' WHERE id='same-user'")
    .run();
  assert.equal(
    (await request("/visits", demoSf, input, {}, "POST", crypto.randomUUID()))
      .status,
    401
  );
  assert.equal(
    (await request("/auth/demo/login", null, { userId: "same-user" })).status,
    401
  );
  await demo
    .prepare("UPDATE users SET status='active' WHERE id='same-user'")
    .run();
  for (const DEMO_DB of [undefined, real]) {
    assert.equal(
      (await request("/products", demoAdmin, undefined, { DEMO_DB })).status,
      503
    );
    assert.equal(
      (
        await request(
          "/auth/demo/login",
          null,
          { userId: "same-admin" },
          { DEMO_DB }
        )
      ).status,
      503
    );
    assert.equal(
      (await request("/products", realAdmin, undefined, { DEMO_DB })).status,
      200
    );
  }
  assert.equal(
    (
      await request(
        "/admin/outlets/create",
        demoAdmin,
        {},
        { DEMO_WRITE_ENABLED: "false" }
      )
    ).status,
    403
  );
  await bot.demoLogin(sender, "same-admin");
  const oldTicket = await bot.business(sender, {
    path: "/admin/users/operations/new",
  });
  assert.equal(oldTicket.ok, true);
  await bot.demoLogout(sender);
  const stale = await bot.business(sender, {
    path: "/admin/users/disable",
    method: "POST",
    expectedContext: oldTicket.data.actorContext,
    body: { userId: "same-user", operationId: oldTicket.data.operationId },
  });
  assert.equal(
    stale.ok,
    false,
    "a demo ticket cannot become a real mutation after explicit logout"
  );
  assert.equal(
    (
      await real
        .prepare("SELECT status FROM users WHERE id='same-user'")
        .first()
    ).status,
    "active"
  );
  assert.equal(
    (await real.prepare("SELECT count(*) AS n FROM demo_write_audit").first())
      .n,
    0
  );
  assert.ok(
    (await demo.prepare("SELECT count(*) AS n FROM demo_write_audit").first())
      .n > 0
  );
  assert.equal(
    (
      await real
        .prepare("SELECT count(*) AS n FROM sales_force WHERE id='new-sf'")
        .first()
    ).n,
    0
  );
  assert.equal(
    (
      await real
        .prepare("SELECT name FROM products WHERE id='same-product'")
        .first()
    ).name,
    "real product"
  );
  // Aside from the deliberately submitted real report, demo master mutations
  // leave all real master data and audit tables byte-for-byte unchanged.
  const after = await snapshot(real);
  for (const table of Object.keys(baseline).filter((v) => v !== "visits"))
    assert.deepEqual(after[table], baseline[table], table);
  assert.equal(
    (await real.prepare("PRAGMA foreign_key_check").all()).results.length,
    0
  );
  assert.equal(
    (await demo.prepare("PRAGMA foreign_key_check").all()).results.length,
    0
  );
});

test("first Admin initialization cannot run against the demo database even through an incorrect internal adapter", async (t) => {
  const { real, demo } = await dualD1(t);
  await assert.rejects(
    new IdentityOperations(demo, {
      ID_TELEGRAM_OWNER_PERTAMA: "871331604",
    }).bootstrapVerifiedTelegram({ telegramUserId: "871331604" }),
    /real authentication database/
  );
  for (const db of [real, demo]) {
    assert.equal(
      (await db.prepare("SELECT count(*) AS n FROM users").first()).n,
      0
    );
    assert.equal(
      (
        await db
          .prepare("SELECT count(*) AS n FROM telegram_identities")
          .first()
      ).n,
      0
    );
    assert.equal(
      (
        await db
          .prepare("SELECT count(*) AS n FROM first_admin_bootstrap")
          .first()
      ).n,
      0
    );
  }
});
