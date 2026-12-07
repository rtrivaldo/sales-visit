import assert from "node:assert/strict";
import { test } from "node:test";

import * as XLSX from "@e965/xlsx";

import { createApp } from "../src/index.ts";
import { visitExportHeaders } from "../src/visit-export.ts";
import { hashToken } from "../src/web-auth.ts";
import { dualD1 } from "./helpers/dual-d1.mjs";

const key = (r, field, who) =>
  field === "reportingPeriod"
    ? [r.reportingYear, r.reportingMonth, r.reportingWeek]
    : field === "submissionChannel"
      ? [r.submissionChannel === "web" ? "Dashboard Web" : "Telegram Bot"]
      : field === "stockReportCount"
        ? [
            r.stockReportCount +
              (["owner", "admin"].includes(who) && r.id === "v004" ? 6 : 0),
          ]
        : [typeof r[field] === "string" ? r[field].toLowerCase() : r[field]];
const fields = [
  "outletName",
  "salesForceName",
  "visitedAt",
  "digiposBalance",
  "reportingPeriod",
  "totalPurchase",
  "submissionChannel",
  "stockReportCount",
];
test("Visit List sorting is global, numeric, deterministic, scoped and independent from Excel export on native D1", async (t) => {
  const { real: db, demo, env } = await dualD1(t),
    app = createApp(),
    tokens = {},
    records = [];
  await db
    .prepare(
      "INSERT INTO sales_force(id,name) VALUES ('SF1','alpha'),('SF2','ZULU')"
    )
    .run();
  for (const [id, role, sf] of [
    ["owner", "owner", null],
    ["admin", "admin", null],
    ["super", "supervisor", null],
    ["sf", "sales_force", "SF1"],
  ]) {
    await db
      .prepare(
        "INSERT INTO users(id,display_name,status,role,sales_force_id) VALUES (?,?,'active',?,?)"
      )
      .bind(id, id, role, sf)
      .run();
    await db
      .prepare(
        "INSERT INTO telegram_identities(user_id,telegram_user_id,first_name) VALUES (?,?,?)"
      )
      .bind(id, String(Object.keys(tokens).length + 101), id)
      .run();
    const token = String(Object.keys(tokens).length + 1).repeat(64);
    tokens[id] = token;
    await db
      .prepare(
        "INSERT INTO web_sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)"
      )
      .bind(await hashToken(token), id, Date.now(), Date.now() + 600000)
      .run();
  }
  await db
    .prepare(
      "INSERT INTO sales_force_supervisors(sales_force_id,supervisor_user_id) VALUES ('SF1','super')"
    )
    .run();
  const base = Date.parse("2026-11-02T00:00:00+07:00");
  for (let i = 1; i <= 55; i++) {
    const id = `v${String(i).padStart(3, "0")}`,
      outletId = `o${i}`,
      salesForceId = i <= 50 ? "SF1" : "SF2";
    const r = {
      id,
      outletId,
      salesForceId,
      outletName: `Outlet ${String(100 - i).padStart(3, "0")}`,
      salesForceName: i <= 50 ? "alpha" : "ZULU",
      visitedAt: base + i * 1000,
      digiposBalance: i === 1 ? null : (i % 7) * 10000 + i,
      reportingYear: i === 3 ? null : 2025 + Math.floor(i / 20),
      reportingMonth: i === 3 ? null : (i % 12) + 1,
      reportingWeek: i === 3 ? null : (i % 4) + 1,
      totalPurchase: i === 2 ? null : (i % 9) * 100000 + i,
      submissionChannel: i % 2 ? "web" : "telegram",
      stockReportCount: i % 4,
    };
    records.push(r);
    await db.batch([
      db
        .prepare("INSERT INTO outlets(id,name,business_id) VALUES (?,?,?)")
        .bind(outletId, r.outletName, `000${i}`),
      db
        .prepare(
          "INSERT INTO visits(id,outlet_id,sales_force_id,visited_at,submission_channel,digipos_balance,reporting_year,reporting_month,reporting_week,total_purchase,notes) VALUES (?,?,?,?,?,?,?,?,?,?,?)"
        )
        .bind(
          id,
          outletId,
          salesForceId,
          r.visitedAt,
          r.submissionChannel,
          r.digiposBalance,
          r.reportingYear,
          r.reportingMonth,
          r.reportingWeek,
          r.totalPurchase,
          `needle-${i}`
        ),
    ]);
    for (let j = 0; j < r.stockReportCount; j++)
      await db
        .prepare(
          "INSERT INTO stock_reports(id,outlet_id,reporter_sales_force_id,reported_at,submission_channel,visit_id) VALUES (?,?,?,?,?,?)"
        )
        .bind(`r${i}-${j}`, outletId, salesForceId, base, "web", id)
        .run();
  }
  // A legacy link from another reporter must never inflate own/team counts.
  for (let j = 0; j < 6; j++)
    await db
      .prepare(
        "INSERT INTO stock_reports(id,outlet_id,reporter_sales_force_id,reported_at,submission_channel,visit_id) VALUES (?,'o4','SF2',?,'web','v004')"
      )
      .bind(`foreign-${j}`, base)
      .run();
  const request = (path, who = "sf") =>
    app.request(
      path,
      { headers: { Authorization: `Bearer ${tokens[who]}` } },
      env
    );
  const get = async (q = "", who = "sf") => {
    const response = await request(`/visits?view=page&limit=25&${q}`, who);
    assert.equal(response.status, 200);
    return response.json();
  };
  const expected = (field, direction, who) =>
    records
      .filter(
        (r) => ["owner", "admin"].includes(who) || r.salesForceId === "SF1"
      )
      .toSorted((a, b) => {
        const x = key(a, field, who),
          y = key(b, field, who),
          missingX = x.some((v) => v === null),
          missingY = y.some((v) => v === null);
        if (missingX !== missingY) return missingX ? 1 : -1;
        for (let i = 0; i < x.length; i++) {
          if (x[i] === y[i]) continue;
          return (x[i] < y[i] ? -1 : 1) * (direction === "asc" ? 1 : -1);
        }
        return a.id.localeCompare(b.id);
      })
      .map((r) => r.id);
  await t.test(
    "all eight fields sort both directions before the first and second page for every role",
    async () => {
      for (const who of ["owner", "admin", "super", "sf"])
        for (const field of fields)
          for (const direction of ["asc", "desc"]) {
            const first = await get(
                `sort=${field}&direction=${direction}`,
                who
              ),
              second = await get(
                `sort=${field}&direction=${direction}&offset=25`,
                who
              );
            assert.deepEqual(
              [...first.items, ...second.items].map((r) => r.id),
              expected(field, direction, who).slice(0, 50),
              `${who} ${field} ${direction}`
            );
            assert.equal(
              first.total,
              ["owner", "admin"].includes(who) ? 55 : 50
            );
          }
      assert.equal((await get()).items[0].id, "v050");
      assert.equal(
        (await get("sort=stockReportCount&direction=desc", "admin")).items[0]
          .id,
        "v004"
      );
      assert.equal(
        (await get("q=needle-4&sort=stockReportCount", "sf")).items.find(
          (r) => r.id === "v004"
        ).stockReportCount,
        0
      );
    }
  );
  await t.test(
    "filters remain parameterized and scoped while sorting",
    async () => {
      assert.equal(
        (await get("q=needle-50&sort=totalPurchase&direction=asc")).items[0].id,
        "v050"
      );
      const data = await get(
        "channel=web&reportingWeek=2&dateFrom=2026-11-02&dateTo=2026-11-02&stock=with&sort=digiposBalance&direction=asc"
      );
      const expectedIds = expected("digiposBalance", "asc", "sf").filter(
        (id) => {
          const r = records.find((candidate) => candidate.id === id);
          return (
            r.submissionChannel === "web" &&
            r.reportingWeek === 2 &&
            r.stockReportCount > 0
          );
        }
      );
      assert.deepEqual(
        data.items.map((r) => r.id),
        expectedIds
      );
      assert.equal((await get("salesForceId=SF2", "super")).total, 0);
      assert.equal(
        (await request("/visits?view=page&salesForceId=SF2", "sf")).status,
        403
      );
      assert.equal((await get("outletId=o50&date=2026-11-02")).total, 1);
      for (const q of [
        "sort=Detail",
        "sort=totalPurchase;DROP TABLE visits",
        "direction=up",
        "sort=visitedAt&sort=stockReportCount",
      ])
        assert.equal((await request(`/visits?view=page&${q}`)).status, 400);
    }
  );
  await t.test(
    "Excel still exports every filtered row, unchanged columns and newest-first order, without accepting list sorts",
    async () => {
      const response = await request("/visits/export.xlsx", "admin");
      assert.equal(response.status, 200);
      const book = XLSX.read(await response.arrayBuffer(), { type: "array" }),
        rows = XLSX.utils.sheet_to_json(book.Sheets["Laporan Kunjungan"], {
          header: 1,
        });
      assert.deepEqual(rows[0], visitExportHeaders);
      assert.equal(rows.length, 56);
      assert.equal(rows[1][0], "v055");
      assert.equal(
        (
          await request(
            "/visits/export.xlsx?sort=totalPurchase&direction=asc",
            "admin"
          )
        ).status,
        400
      );
      const legacy = await request("/visits?limit=25");
      assert.equal(legacy.status, 200);
      assert.equal((await legacy.json())[0].id, "v050");
    }
  );
  await t.test(
    "read-only Demo sorting cannot count or expose colliding real IDs",
    async () => {
      await demo
        .prepare("INSERT INTO sales_force(id,name) VALUES ('SF1','Demo Alpha')")
        .run();
      await demo
        .prepare(
          "INSERT INTO users(id,display_name,status,role,sales_force_id) VALUES ('demo-sf','Demo User','active','sales_force','SF1')"
        )
        .run();
      await demo
        .prepare("INSERT INTO outlets(id,name) VALUES ('o1','Demo Outlet')")
        .run();
      await demo
        .prepare(
          "INSERT INTO visits(id,outlet_id,sales_force_id,visited_at,submission_channel,total_purchase) VALUES ('v001','o1','SF1',?,'web',999)"
        )
        .bind(base)
        .run();
      env.DEMO_WRITE_ENABLED = "false";
      const login = await app.request(
        "/auth/demo/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: "demo-sf" }),
        },
        env
      );
      assert.equal(login.status, 200);
      tokens.demo = (await login.json()).token;
      const data = await get("sort=stockReportCount&direction=desc", "demo");
      assert.equal(data.total, 1);
      assert.equal(data.items[0].outlet.name, "Demo Outlet");
      assert.equal(data.items[0].stockReportCount, 0);
      assert.equal((await get("q=Demo", "admin")).total, 0);
    }
  );
});
