import assert from "node:assert/strict";
import { test } from "node:test";

import { createApp } from "../src/index.ts";
import { monitoringPeriod } from "../src/outlet-monitoring.ts";
import { hashToken } from "../src/web-auth.ts";
import { dualD1 } from "./helpers/dual-d1.mjs";

const at = Date.parse("2026-03-02T03:00:00Z"),
  month = Date.parse("2026-02-28T17:00:00Z");
test("outlet operational directory/dashboard use actual scoped D1 aggregates without expanding reference APIs", async (t) => {
  const { real: db, demo, env } = await dualD1(t),
    app = createApp(),
    tokens = {};
  t.mock.timers.enable({ apis: ["Date"], now: at });
  await db
    .prepare(
      "INSERT INTO sales_force(id,name) VALUES ('a','Alpha'),('a2','Alpha 2'),('b','Beta'),('idle','No schedules')"
    )
    .run();
  for (const [i, [id, role, sf]] of [
    ["owner", "owner", null],
    ["admin", "admin", null],
    ["super", "supervisor", null],
    ["other", "supervisor", null],
    ["empty", "supervisor", null],
    ["sf", "sales_force", "a"],
  ].entries()) {
    await db
      .prepare(
        "INSERT INTO users(id,display_name,status,role,sales_force_id) VALUES (?,?,'active',?,?)"
      )
      .bind(id, id, role, sf)
      .run();
    await db
      .prepare(
        "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES (?,?)"
      )
      .bind(id, String(800 + i))
      .run();
    tokens[id] = String(i + 1).repeat(64);
    await db
      .prepare(
        "INSERT INTO web_sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)"
      )
      .bind(await hashToken(tokens[id]), id, at, at + 86400000)
      .run();
  }
  await db
    .prepare(
      "INSERT INTO sales_force_supervisors(sales_force_id,supervisor_user_id) VALUES ('a','super'),('a2','super'),('idle','super'),('b','other')"
    )
    .run();
  const visit = async (
    id,
    outlet,
    sf,
    time,
    purchase,
    balance = null,
    cvm = null,
    voice = null,
    digital = null
  ) =>
    db
      .prepare(
        "INSERT INTO visits(id,outlet_id,sales_force_id,visited_at,submission_channel,total_purchase,digipos_balance,is_cvm_active,is_voice_active,is_digital_active,reporting_month,reporting_year) VALUES (?,?,?,?,'web',?,?,?,?,?,2,2025)"
      )
      .bind(id, outlet, sf, time, purchase, balance, cvm, voice, digital)
      .run();
  for (let i = 1; i <= 60; i++) {
    const id = `o${String(i).padStart(2, "0")}`;
    await db
      .prepare(
        "INSERT INTO outlets(id,name,business_id,no_rs) VALUES (?,?,?,?)"
      )
      .bind(
        id,
        `${i % 2 ? "Outlet" : "outlet"} ${String(i).padStart(2, "0")}`,
        i === 60 ? null : `000${i}`,
        i % 3 ? `08000${i}` : null
      )
      .run();
    if (i >= 2 && i <= 31) await visit(`v-${id}`, id, "a", at - 1000 * i, i);
  }
  for (const id of ["scheduled", "stock-only", "never"])
    await db
      .prepare("INSERT INTO outlets(id,name) VALUES (?,?)")
      .bind(id, id)
      .run();
  await db
    .prepare(
      "INSERT INTO outlets(id,name,demo_only) VALUES ('legacy','Legacy Demo',1)"
    )
    .run();
  await db
    .prepare(
      "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday) VALUES ('s1','a','o01',1),('s2','a','o01',2),('s3','a2','o01',1),('s4','b','o01',3),('scheduled','a','scheduled',1)"
    )
    .run();
  await visit("old", "o01", "a", month - 1, 10, 100, 0, 1, null);
  await visit("zero", "o01", "a", month, 0, 50, 0, 0, null);
  await visit("known", "o01", "a", at - 1000, 100, 500, 1, 1, 1);
  await visit("duplicate", "o01", "a", at, 20, 600, 1, 0, null);
  await visit("missing", "o01", "a2", at + 1000, null, null, null, 0, 1);
  await visit("secret", "o01", "b", at + 2000, 9999, 99999, 0, 1, 0);
  await db
    .prepare(
      "INSERT INTO products(id,name) VALUES ('000p','Produk Nol'),('p2','Produk Dua')"
    )
    .run();
  for (const [id, outlet, sf, linked] of [
    ["r1", "o01", "a", "known"],
    ["r2", "o01", "a2", null],
    ["private", "o01", "b", "secret"],
    ["unavailable", "o01", "a", "secret"],
    ["stock-only", "stock-only", "a", null],
  ])
    await db
      .prepare(
        "INSERT INTO stock_reports(id,outlet_id,reporter_sales_force_id,reported_at,submission_channel,visit_id) VALUES (?,?,?,?,'telegram',?)"
      )
      .bind(id, outlet, sf, at, linked)
      .run();
  await db
    .prepare(
      "INSERT INTO stock_report_items(stock_report_id,product_id,quantity) VALUES ('r1','000p',0),('r1','p2',3),('r2','p2',5)"
    )
    .run();
  const request = (path, who = "super", bindings = env) =>
    app.request(
      path,
      { headers: { Authorization: `Bearer ${tokens[who]}` } },
      bindings
    );
  const get = async (path, who = "super") => {
    const r = await request(path, who);
    assert.equal(r.status, 200, `${who} ${path}: ${r.status}`);
    return r.json();
  };
  const dir = (q = "", who = "super") =>
    get(`/outlets?view=directory${q ? `&${q}` : ""}`, who);
  const detail = (q = "", who = "super", id = "o01") =>
    get(`/outlets/${id}?view=monitoring${q ? `&${q}` : ""}`, who);
  await t.test(
    "Owner/Admin all realm outlets, Supervisor visited team only, Sales Force schedule/visit/stock union",
    async () => {
      for (const who of ["owner", "admin"])
        assert.equal((await dir("", who)).total, 63);
      assert.equal((await dir()).total, 31);
      assert.equal((await dir("", "empty")).total, 0);
      for (const path of [
        "/outlets?view=directory",
        ...["overview", "schedules", "visits", "stock"].map(
          (tab) => `/outlets/o01?view=monitoring&tab=${tab}`
        ),
      ])
        assert.equal((await app.request(path, {}, env)).status, 401);
      for (const tab of ["overview", "schedules", "visits", "stock"])
        assert.equal(
          (await request(`/outlets/o01?view=monitoring&tab=${tab}`, "empty"))
            .status,
          404
        );
      assert.equal((await dir("", "sf")).total, 33);
      for (const id of ["scheduled", "stock-only", "never", "legacy"]) {
        assert.equal(
          (await request(`/outlets/${id}?view=monitoring`)).status,
          404
        );
      }
      assert.equal(
        (await request("/outlets/never?view=monitoring", "sf")).status,
        404
      );
      assert.equal(
        (await get("/stock-reports/stock-only")).id,
        "stock-only",
        "stock-only report remains authorized independently of directory access"
      );
      assert.equal(
        (await request("/outlets?view=directory&salesForceId=b", "sf")).status,
        403
      );
      assert.equal((await dir("salesForceId=b")).total, 0);
      const light = await get("/outlets?view=page");
      assert.deepEqual(Object.keys(light.items[0]).toSorted(), [
        "businessId",
        "id",
        "name",
      ]);
    }
  );
  await t.test(
    "exact all-time visit counts, distinct current scheduled SF and latest authorized timestamp",
    async () => {
      const row = (await dir("q=o01")).items[0];
      assert.equal(row.businessId, "0001");
      assert.equal(row.noRs, "080001");
      assert.equal(row.totalVisits, 5);
      assert.equal(row.assignedSalesForceCount, 2);
      assert.equal(row.latestVisitAt, new Date(at + 1000).toISOString());
      assert.equal(row.visitedInPeriod, true);
      assert.equal((await dir("q=o01", "admin")).items[0].totalVisits, 6);
      assert.equal(
        (await dir("q=o01", "sf")).items[0].assignedSalesForceCount,
        1
      );
      assert.equal((await dir("q=scheduled", "sf")).items[0].totalVisits, 0);
    }
  );
  await t.test(
    "search, status, schedule and month filters apply globally before 25-row pagination",
    async () => {
      for (const q of ["q=Outlet+01", "q=0001", "q=080001"])
        assert.ok((await dir(q)).items.some((r) => r.id === "o01"));
      assert.equal((await dir("q=%27+OR+1%3D1+--")).total, 0);
      assert.equal(
        (await dir("period=previous")).items.find((r) => r.id === "o01")
          .visitedInPeriod,
        true
      );
      assert.equal((await dir("period=previous&status=visited")).total, 1);
      assert.equal((await dir("status=pending")).total, 0);
      assert.equal((await dir("scheduled=yes")).total, 1);
      assert.equal((await dir("scheduled=no")).total, 30);
      assert.equal(
        (await dir("period=custom&month=1&year=2025&status=pending")).total,
        31
      );
      const first = await dir(),
        second = await dir("page=2");
      assert.equal(first.items.length, 25);
      assert.equal(second.items.length, 6);
      assert.equal(second.total, 31);
      assert.equal(
        new Set([...first.items, ...second.items].map((r) => r.id)).size,
        31
      );
      assert.equal((await dir("page=4001")).page, 2);
    }
  );
  await t.test(
    "all seven sorts are global, stable, numeric/chronological, null-last and preserve identifier strings",
    async () => {
      const base = (
        await Promise.all([1, 2, 3].map((page) => dir(`page=${page}`, "admin")))
      ).flatMap((p) => p.items);
      for (const sort of [
        "name",
        "businessId",
        "noRs",
        "assignedSalesForceCount",
        "totalVisits",
        "latestVisitAt",
        "visitedInPeriod",
      ])
        for (const direction of ["asc", "desc"]) {
          const rows = (
            await Promise.all(
              [1, 2, 3].map((page) =>
                dir(`page=${page}&sort=${sort}&direction=${direction}`, "admin")
              )
            )
          ).flatMap((p) => p.items);
          assert.equal(new Set(rows.map((r) => r.id)).size, 63);
          const expected = base.toSorted((a, b) => {
            const x = a[sort],
              y = b[sort];
            if (x == null || x === "")
              return y == null || y === "" ? a.id.localeCompare(b.id) : 1;
            if (y == null || y === "") return -1;
            const value =
              typeof x === "number"
                ? x - y
                : typeof x === "boolean"
                  ? Number(x) - Number(y)
                  : x.toLowerCase().localeCompare(y.toLowerCase(), "en", {
                      numeric: sort === "businessId" || sort === "noRs",
                    });
            return (
              value * (direction === "asc" ? 1 : -1) || a.id.localeCompare(b.id)
            );
          });
          assert.deepEqual(
            rows.map((r) => r.id),
            expected.map((r) => r.id),
            `${sort} ${direction}`
          );
        }
      for (const q of [
        "sort=Detail",
        "direction=up",
        "page=0",
        "page=1&page=2",
        "period=all",
        "period=custom&month=13&year=2026",
        "q=%00",
        "supervisorId=other",
      ])
        assert.equal(
          (await request(`/outlets?view=directory&${q}`)).status,
          400,
          q
        );
    }
  );
  await t.test(
    "period metrics keep missing vs zero and latest snapshot never falls back to an older balance/activity",
    async () => {
      const d = await detail(),
        o = d.overview;
      assert.equal(d.outlet.businessId, "0001");
      assert.equal(o.totalVisits, 4);
      assert.equal(o.totalPurchase, 120);
      assert.equal(o.averagePurchase, 40);
      assert.equal(o.knownPurchases, 3);
      assert.equal(o.missingPurchases, 1);
      assert.equal(o.stockReports, 3);
      assert.equal(o.latest.reporter, "Alpha 2");
      assert.equal(o.latest.digiposBalance, null);
      assert.equal(o.latest.cvm, null);
      assert.equal(o.latest.voice, false);
      assert.equal(o.latest.digital, true);
      assert.equal(o.latest.visitedAt, new Date(at + 1000).toISOString());
      assert.equal(o.assignedSalesForceCount, 2);
      assert.deepEqual(o.weekdays, [1, 2]);
      const previous = (await detail("period=previous")).overview;
      assert.equal(previous.totalVisits, 1);
      assert.equal(previous.totalPurchase, 10);
      assert.equal(previous.latest.digiposBalance, null);
      const empty = (await detail("period=custom&month=1&year=2025")).overview;
      assert.equal(empty.totalVisits, 0);
      assert.equal(empty.totalPurchase, null);
      assert.equal(empty.averagePurchase, null);
      assert.deepEqual(empty.trend, []);
      const all = (await detail("period=all")).overview;
      assert.equal(all.totalVisits, 5);
      assert.equal(all.totalPurchase, 130);
      assert.equal(all.averagePurchase, 32.5);
      assert.deepEqual(
        (await detail("", "sf")).overview.latest.reporter,
        "Alpha"
      );
    }
  );
  await t.test(
    "chart buckets use WIB, distinguish zero/missing and bound all-time rendering",
    async () => {
      const o = (await detail()).overview;
      assert.deepEqual(
        o.trend.map((r) => r.bucket),
        ["2026-03-01", "2026-03-02"]
      );
      assert.equal(o.trend[0].total, 0);
      assert.equal(o.trend[0].known, 1);
      assert.equal(o.trend[1].known, 2);
      assert.equal(o.trend[1].reports, 3);
      assert.ok((await detail("period=all")).overview.trend.length <= 24);
      assert.equal(
        monitoringPeriod(
          { period: "previous" },
          Date.parse("2026-01-01T00:00:00+07:00")
        ).period.from,
        "2025-12-01"
      );
    }
  );
  await t.test(
    "weekly schedules are scoped, dated, duplicate-safe, sortable, paginated independently",
    async () => {
      const d = await detail("tab=schedules"),
        s = d.schedules;
      assert.equal(d.overview, undefined);
      assert.equal(d.reports, undefined);
      assert.equal(s.total, 3);
      assert.equal(
        s.items.find((r) => r.id === "s1").completedVisitId,
        "duplicate"
      );
      assert.equal(s.items.find((r) => r.id === "s2").completedVisitId, null);
      assert.equal(s.items[0].applicableDate, "2026-03-02");
      assert.deepEqual(s.days, [
        { weekday: 1, total: 2 },
        { weekday: 2, total: 1 },
      ]);
      assert.equal(
        (
          await detail(
            "tab=schedules&scheduleSort=salesForceId&scheduleDirection=desc"
          )
        ).schedules.items[0].salesForceId,
        "a2"
      );
      assert.equal((await detail("tab=schedules", "sf")).schedules.total, 2);
      assert.equal((await detail("tab=visits")).overview, undefined);
    }
  );
  await t.test(
    "stock rows are compact/lazy, all filters are server scoped, inaccessible visit IDs are redacted",
    async () => {
      const d = await detail("tab=stock"),
        r = d.reports;
      assert.equal(d.overview, undefined);
      assert.equal(d.schedules, undefined);
      assert.equal(r.total, 3);
      assert.ok(r.items.every((row) => row.items === undefined));
      assert.equal(r.items.find((row) => row.id === "r1").productCount, 2);
      assert.equal(
        r.items.find((row) => row.id === "unavailable").hasVisit,
        true
      );
      assert.equal(
        r.items.find((row) => row.id === "unavailable").visitId,
        null
      );
      assert.equal(
        (await detail("tab=stock&reportLinked=standalone")).reports.total,
        1
      );
      assert.equal((await detail("tab=stock&reportMember=b")).reports.total, 0);
      assert.equal(
        (await detail("tab=stock&reportFrom=2026-03-03")).reports.total,
        0
      );
      assert.equal(
        (await detail("tab=stock&reportTo=2026-03-01")).reports.total,
        0
      );
      const expanded = await get("/stock-reports/r1");
      assert.equal(
        expanded.items.find((i) => i.productId === "000p").quantity,
        0
      );
      assert.equal((await request("/stock-reports/private")).status, 404);
      const visits = await get(
        "/visits?view=page&outletId=o01&sort=stockReportCount&direction=desc"
      );
      assert.equal(visits.total, 5);
      assert.ok(visits.items.every((v) => v.salesForceId !== "b"));
    }
  );
  await t.test(
    "live assignments and disabled actors protect every new tab, not only identity",
    async () => {
      await db
        .prepare(
          "UPDATE sales_force_supervisors SET supervisor_user_id='other' WHERE sales_force_id='a'"
        )
        .run();
      assert.equal((await dir()).total, 1);
      assert.equal((await detail()).overview.totalVisits, 1);
      await db
        .prepare(
          "UPDATE sales_force_supervisors SET supervisor_user_id='other' WHERE sales_force_id='a2'"
        )
        .run();
      assert.equal((await dir()).total, 0);
      for (const tab of ["overview", "schedules", "visits", "stock"])
        assert.equal(
          (await request(`/outlets/o01?view=monitoring&tab=${tab}`)).status,
          404
        );
      await db
        .prepare(
          "UPDATE sales_force_supervisors SET supervisor_user_id='super' WHERE sales_force_id IN ('a','a2')"
        )
        .run();
      await db
        .prepare("UPDATE users SET status='disabled' WHERE id='super'")
        .run();
      assert.equal((await request("/outlets?view=directory")).status, 401);
      assert.equal((await request("/outlets/o01?view=monitoring")).status, 401);
      await db
        .prepare("UPDATE users SET status='active' WHERE id='super'")
        .run();
    }
  );
  await t.test(
    "separate Demo aggregates with colliding IDs; missing Demo context fails closed",
    async () => {
      await demo
        .prepare("INSERT INTO sales_force(id,name) VALUES ('a','Demo Alpha')")
        .run();
      await demo
        .prepare(
          "INSERT INTO users(id,display_name,role,status) VALUES ('super','Demo Supervisor','supervisor','active')"
        )
        .run();
      await demo
        .prepare(
          "INSERT INTO sales_force_supervisors(sales_force_id,supervisor_user_id) VALUES ('a','super')"
        )
        .run();
      await demo
        .prepare(
          "INSERT INTO outlets(id,name,business_id,no_rs) VALUES ('o01','Demo Outlet','000Demo','001Demo')"
        )
        .run();
      await demo
        .prepare(
          "INSERT INTO visits(id,outlet_id,sales_force_id,visited_at,submission_channel,total_purchase) VALUES ('known','o01','a',?,'web',0)"
        )
        .bind(at)
        .run();
      const login = await app.request(
        "/auth/demo/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: "super" }),
        },
        { ...env, DEMO_WRITE_ENABLED: "false" }
      );
      assert.equal(login.status, 200);
      tokens.demo = (await login.json()).token;
      assert.equal((await dir("", "demo")).total, 1);
      const d = await detail("", "demo");
      assert.equal(d.outlet.name, "Demo Outlet");
      assert.equal(d.overview.totalVisits, 1);
      assert.equal(d.overview.totalPurchase, 0);
      assert.equal(d.overview.averagePurchase, 0);
      assert.equal(
        (
          await request("/outlets/o01?view=monitoring", "demo", {
            ...env,
            DEMO_DB: undefined,
          })
        ).status,
        503
      );
      assert.equal((await detail()).overview.totalPurchase, 120);
    }
  );
  await t.test(
    "oversized monetary aggregates are explicitly unavailable, never rounded into claimed exact revenue",
    async () => {
      await visit("huge", "o01", "a", at - 2000, Number.MAX_SAFE_INTEGER);
      const o = (await detail()).overview;
      assert.equal(o.purchaseOverflow, true);
      assert.equal(o.totalPurchase, null);
      assert.equal(o.averagePurchase, null);
      await db.prepare("DELETE FROM visits WHERE id='huge'").run();
    }
  );
  await t.test(
    "existing indexes cover outlet histories; all historical reports/items and references remain intact",
    async () => {
      const captured = [];
      const observed = new Proxy(db, {
        get(target, key) {
          if (key === "prepare")
            return (text) => {
              const statement = target.prepare(text);
              if (!text.includes("WITH visible AS")) return statement;
              return new Proxy(statement, {
                get(stmt, method) {
                  if (method === "bind")
                    return (...params) => {
                      captured.push({ text, params });
                      return stmt.bind(...params);
                    };
                  const value = Reflect.get(stmt, method);
                  return typeof value === "function" ? value.bind(stmt) : value;
                },
              });
            };
          const value = Reflect.get(target, key);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      assert.equal(
        (
          await request("/outlets?view=directory&q=o01", "super", {
            ...env,
            DB: observed,
          })
        ).status,
        200
      );
      assert.equal(
        (
          await request("/outlets/o01?view=monitoring", "super", {
            ...env,
            DB: observed,
          })
        ).status,
        200
      );
      assert.ok(captured.length >= 8);
      for (const query of captured) {
        const plan = await db
          .prepare(`EXPLAIN QUERY PLAN ${query.text}`)
          .bind(...query.params)
          .all();
        assert.ok(
          plan.results.some((r) => r.detail.includes("INDEX")),
          JSON.stringify(plan.results)
        );
      }
      assert.equal(
        (await db.prepare("SELECT count(*) AS n FROM stock_reports").first()).n,
        5
      );
      assert.equal(
        (
          await db
            .prepare("SELECT count(*) AS n FROM stock_report_items")
            .first()
        ).n,
        3
      );
      assert.deepEqual(
        (await db.prepare("PRAGMA foreign_key_check").all()).results,
        []
      );
    }
  );
});
