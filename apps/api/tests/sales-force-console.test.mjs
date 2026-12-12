import assert from "node:assert/strict";
import { test } from "node:test";

import { createApp } from "../src/index.ts";
import { hashToken } from "../src/web-auth.ts";
import { dualD1 } from "./helpers/dual-d1.mjs";
const count = async (db, table) =>
  (await db.prepare(`SELECT count(*) n FROM ${table}`).first()).n;
const groupPayload = (
  outlet,
  target = "A",
  days = outlet.schedules.map((s) => s.weekday),
  sf = "A"
) => ({
  requestId: crypto.randomUUID(),
  salesForceId: sf,
  outletId: outlet.id,
  targetSalesForceId: target,
  weekdays: days,
  expected: outlet.schedules,
});
async function setup(t) {
  const f = await dualD1(t),
    app = createApp(),
    tokens = {};
  for (const [demo, db] of [
    [false, f.real],
    [true, f.demo],
  ]) {
    await db
      .prepare(
        "INSERT INTO sales_force(id,name,demo_only) VALUES('A','Alpha',0),('B','Beta',0),('idle','Kosong',0),('legacy','Legacy',1)"
      )
      .run();
    await db
      .prepare(
        "INSERT INTO outlets(id,name,business_id,no_rs,demo_only) VALUES('x','Outlet X','000X','RS-X',0),('y','Outlet Y','000Y','RS-Y',0),('legacy','Legacy','000L','RS-L',1)"
      )
      .run();
    await db
      .prepare("INSERT INTO products(id,name) VALUES('p','Produk')")
      .run();
    for (const [i, [id, role, sf, status]] of [
      ["owner", "owner", null, "active"],
      ["admin", "admin", null, "active"],
      ["sup-a", "supervisor", null, "active"],
      ["sup-b", "supervisor", null, "active"],
      ["sf", "sales_force", "A", "active"],
      ["pending", null, "idle", "pending"],
    ].entries()) {
      const token = (demo ? "demo." : "") + String(i + 1).repeat(64);
      tokens[(demo ? "demo-" : "") + id] = token;
      await db
        .prepare(
          "INSERT INTO users(id,display_name,status,role,sales_force_id) VALUES(?,?,?,?,?)"
        )
        .bind(id, id === "sup-a" ? "Pengawas A" : id, status, role, sf)
        .run();
      if (!demo)
        await db
          .prepare(
            "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES(?,?)"
          )
          .bind(id, String(900 + i))
          .run();
      await db
        .prepare(
          "INSERT INTO web_sessions(token_hash,user_id,created_at,expires_at,demo_mode) VALUES(?,?,?,?,?)"
        )
        .bind(
          await hashToken(token),
          id,
          Date.now(),
          Date.now() + 3600000,
          demo ? 1 : 0
        )
        .run();
    }
    await db
      .prepare(
        "INSERT INTO sales_force_supervisors(sales_force_id,supervisor_user_id) VALUES('A','sup-a')"
      )
      .run();
  }
  const request = (
    path,
    who = "owner",
    body,
    method = body ? "POST" : "GET",
    env = f.env
  ) =>
    app.request(
      path,
      {
        method,
        headers: {
          Authorization: `Bearer ${tokens[who] ?? "invalid"}`,
          "Content-Type": "application/json",
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
      env
    );
  const bulk = async (
    sf = "A",
    outlets = ["x"],
    days = [1, 3],
    who = "owner"
  ) => {
    const r = await request("/schedule-management/bulk", who, {
      requestId: crypto.randomUUID(),
      salesForceId: sf,
      outletIds: outlets,
      weekdays: days,
    });
    assert.equal(r.status, 200, await r.clone().text());
  };
  const groups = async (sf = "A", who = "owner", query = "") => {
    const r = await request(
      "/admin/sales-force/outlet-assignments?" +
        new URLSearchParams({ id: sf }) +
        query,
      who
    );
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  return { ...f, request, bulk, groups, payload: groupPayload };
}
test("management view is opt-in, live Owner/Admin-only and realm-scoped; true global cards ignore current page/search/filters while rows show account, Supervisor and distinct outlet/weekly counts", async (t) => {
  const f = await setup(t),
    { request, bulk } = f;
  await bulk("A", ["x", "y"], [1, 3]);
  const read = async (q = "") => {
    const r = await request("/admin/sales-force?view=management" + q);
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  const page = await read();
  assert.deepEqual(page.summary, {
    total: 3,
    activeAccounts: 1,
    withoutSupervisor: 2,
    withoutOutlets: 2,
  });
  const a = page.items.find((r) => r.id === "A");
  assert.equal(a.supervisorName, "Pengawas A");
  assert.equal(a.accountStatus, "active");
  assert.equal(a.outletCount, 2);
  assert.equal(a.scheduleCount, 4);
  assert.ok(a.references.includes("schedule"));
  assert.ok(!page.items.some((r) => r.id === "legacy"));
  for (const [q, id] of [
    ["&account=active", "A"],
    ["&account=pending", "idle"],
    ["&account=unlinked", "B"],
    ["&supervisor=assigned", "A"],
    ["&outlet=assigned", "A"],
    ["&q=Beta", "B"],
  ]) {
    const result = await read(q);
    assert.deepEqual(
      result.items.map((r) => r.id),
      [id]
    );
    assert.deepEqual(result.summary, page.summary);
  }
  const legacy = await (await request("/admin/sales-force")).json();
  assert.ok("next" in legacy);
  assert.equal(legacy.summary, undefined);
  for (const who of ["sup-a", "sf"]) {
    assert.equal(
      (await request("/admin/sales-force?view=management", who)).status,
      403
    );
    assert.equal(
      (await request("/admin/sales-force/outlet-assignments?id=A", who)).status,
      403
    );
  }
  assert.equal(
    (
      await request(
        "/admin/sales-force?view=management&account=all&account=active"
      )
    ).status,
    400
  );
  assert.equal(
    (await request("/admin/sales-force?view=management&foo=bar")).status,
    400
  );
  for (let i = 0; i < 28; i++)
    await f.real
      .prepare("INSERT INTO sales_force(id,name) VALUES(?,?)")
      .bind("extra" + i, "Tambahan " + i)
      .run();
  const last = await read("&page=1000000");
  assert.equal(last.total, 31);
  assert.equal(last.page, 2);
  assert.equal(last.items.length, 6);
  assert.equal(last.summary.total, 31);
});
test("grouped outlet read pages whole outlet pairs, preserves business IDs/No RS and complete weekday CAS snapshots beyond 100 schedules", async (t) => {
  const f = await setup(t);
  for (let i = 0; i < 27; i++) {
    const id = "out-" + i;
    await f.real
      .prepare("INSERT INTO outlets(id,name,business_id,no_rs) VALUES(?,?,?,?)")
      .bind(id, "Outlet " + i, "000" + i, "RS" + i)
      .run();
    await f.bulk("A", [id], [1, 2, 3, 4, 5, 6, 7]);
  }
  const first = await f.groups();
  assert.equal(first.total, 27);
  assert.equal(first.items.length, 25);
  assert.equal(first.items[0].schedules.length, 7);
  assert.equal(typeof first.items[0].schedules[0].updatedAt, "number");
  const last = await f.groups("A", "owner", "&page=999");
  assert.equal(last.page, 2);
  assert.equal(last.items.length, 2);
  const search = await f.groups("A", "owner", "&q=00026");
  assert.equal(search.total, 1);
  assert.equal(search.items[0].businessId, "00026");
  assert.equal(search.items[0].noRs, "RS26");
  assert.equal(
    (await f.request("/admin/sales-force/outlet-assignments?id=missing"))
      .status,
    404
  );
});
test("group weekday replacement removes one day without changing retained IDs or unrelated outlets; duplicate retry is immutable and concurrent/stale snapshots reject", async (t) => {
  const f = await setup(t);
  await f.bulk("A", ["x"], [1, 3]);
  await f.bulk("A", ["y"], [2]);
  const original = (await f.groups()).items.find((r) => r.id === "x"),
    keep = original.schedules.find((s) => s.weekday === 1),
    input = f.payload(original, "A", [1, 5]);
  const saved = await f.request("/schedule-management/outlet", "owner", input);
  assert.equal(saved.status, 200, await saved.clone().text());
  assert.equal((await saved.json()).changed, 2);
  const current = (await f.groups()).items.find((r) => r.id === "x");
  assert.deepEqual(
    current.schedules.map((s) => s.weekday),
    [1, 5]
  );
  assert.deepEqual(
    current.schedules.find((s) => s.weekday === 1),
    keep
  );
  assert.equal(
    (await f.groups()).items.find((r) => r.id === "y").schedules.length,
    1
  );
  const audits = await count(f.real, "visit_schedule_audit");
  const replay = await f.request("/schedule-management/outlet", "owner", input);
  assert.equal(replay.status, 200, await replay.clone().text());
  assert.equal((await replay.json()).replayed, true);
  assert.equal(await count(f.real, "visit_schedule_audit"), audits);
  assert.equal(
    (
      await f.request("/schedule-management/outlet", "owner", {
        ...input,
        requestId: crypto.randomUUID(),
      })
    ).status,
    409
  );
  assert.equal(
    (
      await f.request("/schedule-management/outlet", "owner", {
        ...input,
        weekdays: [2],
      })
    ).status,
    409
  );
  assert.equal(await count(f.real, "operational_write_context"), 0);
  const concurrent = f.payload(current, "A", [2, 4]);
  const replies = await Promise.all([
    f.request("/schedule-management/outlet", "owner", concurrent),
    f.request("/schedule-management/outlet", "owner", {
      ...concurrent,
      requestId: crypto.randomUUID(),
    }),
  ]);
  assert.deepEqual(replies.map((r) => r.status).toSorted(), [200, 409]);
});
test("transfer rejects target conflicts atomically, then preserves original IDs, unrelated target days and all historical reports when the group is unassigned", async (t) => {
  const f = await setup(t);
  await f.bulk();
  await f.bulk("B", ["x"], [3, 5]);
  let original = (await f.groups()).items[0];
  assert.equal(
    (
      await f.request(
        "/schedule-management/outlet",
        "owner",
        f.payload(original, "B", [1, 3])
      )
    ).status,
    409
  );
  assert.equal((await f.groups()).items[0].schedules.length, 2);
  let target = (await f.groups("B")).items[0];
  assert.equal(
    (
      await f.request(
        "/schedule-management/outlet",
        "owner",
        f.payload(target, "B", [5], "B")
      )
    ).status,
    200
  );
  await f.real
    .prepare(
      "INSERT INTO visits(id,outlet_id,sales_force_id,visited_at,submission_channel) VALUES('historic','x','A',1,'web')"
    )
    .run();
  await f.real
    .prepare(
      "INSERT INTO stock_reports(id,outlet_id,reporter_sales_force_id,visit_id,reported_at,submission_channel) VALUES('report','x','A','historic',1,'web')"
    )
    .run();
  await f.real
    .prepare("INSERT INTO stock_report_items VALUES('report','p',42)")
    .run();
  assert.equal(
    (
      await f.request(
        "/supervisor-assignments",
        "owner",
        { salesForceId: "B", supervisorUserId: "sup-b" },
        "PUT"
      )
    ).status,
    200
  );
  const moved = await f.request(
    "/schedule-management/outlet",
    "owner",
    f.payload(original, "B", [1, 3])
  );
  assert.equal(moved.status, 200, await moved.clone().text());
  assert.equal((await f.groups()).total, 0);
  assert.equal(
    (await f.request("/outlets/x?view=monitoring", "sup-b")).status,
    404,
    "a transferred schedule does not grant another team the original reporter history"
  );
  assert.equal(
    (await f.request("/outlets/x?view=monitoring", "sup-a")).status,
    200,
    "actual historical Visits remain owned by the original assigned team"
  );
  target = (await f.groups("B")).items[0];
  assert.deepEqual(
    target.schedules.map((s) => s.weekday),
    [1, 3, 5]
  );
  for (const s of original.schedules)
    assert.ok(target.schedules.some((candidate) => candidate.id === s.id));
  const remove = f.payload(target, "B", [], "B");
  assert.equal(
    (await f.request("/schedule-management/outlet", "owner", remove)).status,
    200
  );
  assert.equal((await f.groups("B")).total, 0);
  assert.equal(await count(f.real, "outlets"), 3);
  assert.equal(await count(f.real, "visits"), 1);
  assert.equal(await count(f.real, "stock_reports"), 1);
  assert.equal(
    (
      await f.real
        .prepare(
          "SELECT quantity FROM stock_report_items WHERE stock_report_id='report'"
        )
        .first()
    ).quantity,
    42
  );
  assert.equal(
    (await f.request("/schedule-management/outlet", "owner", remove)).status,
    200
  );
  assert.equal(await count(f.real, "operational_write_context"), 0);
});
test("group mutations fail closed across teams/realms/read-only and recheck reassignment at the actual batch boundary; audit failure leaves no partial writes or receipts", async (t) => {
  const f = await setup(t);
  await f.bulk();
  const outlet = (await f.groups()).items[0],
    input = f.payload(outlet, "A", [2, 4]);
  assert.equal(
    (await f.request("/schedule-management/outlet", "sf", input)).status,
    403
  );
  assert.equal(
    (
      await f.request(
        "/schedule-management/outlet",
        "sup-a",
        f.payload(outlet, "B", [1, 3])
      )
    ).status,
    403
  );
  assert.equal(
    (
      await f.request("/schedule-management/outlet", "owner", {
        ...input,
        outletId: "legacy",
      })
    ).status,
    409
  );
  let enter, release;
  const entered = new Promise((r) => (enter = r)),
    wait = new Promise((r) => (release = r)),
    db = f.real,
    paused = {
      prepare: db.prepare.bind(db),
      withSession: db.withSession.bind(db),
      batch: async (s) => {
        enter();
        await wait;
        return db.batch(s);
      },
    };
  const pending = f.request(
    "/schedule-management/outlet",
    "sup-a",
    input,
    "POST",
    { ...f.env, DB: paused }
  );
  await entered;
  await db
    .prepare(
      "UPDATE sales_force_supervisors SET supervisor_user_id='sup-b' WHERE sales_force_id='A'"
    )
    .run();
  release();
  assert.equal((await pending).status, 403);
  assert.deepEqual((await f.groups()).items[0], outlet);
  const receipts = await count(db, "operational_mutation_receipts"),
    audits = await count(db, "visit_schedule_audit");
  await db
    .prepare(
      "CREATE TRIGGER test_fail_group BEFORE INSERT ON visit_schedule_audit WHEN NEW.action='delete' AND json_extract(NEW.before_state,'$.weekday')=3 BEGIN SELECT RAISE(ABORT,'Synthetic grouped audit failure'); END"
    )
    .run();
  assert.equal(
    (await f.request("/schedule-management/outlet", "owner", input)).status,
    503
  );
  assert.deepEqual((await f.groups()).items[0], outlet);
  assert.equal(await count(db, "operational_mutation_receipts"), receipts);
  assert.equal(await count(db, "visit_schedule_audit"), audits);
  assert.equal(await count(db, "operational_write_context"), 0);
  await f.bulk("A", ["x"], [1, 3], "demo-owner");
  const demoOutlet = (await f.groups("A", "demo-owner")).items[0];
  assert.equal(
    (
      await f.request(
        "/schedule-management/outlet",
        "demo-owner",
        f.payload(demoOutlet, "A", [2]),
        "POST",
        { ...f.env, DEMO_WRITE_ENABLED: "false" }
      )
    ).status,
    403
  );
  assert.equal(
    (
      await f.request(
        "/schedule-management/outlet",
        "demo-owner",
        f.payload(demoOutlet, "A", [2])
      )
    ).status,
    200
  );
  assert.deepEqual((await f.groups()).items[0], outlet);
});
test("existing master create/rename/reference-checked deletion protocol remains authoritative alongside the new reads and Supervisor updates synchronize the console", async (t) => {
  const f = await setup(t),
    mutate = async (action, body) => {
      const ticket = await (
        await f.request("/admin/sales-force/operations/new")
      ).json();
      return f.request("/admin/sales-force/" + action, "owner", {
        ...body,
        operationId: ticket.operationId,
      });
    };
  assert.equal(
    (await mutate("create", { id: "fresh", name: "Baru" })).status,
    201
  );
  assert.equal(
    (
      await mutate("rename", {
        id: "fresh",
        name: "Diubah",
        expectedName: "Baru",
      })
    ).status,
    200
  );
  assert.equal((await mutate("delete", { id: "A" })).status, 409);
  assert.equal((await mutate("delete", { id: "fresh" })).status, 200);
  const legacyCode = "legacy/" + ".".repeat(1500);
  await f.real
    .prepare("INSERT INTO sales_force(id,name) VALUES(?,?)")
    .bind(legacyCode, "Legacy panjang")
    .run();
  const legacy = await (
    await f.request(
      "/admin/sales-force?" +
        new URLSearchParams({ view: "management", id: legacyCode })
    )
  ).json();
  assert.equal(legacy.items.length, 1);
  assert.equal(legacy.items[0].id, legacyCode);
  assert.equal(
    (
      await mutate("rename", {
        id: legacyCode,
        name: "Tetap dapat dikelola",
        expectedName: "Legacy panjang",
      })
    ).status,
    200
  );
  assert.equal((await mutate("delete", { id: legacyCode })).status, 200);
  assert.equal(
    (
      await f.request(
        "/supervisor-assignments",
        "owner",
        { salesForceId: "B", supervisorUserId: "sup-a" },
        "PUT"
      )
    ).status,
    200
  );
  let data = await (
    await f.request("/admin/sales-force?view=management&id=B")
  ).json();
  assert.equal(data.items[0].supervisorName, "Pengawas A");
  assert.equal(
    (
      await f.request(
        "/supervisor-assignments",
        "owner",
        { salesForceId: "B", supervisorUserId: null },
        "PUT"
      )
    ).status,
    200
  );
  data = await (
    await f.request("/admin/sales-force?view=management&id=B")
  ).json();
  assert.equal(data.items[0].supervisorUserId, null);
});
