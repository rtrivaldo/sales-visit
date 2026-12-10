import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { visitQuestions } from "@sales-visit/contracts";
import { build } from "esbuild";

import { visitReport } from "../../../packages/contracts/tests/visit-fixture.mjs";
import { createApp } from "../src/index.ts";
const bundle = await build({
  stdin: {
    contents:
      'export {ScheduleOperations} from "./schedules.ts"; export {VisitWizard} from "./visits/wizard.ts"; export {DemoVisitStore} from "./visits/demo-store.ts";',
    resolveDir: fileURLToPath(new URL("../src/", import.meta.url)),
  },
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  target: "es2022",
});
const { ScheduleOperations, VisitWizard, DemoVisitStore } = await import(
  "data:text/javascript;base64," +
    Buffer.from(bundle.outputFiles[0].text).toString("base64")
);
import { hashToken } from "../src/web-auth.ts";
import { dualD1 } from "./helpers/dual-d1.mjs";
const count = async (db, table) =>
  (await db.prepare(`SELECT count(*) AS n FROM ${table}`).first()).n;
const makeBulk = (sf = "A", outlets = ["never"], days = [1]) => ({
  requestId: crypto.randomUUID(),
  salesForceId: sf,
  outletIds: outlets,
  weekdays: days,
});
async function fixture(t) {
  const f = await dualD1(t),
    app = createApp(),
    tokens = {};
  for (const [demo, db] of [
    [false, f.real],
    [true, f.demo],
  ]) {
    await db
      .prepare(
        "INSERT INTO sales_force(id,name,demo_only) VALUES('A','Alpha',0),('B','Beta',0),('idle','Tanpa Jadwal',0),('legacy','Legacy',1)"
      )
      .run();
    await db
      .prepare(
        "INSERT INTO outlets(id,name,business_id,no_rs,demo_only) VALUES('never','Belum dikunjungi','0001','RS-001',0),('second','Outlet Kedua','0002','RS-002',0),('legacy','Legacy Outlet','0003','RS-003',1)"
      )
      .run();
    await db
      .prepare(
        "INSERT INTO products(id,name) VALUES('p','Produk Awal'),('keep','Produk Aktif')"
      )
      .run();
    for (const [i, [id, role, sf]] of [
      ["owner", "owner", null],
      ["admin", "admin", null],
      ["sup-a", "supervisor", null],
      ["sup-b", "supervisor", null],
      ["sf-a", "sales_force", "A"],
      ["sf-b", "sales_force", "B"],
    ].entries()) {
      const token = String(i + 1).repeat(64);
      tokens[(demo ? "demo-" : "") + id] = (demo ? "demo." : "") + token;
      await db
        .prepare(
          "INSERT INTO users(id,display_name,status,role,sales_force_id) VALUES(?,?,'active',?,?)"
        )
        .bind(id, id, role, sf)
        .run();
      if (!demo)
        await db
          .prepare(
            "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES(?,?)"
          )
          .bind(id, String(100 + i))
          .run();
      await db
        .prepare(
          "INSERT INTO web_sessions(token_hash,user_id,created_at,expires_at,demo_mode) VALUES(?,?,?,?,?)"
        )
        .bind(
          await hashToken((demo ? "demo." : "") + token),
          id,
          Date.now(),
          Date.now() + 3600000,
          demo ? 1 : 0
        )
        .run();
    }
    await db
      .prepare(
        "INSERT INTO sales_force_supervisors(sales_force_id,supervisor_user_id) VALUES('A','sup-a'),('idle','sup-a'),('B','sup-b')"
      )
      .run();
  }
  const req = (
    path,
    who = "owner",
    body,
    method = body ? "POST" : "GET",
    env = f.env
  ) =>
    app.request(
      "https://example.test" + path,
      {
        method,
        headers: {
          ...(tokens[who] ? { Authorization: `Bearer ${tokens[who]}` } : {}),
          "Content-Type": "application/json",
          "Idempotency-Key": crypto.randomUUID(),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
      env
    );
  const row = async (id) => {
    const r = await f.real
      .prepare("SELECT * FROM visit_schedules WHERE id=?")
      .bind(id)
      .first();
    return {
      id: r.id,
      expected: {
        salesForceId: r.sales_force_id,
        outletId: r.outlet_id,
        weekday: r.weekday,
        updatedAt: r.updated_at,
      },
    };
  };
  const pause = () => {
    let enter, release;
    const entered = new Promise((r) => (enter = r)),
      wait = new Promise((r) => (release = r));
    return {
      entered,
      release,
      db: {
        prepare: f.real.prepare.bind(f.real),
        withSession: f.real.withSession.bind(f.real),
        batch: async (statements) => {
          enter();
          await wait;
          return f.real.batch(statements);
        },
      },
    };
  };
  return { ...f, req, bulk: makeBulk, row, pause, tokens };
}
test("new management preflights permit PATCH/DELETE only at their intended destinations and preserve legacy method denials", async () => {
  const app = createApp(),
    origin = "https://allowed.example";
  for (const [path, method, status] of [
    ["/schedule-management/s1", "PATCH", 204],
    ["/schedule-management/s1", "DELETE", 204],
    ["/admin/products/p", "PATCH", 204],
    ["/admin/products/p", "DELETE", 403],
    ["/visits", "DELETE", 403],
    ["/visits", "PATCH", 403],
    ["/unknown", "PATCH", 403],
  ]) {
    const response = await app.request(
      path,
      {
        method: "OPTIONS",
        headers: {
          Origin: origin,
          "Access-Control-Request-Method": method,
          "Access-Control-Request-Headers": "authorization,content-type",
        },
      },
      { WEB_ORIGINS: origin }
    );
    assert.equal(response.status, status, path + " " + method);
  }
});
test("delegated bounded assignment, advisory preview, canonical retries and minimal never-visited outlet selection do not widen Directory", async (t) => {
  const f = await fixture(t),
    { real: db, req, bulk } = f;
  for (const who of ["missing", "sf-a"]) {
    assert.equal(
      (await req("/schedule-management/outlets", who)).status,
      who === "missing" ? 401 : 403
    );
    assert.equal(
      (await req("/schedule-management/bulk", who, bulk())).status,
      who === "missing" ? 401 : 403
    );
  }
  const options = await (
    await req("/schedule-management/outlets?q=Belum&salesForceId=A", "sup-a")
  ).json();
  assert.equal(options.items.length, 1);
  assert.deepEqual(
    Object.keys(options.items[0]).toSorted(),
    ["businessId", "id", "name", "noRs", "weekdays"].toSorted()
  );
  assert.equal(options.items[0].businessId, "0001");
  const before = await (await req("/outlets?view=directory", "sup-a")).json();
  assert.equal(before.total, 0);
  const input = bulk("A", ["never", "second"], [1, 7]);
  const preview = await (
    await req("/schedule-management/preview", "sup-a", input)
  ).json();
  assert.deepEqual(preview, { requested: 4, created: 4, existing: 0 });
  const result = await req("/schedule-management/bulk", "sup-a", input);
  assert.equal(result.status, 200, await result.clone().text());
  assert.equal((await result.json()).changed, 4);
  const replay = await (
    await req("/schedule-management/bulk", "sup-a", {
      ...input,
      outletIds: ["second", "never"],
      weekdays: [7, 1],
    })
  ).json();
  assert.equal(replay.replayed, true);
  assert.equal(replay.changed, 4);
  const duplicate = await (
    await req("/schedule-management/bulk", "sup-a", {
      ...input,
      requestId: crypto.randomUUID(),
    })
  ).json();
  assert.equal(duplicate.changed, 0);
  assert.equal(duplicate.existing, 4);
  assert.equal(await count(db, "visit_schedules"), 4);
  assert.equal(await count(db, "visit_schedule_audit"), 4);
  const audit = await db
    .prepare("SELECT * FROM visit_schedule_audit LIMIT 1")
    .first();
  assert.equal(audit.actor_user_id, "sup-a");
  assert.equal(audit.actor_role, "supervisor");
  assert.equal(audit.batch_id, input.requestId);
  assert.equal(audit.before_state, null);
  assert.equal(JSON.parse(audit.after_state).salesForceId, "A");
  assert.ok(!JSON.stringify(audit).includes(f.tokens["sup-a"]));
  assert.equal(
    (await req("/schedule-management/bulk", "sup-a", bulk("B"))).status,
    403
  );
  assert.equal(
    (await req("/schedule-management/bulk", "owner", bulk("A", ["legacy"])))
      .status,
    409
  );
  assert.equal(
    (
      await req("/schedule-management/bulk", "owner", {
        ...bulk(),
        actorUserId: "owner",
      })
    ).status,
    400
  );
  assert.equal(
    (await req("/outlets/never?view=monitoring", "sup-a")).status,
    404
  );
  assert.equal(
    (await (await req("/outlets?view=directory", "sup-a")).json()).total,
    0
  );
  assert.equal(await count(db, "operational_write_context"), 0);
});
test("edits validate live source AND destination, optimistic snapshots and explicit deletions retain histories, IDs and immutable audits; Bot create is audited", async (t) => {
  const f = await fixture(t),
    { real: db, req, bulk, row } = f;
  await req("/schedule-management/bulk", "owner", bulk());
  const r = await db.prepare("SELECT id FROM visit_schedules").first(),
    old = await row(r.id);
  const edit = {
    requestId: crypto.randomUUID(),
    expected: old.expected,
    salesForceId: "B",
    outletId: "second",
    weekday: 7,
  };
  assert.equal(
    (await req("/schedule-management/" + r.id, "sup-a", edit, "PATCH")).status,
    403
  );
  assert.equal(
    (await req("/schedule-management/" + r.id, "sup-b", edit, "PATCH")).status,
    403
  );
  assert.equal(
    (await req("/schedule-management/" + r.id, "owner", edit, "PATCH")).status,
    200
  );
  assert.equal(
    (
      await (
        await req("/schedule-management/" + r.id, "owner", edit, "PATCH")
      ).json()
    ).replayed,
    true
  );
  assert.equal(
    (
      await req(
        "/schedule-management/" + r.id,
        "owner",
        { ...edit, requestId: crypto.randomUUID() },
        "PATCH"
      )
    ).status,
    409
  );
  const moved = await row(r.id);
  assert.equal(moved.expected.salesForceId, "B");
  assert.ok(moved.expected.updatedAt > old.expected.updatedAt);
  assert.equal(
    (
      await req(
        "/schedule-management/" + r.id,
        "sup-a",
        { requestId: crypto.randomUUID(), expected: moved.expected },
        "DELETE"
      )
    ).status,
    403
  );
  await db
    .prepare(
      "INSERT INTO visits(id,sales_force_id,outlet_id,visited_at,submission_channel) VALUES('history','B','second',1,'web')"
    )
    .run();
  await db
    .prepare(
      "INSERT INTO stock_reports(id,outlet_id,reporter_sales_force_id,visit_id,reported_at,submission_channel) VALUES('stock','second','B','history',1,'web')"
    )
    .run();
  await db
    .prepare("INSERT INTO stock_report_items VALUES('stock','p',17)")
    .run();
  const remove = { requestId: crypto.randomUUID(), expected: moved.expected };
  assert.equal(
    (await req("/schedule-management/" + r.id, "sup-b", remove, "DELETE"))
      .status,
    200
  );
  assert.equal(
    (
      await (
        await req("/schedule-management/" + r.id, "sup-b", remove, "DELETE")
      ).json()
    ).replayed,
    true
  );
  assert.equal(await count(db, "visits"), 1);
  assert.equal(await count(db, "stock_reports"), 1);
  assert.equal(
    (
      await db
        .prepare(
          "SELECT quantity FROM stock_report_items WHERE stock_report_id='stock'"
        )
        .first()
    ).quantity,
    17
  );
  assert.equal(await count(db, "visit_schedule_audit"), 3);
  const last = await db
    .prepare("SELECT * FROM visit_schedule_audit WHERE action='delete'")
    .first();
  assert.equal(JSON.parse(last.before_state).id, r.id);
  assert.equal(last.after_state, null);
  await assert.rejects(
    db.prepare("DELETE FROM visit_schedule_audit").run(),
    /Immutable/
  );
  await assert.rejects(
    db.prepare("UPDATE visit_schedule_audit SET actor_role='admin'").run(),
    /Immutable/
  );
  const bot = await new ScheduleOperations(db).create(
    { telegramUserId: "100" },
    { salesForceId: "A", outletId: "never", weekday: 2 }
  );
  assert.equal(bot.ok, true, JSON.stringify(bot));
  assert.equal(await count(db, "visit_schedule_audit"), 4);
  assert.equal(await count(db, "operational_write_context"), 0);
});
test("assignment/session/status/role changes at the actual D1 batch boundary revoke writes and never leave mutations, receipts or audits", async (t) => {
  const f = await fixture(t),
    { req, bulk, real: db } = f;
  const races = [
    [
      "UPDATE sales_force_supervisors SET supervisor_user_id='sup-b' WHERE sales_force_id='A'",
      "UPDATE sales_force_supervisors SET supervisor_user_id='sup-a' WHERE sales_force_id='A'",
    ],
    [
      "UPDATE users SET status='disabled' WHERE id='sup-a'",
      "UPDATE users SET status='active' WHERE id='sup-a'",
    ],
    [
      "UPDATE users SET role='sales_force',sales_force_id='idle' WHERE id='sup-a'",
      "UPDATE users SET role='supervisor',sales_force_id=NULL WHERE id='sup-a'",
    ],
    [
      "UPDATE web_sessions SET revoked_at=1 WHERE user_id='sup-a'",
      "UPDATE web_sessions SET revoked_at=NULL WHERE user_id='sup-a'",
    ],
    [
      "UPDATE database_metadata SET realm='demo' WHERE singleton=1",
      "UPDATE database_metadata SET realm='real' WHERE singleton=1",
    ],
  ];
  for (const [change, restore] of races) {
    const pause = f.pause(),
      pending = req("/schedule-management/bulk", "sup-a", bulk(), "POST", {
        ...f.env,
        DB: pause.db,
      });
    await pause.entered;
    await db.prepare(change).run();
    pause.release();
    assert.equal((await pending).status, 403, change);
    await db.prepare(restore).run();
    assert.equal(await count(db, "visit_schedules"), 0);
    assert.equal(await count(db, "visit_schedule_audit"), 0);
    assert.equal(await count(db, "operational_mutation_receipts"), 0);
    assert.equal(await count(db, "operational_write_context"), 0);
  }
});
test("audit failure rolls the whole bounded batch back; concurrent duplicate/overlapping submissions commit exactly one row/audit per real creation", async (t) => {
  const f = await fixture(t),
    { real: db, req, bulk } = f;
  await db
    .prepare(
      "CREATE TRIGGER reject_test_audit BEFORE INSERT ON visit_schedule_audit WHEN NEW.outlet_id='second' BEGIN SELECT RAISE(ABORT,'Synthetic audit failure'); END"
    )
    .run();
  assert.equal(
    (
      await req(
        "/schedule-management/bulk",
        "owner",
        bulk("A", ["never", "second"], [1, 2])
      )
    ).status,
    503
  );
  for (const table of [
    "visit_schedules",
    "visit_schedule_audit",
    "operational_mutation_receipts",
    "operational_write_context",
  ])
    assert.equal(await count(db, table), 0, table);
  await db.prepare("DROP TRIGGER reject_test_audit").run();
  const input = bulk("A", ["never", "second"], [1, 2]);
  const replies = await Promise.all([
    req("/schedule-management/bulk", "owner", input),
    req("/schedule-management/bulk", "owner", input),
    req("/schedule-management/bulk", "owner", {
      ...input,
      requestId: crypto.randomUUID(),
    }),
  ]);
  assert.deepEqual(
    replies.map((r) => r.status),
    [200, 200, 200]
  );
  const bodies = await Promise.all(replies.map((r) => r.json()));
  assert.equal(bodies.filter((b) => b.replayed).length, 1);
  assert.equal(
    bodies.filter((b) => !b.replayed).reduce((n, b) => n + b.changed, 0),
    4
  );
  assert.equal(await count(db, "visit_schedules"), 4);
  assert.equal(await count(db, "visit_schedule_audit"), 4);
});
test("weekly workload includes zero-schedule members, bounded independent pages and truthful full-result weekday totals scoped to live teams and realm", async (t) => {
  const f = await fixture(t),
    { real: db, req, bulk } = f;
  await req(
    "/schedule-management/bulk",
    "owner",
    bulk("A", ["never", "second"], [1, 7])
  );
  await req("/schedule-management/bulk", "owner", bulk("B", ["never"], [3]));
  let page = await (await req("/schedule-management/workload", "sup-a")).json();
  assert.equal(page.total, 2);
  assert.equal(page.weeklyTotal, 4);
  assert.deepEqual(page.days, [2, 0, 0, 0, 0, 0, 2]);
  assert.deepEqual(
    page.items.find((r) => r.id === "idle").days,
    [0, 0, 0, 0, 0, 0, 0]
  );
  assert.equal(
    page.items.some((r) => r.id === "B"),
    false
  );
  for (let i = 0; i < 27; i++)
    await db
      .prepare("INSERT INTO sales_force(id,name) VALUES(?,?)")
      .bind("extra" + i, "Tambahan " + i)
      .run();
  page = await (await req("/schedule-management/workload?page=1000000")).json();
  assert.equal(page.total, 30);
  assert.equal(page.page, 2);
  assert.equal(page.items.length, 5);
  assert.equal(page.weeklyTotal, 5);
  assert.deepEqual(page.days, [2, 0, 1, 0, 0, 0, 2]);
  const lookup = await (
    await req("/schedule-management/sales-force?q=Tambahan")
  ).json();
  assert.equal(lookup.items.length, 25);
  assert.ok(lookup.next);
  const next = await (
    await req(
      "/schedule-management/sales-force?" +
        new URLSearchParams({ q: "Tambahan", after: lookup.next })
    )
  ).json();
  assert.equal(next.items.length, 2);
  await db
    .prepare(
      "UPDATE sales_force_supervisors SET supervisor_user_id='sup-b' WHERE sales_force_id='A'"
    )
    .run();
  page = await (await req("/schedule-management/workload", "sup-a")).json();
  assert.equal(page.weeklyTotal, 0);
  assert.equal(page.total, 1);
});
test("product administration is Owner/Admin-only, normalized/paged/sorted, status/revision checked, immutable and historical-safe; inactive selectors and atomic Web reporting reject dormant drafts", async (t) => {
  const f = await fixture(t),
    { real: db, req, bulk } = f;
  for (const who of ["sup-a", "sf-a"])
    for (const [path, body, method] of [
      [
        "/admin/products",
        { requestId: crypto.randomUUID(), name: "X" },
        "POST",
      ],
      [
        "/admin/products/p",
        { requestId: crypto.randomUUID(), name: "X", expectedRevision: 0 },
        "PATCH",
      ],
      [
        "/admin/products/p/status",
        { requestId: crypto.randomUUID(), active: false, expectedRevision: 0 },
        "PATCH",
      ],
    ])
      assert.equal((await req(path, who, body, method)).status, 403);
  assert.equal(
    (
      await req("/admin/products", "owner", {
        requestId: crypto.randomUUID(),
        name: "   ",
      })
    ).status,
    400
  );
  assert.equal(
    (
      await req("/admin/products", "owner", {
        requestId: crypto.randomUUID(),
        name: "X",
        id: "spoof",
      })
    ).status,
    400
  );
  const creation = {
    requestId: crypto.randomUUID(),
    name: "  Produk   Baru  ",
  };
  assert.equal((await req("/admin/products", "admin", creation)).status, 200);
  const products = await (await req("/admin/products?q=Produk Baru")).json();
  assert.equal(products.items.length, 1);
  const p = products.items[0];
  assert.equal(p.name, "Produk Baru");
  assert.equal(p.active, true);
  assert.match(p.id, /^product:/);
  const rename = {
    requestId: crypto.randomUUID(),
    expectedRevision: 0,
    name: "Nama Baru",
  };
  assert.equal(
    (await req("/admin/products/" + p.id, "owner", rename, "PATCH")).status,
    200
  );
  assert.equal(
    (
      await (
        await req("/admin/products/" + p.id, "owner", rename, "PATCH")
      ).json()
    ).replayed,
    true
  );
  assert.equal(
    (
      await req(
        "/admin/products/" + p.id,
        "owner",
        { ...rename, requestId: crypto.randomUUID(), name: "Stale" },
        "PATCH"
      )
    ).status,
    409
  );
  await req("/schedule-management/bulk", "owner", bulk());
  const input = {
      outletId: "never",
      visitedAt: new Date().toISOString(),
      ...visitReport,
      stockReport: {
        reportedAt: new Date().toISOString(),
        items: [{ productId: p.id, quantity: 0 }],
      },
    },
    key = crypto.randomUUID();
  const send = () =>
    createApp().request(
      "/visits",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${f.tokens["sf-a"]}`,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify(input),
      },
      f.env
    );
  assert.equal((await send()).status, 201);
  const history = await db.prepare("SELECT * FROM stock_report_items").all();
  assert.equal(
    (
      await req(
        "/admin/products/" + p.id + "/status",
        "owner",
        { requestId: crypto.randomUUID(), expectedRevision: 1, active: false },
        "PATCH"
      )
    ).status,
    200
  );
  assert.equal(
    (await send()).status,
    200,
    "committed retry remains truthful after deactivation"
  );
  for (const path of ["/products", "/products?view=page&limit=25&offset=0"]) {
    const body = await (await req(path, "sf-a")).json();
    assert.equal(
      (Array.isArray(body) ? body : body.items).some((r) => r.id === p.id),
      false
    );
  }
  assert.deepEqual(
    (await db.prepare("SELECT * FROM stock_report_items").all()).results,
    history.results
  );
  const visits = await count(db, "visits"),
    reports = await count(db, "stock_reports");
  assert.equal((await req("/visits", "sf-a", input)).status, 400);
  assert.equal(await count(db, "visits"), visits);
  assert.equal(await count(db, "stock_reports"), reports);
  await assert.rejects(
    db
      .prepare(
        "INSERT INTO stock_report_items(stock_report_id,product_id,quantity) VALUES(?,?,1)"
      )
      .bind("nonexistent-report", p.id)
      .run(),
    /Inactive product/
  );
  const inactive = await (
    await req(
      "/admin/products?status=inactive&sort=updatedAt&direction=desc&page=999"
    )
  ).json();
  assert.equal(inactive.total, 1);
  assert.equal(inactive.page, 1);
  assert.equal(inactive.items[0].id, p.id);
  assert.equal(
    (
      await req(
        "/admin/products/" + p.id + "/status",
        "admin",
        { requestId: crypto.randomUUID(), expectedRevision: 2, active: true },
        "PATCH"
      )
    ).status,
    200
  );
  assert.ok(
    (await (await req("/products", "sf-a")).json()).some((r) => r.id === p.id)
  );
  assert.equal(await count(db, "product_master_audit"), 4);
  await assert.rejects(
    db.prepare("DELETE FROM product_master_audit").run(),
    /Immutable/
  );
});
test("product eligibility is rechecked inside combined persistence, not just prevalidation; product authority is also live at mutation time", async (t) => {
  const f = await fixture(t),
    { real: db, req, bulk } = f;
  await req("/schedule-management/bulk", "owner", bulk());
  let pause = f.pause();
  let pending = req(
    "/visits",
    "sf-a",
    {
      outletId: "never",
      visitedAt: new Date().toISOString(),
      ...visitReport,
      stockReport: {
        reportedAt: new Date().toISOString(),
        items: [{ productId: "p", quantity: 9 }],
      },
    },
    "POST",
    { ...f.env, DB: pause.db }
  );
  await pause.entered;
  await db.prepare("UPDATE products SET active=0 WHERE id='p'").run();
  pause.release();
  assert.equal((await pending).status, 400);
  assert.equal(await count(db, "visits"), 0);
  assert.equal(await count(db, "stock_reports"), 0);
  assert.equal(await count(db, "stock_report_items"), 0);
  pause = f.pause();
  pending = req(
    "/admin/products",
    "admin",
    { requestId: crypto.randomUUID(), name: "Should Not Exist" },
    "POST",
    { ...f.env, DB: pause.db }
  );
  await pause.entered;
  await db.prepare("UPDATE users SET role='supervisor' WHERE id='admin'").run();
  pause.release();
  assert.equal((await pending).status, 403);
  assert.equal(await count(db, "product_master_audit"), 0);
});
test("Real and Demo identical IDs/tokens/request IDs remain isolated; read-only, disabled Demo and missing binding never fall back to Real", async (t) => {
  const f = await fixture(t),
    { req, bulk, real, demo } = f;
  const input = bulk();
  assert.equal(
    (await req("/schedule-management/bulk", "demo-owner", input)).status,
    200
  );
  assert.equal(await count(real, "visit_schedules"), 0);
  assert.equal(await count(demo, "visit_schedules"), 1);
  assert.equal(
    (await req("/schedule-management/bulk", "owner", input)).status,
    200
  );
  assert.equal(await count(real, "visit_schedules"), 1);
  assert.equal(
    (
      await req(
        "/admin/products/p/status",
        "demo-owner",
        { requestId: crypto.randomUUID(), expectedRevision: 0, active: false },
        "PATCH"
      )
    ).status,
    200
  );
  assert.equal(
    (await real.prepare("SELECT active FROM products WHERE id='p'").first())
      .active,
    1
  );
  assert.equal(
    (await demo.prepare("SELECT active FROM products WHERE id='p'").first())
      .active,
    0
  );
  for (const env of [
    { ...f.env, DEMO_WRITE_ENABLED: "false" },
    { ...f.env, APP_ENV: "production" },
    { ...f.env, DEMO_DB: undefined },
  ]) {
    const result = await req(
      "/schedule-management/bulk",
      "demo-owner",
      bulk("A", ["second"]),
      "POST",
      env
    );
    assert.ok([401, 403, 503].includes(result.status), await result.text());
  }
  assert.equal(await count(real, "visit_schedules"), 1);
  assert.equal(await count(demo, "visit_schedules"), 1);
  assert.equal(await count(demo, "product_master_audit"), 1);
});
test("Bot new selections reject inactive IDs; deactivated review recovers only invalid stock choices without losing Visit answers or active quantities", async (t) => {
  const f = await fixture(t),
    { real: db, req, bulk } = f;
  await req("/schedule-management/bulk", "owner", bulk());
  for (let i = 0; i < 50; i++)
    await db
      .prepare("INSERT INTO products(id,name) VALUES(?,?)")
      .bind("extra-" + String(i).padStart(2, "0"), "Produk Halaman " + i)
      .run();
  await req("/admin/products", "owner", {
    requestId: crypto.randomUUID(),
    name: "Produk Terbaru",
  });
  const wizard = new VisitWizard(db),
    actor = { telegramUserId: "104" };
  let messageId = 1,
    result;
  const call = async (action, value) =>
    (result = await wizard.handle(actor, {
      action,
      value,
      messageId: messageId++,
    }));
  await call("start");
  await call("answer", "0001");
  for (const [field] of visitQuestions)
    await call(
      "answer",
      typeof visitReport[field] === "boolean"
        ? visitReport[field]
          ? "Y"
          : "N"
        : String(visitReport[field])
    );
  assert.equal(result.data.draft.step, "stockChoice", JSON.stringify(result));
  await call("answer", "Ya");
  const firstPage = result.data.draft.payload.stockCatalog.map((p) => p.id);
  assert.equal(firstPage.length, 25);
  assert.ok(result.data.draft.payload.stockCatalogNext);
  await call("answer", "/produklanjut");
  assert.equal(result.data.draft.payload.stockCatalog.length, 25);
  assert.equal(
    result.data.draft.payload.stockCatalog.some((p) =>
      firstPage.includes(p.id)
    ),
    false
  );
  await call("answer", "/cariproduk Produk Terbaru");
  assert.equal(result.data.draft.payload.stockCatalog.length, 1);
  assert.equal(
    result.data.draft.payload.stockCatalog[0].name,
    "Produk Terbaru"
  );
  await call("answer", "p 17");
  await call("answer", "keep 3");
  await call("answer", "/cariproduk Produk Awal");
  assert.equal(result.data.draft.payload.stockCatalog[0].id, "p");
  assert.equal(result.data.draft.payload.stockItems.length, 2);
  await call("answer", "Selesai");
  assert.equal(result.data.draft.step, "review");
  const before = result.data.draft.payload;
  await req(
    "/admin/products/p/status",
    "owner",
    { requestId: crypto.randomUUID(), expectedRevision: 0, active: false },
    "PATCH"
  );
  await call("confirm");
  assert.equal(result.data.notice, "product_inactive");
  assert.equal(result.data.draft.step, "stockItems");
  assert.deepEqual(result.data.draft.payload.stockItems, [
    { productId: "keep", quantity: 3 },
  ]);
  for (const [field] of visitQuestions)
    assert.equal(result.data.draft.payload[field], before[field], field);
  assert.equal(await count(db, "visits"), 0);
  assert.equal(await count(db, "stock_reports"), 0);
  await call("answer", "p 5");
  assert.equal(result.data.notice, "invalid_input");
  await call("answer", "Selesai");
  await call("confirm");
  assert.equal(result.data.draft.step, "submitted");
  assert.equal(await count(db, "visits"), 1);
  assert.equal(await count(db, "stock_reports"), 1);
  assert.deepEqual(
    (
      await db
        .prepare("SELECT product_id,quantity FROM stock_report_items")
        .all()
    ).results,
    [{ product_id: "keep", quantity: 3 }]
  );
});
test("Demo Bot persisted and read-only simulation drafts recover inactive products in their pinned session without touching Real", async (t) => {
  for (const writable of [true, false])
    await t.test(writable ? "persisted" : "simulation", async (child) => {
      const f = await fixture(child),
        { demo: db, req, bulk } = f;
      await req("/schedule-management/bulk", "demo-owner", bulk());
      const now = Date.now(),
        session = {
          key: crypto.randomUUID(),
          userId: "sf-a",
          salesForceId: "A",
          expiresAt: now + 3600000,
        },
        actor = { telegramUserId: "104" };
      await db
        .prepare(
          "INSERT INTO telegram_demo_sessions(telegram_user_id,user_id,created_at,expires_at,session_key) VALUES(?,?,?,?,?)"
        )
        .bind(
          actor.telegramUserId,
          session.userId,
          now,
          session.expiresAt,
          session.key
        )
        .run();
      const wizard = new VisitWizard(
        db,
        new DemoVisitStore(db, session, { writable, environment: "local" })
      );
      let messageId = 1,
        result;
      const call = async (action, value) =>
        (result = await wizard.handle(actor, {
          action,
          value,
          messageId: messageId++,
        }));
      await call("start");
      await call("answer", "0001");
      for (const [field] of visitQuestions)
        await call(
          "answer",
          typeof visitReport[field] === "boolean"
            ? visitReport[field]
              ? "Y"
              : "N"
            : String(visitReport[field])
        );
      await call("answer", "Ya");
      await call("answer", "p 17");
      await call("answer", "keep 3");
      await call("answer", "Selesai");
      const before = result.data.draft.payload;
      await req(
        "/admin/products/p/status",
        "demo-owner",
        { requestId: crypto.randomUUID(), expectedRevision: 0, active: false },
        "PATCH"
      );
      await call("confirm");
      assert.equal(result.data.notice, "product_inactive");
      assert.equal(result.data.draft.step, "stockItems");
      assert.deepEqual(result.data.draft.payload.stockItems, [
        { productId: "keep", quantity: 3 },
      ]);
      for (const [field] of visitQuestions)
        assert.equal(result.data.draft.payload[field], before[field], field);
      assert.equal(
        result.data.draft.payload.stockCatalog.some((p) => p.id === "p"),
        false
      );
      await call("answer", "Selesai");
      await call("confirm");
      assert.equal(result.data.draft.step, "submitted");
      assert.equal(await count(db, "visits"), writable ? 1 : 0);
      assert.equal(await count(db, "stock_reports"), writable ? 1 : 0);
      assert.equal(await count(f.real, "visits"), 0);
      assert.equal(await count(f.real, "stock_reports"), 0);
    });
});
