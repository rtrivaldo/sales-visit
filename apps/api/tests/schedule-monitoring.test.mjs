import assert from "node:assert/strict";
import { test } from "node:test";

import { createApp } from "../src/index.ts";
import { businessClock } from "../src/summary.ts";
import { hashToken } from "../src/web-auth.ts";
import { dualD1 } from "./helpers/dual-d1.mjs";

const zero = {
  totalSalesForce: 0,
  totalOutlets: 0,
  totalSchedules: 0,
  completedSchedules: 0,
  pendingSchedules: 0,
};
test("global weekly monitoring uses live authorized catalogs and actual WIB-dated targets, independent of table filters", async (t) => {
  const { real: db, demo, env } = await dualD1(t),
    app = createApp(),
    tokens = {};
  const now = Date.parse("2026-11-04T05:00:00Z"); // Wednesday, 12:00 WIB.
  t.mock.timers.enable({ apis: ["Date"], now });
  const clock = businessClock(),
    monday = clock.start + (1 - clock.weekday) * 86400000;
  env.DEMO_WRITE_ENABLED = "false";
  await db
    .prepare(
      "INSERT INTO sales_force(id,name,demo_only) VALUES ('SF1','Alpha',0),('SF2','Beta',0),('SF3','Other team',0),('idle','No schedules',0),('legacy','Legacy Demo',1)"
    )
    .run();
  for (const [i, [id, role, sf]] of [
    ["owner", "owner", null],
    ["admin", "admin", null],
    ["sup-a", "supervisor", null],
    ["sup-b", "supervisor", null],
    ["empty", "supervisor", null],
    ["own", "sales_force", "SF1"],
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
      .bind(id, String(500 + i))
      .run();
    tokens[id] = String(i + 1).repeat(64);
    await db
      .prepare(
        "INSERT INTO web_sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)"
      )
      .bind(await hashToken(tokens[id]), id, now, now + 90 * 86400000)
      .run();
  }
  await db
    .prepare(
      "INSERT INTO sales_force_supervisors(sales_force_id,supervisor_user_id) VALUES ('SF1','sup-a'),('SF2','sup-a'),('idle','sup-a'),('SF3','sup-b')"
    )
    .run();
  for (let i = 1; i <= 5; i++)
    await db
      .prepare("INSERT INTO outlets(id,name,business_id) VALUES (?,?,?)")
      .bind(`o${i}`, `Outlet ${i}`, `000${i}`)
      .run();
  for (const sf of ["SF1", "SF2", "SF3"])
    for (const outlet of sf === "SF3" ? [5] : [1, 2, 3, 4])
      for (let weekday = 1; weekday <= 7; weekday++)
        await db
          .prepare(
            "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday) VALUES (?,?,?,?)"
          )
          .bind(`${sf}-o${outlet}-${weekday}`, sf, `o${outlet}`, weekday)
          .run();
  await db.batch([
    db.prepare(
      "INSERT INTO outlets(id,name,demo_only) VALUES ('legacy','Legacy Demo',1)"
    ),
    db.prepare(
      "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday,demo_only) VALUES ('legacy','legacy','legacy',1,1)"
    ),
  ]);
  const visit = async (id, sf, outlet, time) =>
    db
      .prepare(
        "INSERT INTO visits(id,sales_force_id,outlet_id,visited_at,submission_channel) VALUES (?,?,?,?,'web')"
      )
      .bind(id, sf, outlet, time)
      .run();
  await visit("monday", "SF1", "o1", monday);
  await visit("duplicate", "SF1", "o1", monday + 1);
  await visit("tuesday-end", "SF2", "o2", monday + 2 * 86400000 - 1);
  await visit("wednesday-start", "SF2", "o2", monday + 2 * 86400000);
  await visit("previous-week", "SF1", "o3", monday - 7 * 86400000);
  await visit("next-week", "SF1", "o4", monday + 7 * 86400000);
  await db
    .prepare(
      "INSERT INTO stock_reports(id,outlet_id,reporter_sales_force_id,reported_at,submission_channel) VALUES ('historical','o4','SF1',?,'web')"
    )
    .bind(now)
    .run();
  const request = (q = "", who = "admin", bindings = env) =>
    app.request(
      `/schedules?view=table&weekday=all${q ? `&${q}` : ""}`,
      { headers: { Authorization: `Bearer ${tokens[who]}` } },
      bindings
    );
  // weekday is replaced, not duplicated: the API deliberately rejects duplicates.
  const get = async (q = "", who = "admin") => {
    const params = new URLSearchParams({ view: "table", weekday: "all" });
    for (const [k, v] of new URLSearchParams(q)) params.set(k, v);
    const res = await app.request(
      `/schedules?${params}`,
      { headers: { Authorization: `Bearer ${tokens[who]}` } },
      env
    );
    assert.equal(res.status, 200, `${who}: ${q}`);
    return res.json();
  };
  const full = {
    totalSalesForce: 4,
    totalOutlets: 5,
    totalSchedules: 63,
    completedSchedules: 3,
    pendingSchedules: 60,
  };
  const team = {
    totalSalesForce: 3,
    totalOutlets: 4,
    totalSchedules: 56,
    completedSchedules: 3,
    pendingSchedules: 53,
  };
  await t.test(
    "global counts include unscheduled SF, distinct shared outlets and all seven weekdays across pages",
    async () => {
      for (const who of ["owner", "admin"]) {
        const first = await get("", who),
          second = await get("page=2", who);
        assert.deepEqual(first.summary, full);
        assert.deepEqual(second.summary, full);
        assert.equal(first.items.length, 50);
        assert.equal(second.items.length, 13);
        assert.equal(
          new Set([...first.items, ...second.items].map((r) => r.id)).size,
          63
        );
        assert.equal(first.total, 63);
      }
      assert.deepEqual((await get("", "sup-a")).summary, team);
      assert.deepEqual((await get("", "sup-b")).summary, {
        totalSalesForce: 1,
        totalOutlets: 1,
        totalSchedules: 7,
        completedSchedules: 0,
        pendingSchedules: 7,
      });
      assert.deepEqual((await get("", "empty")).summary, zero);
    }
  );
  await t.test(
    "every table control leaves management monitoring unchanged, including zero filtered results",
    async () => {
      for (const who of ["owner", "admin", "sup-a"])
        for (const q of [
          "page=2",
          "page=99",
          "q=Alpha",
          "q=Outlet+4",
          "q=absent",
          "weekday=today",
          "weekday=7",
          "sort=status&direction=desc",
          "sort=salesForceId&direction=asc",
          "salesForceId=SF3",
          "status=completed",
          "status=pending",
          "weekday=1&q=absent&status=completed&salesForceId=SF3&sort=weekday&direction=desc&page=3",
          "",
        ]) {
          const data = await get(q, who);
          assert.deepEqual(
            data.summary,
            who === "sup-a" ? team : full,
            `${who} ${q}`
          );
          if (q.includes("absent")) assert.equal(data.total, 0);
        }
      assert.equal(
        (await get("status=completed")).total,
        3,
        "duplicate visits complete one target only"
      );
      assert.equal(
        (await get("weekday=7&status=pending")).total,
        9,
        "future days stay pending, not overdue"
      );
    }
  );
  await t.test(
    "personal selected-day/search progress stays distinct from management summaries",
    async () => {
      const own = await get("", "own");
      assert.equal(own.summary, undefined);
      assert.equal(
        own.days.reduce((s, d) => s + d.total, 0),
        28
      );
      assert.equal(
        own.days.reduce((s, d) => s + d.completed, 0),
        1
      );
      const filtered = await get("q=Outlet+1&weekday=1&status=pending", "own");
      assert.equal(filtered.total, 0);
      assert.equal(
        filtered.days.reduce((s, d) => s + d.total, 0),
        7
      );
      assert.equal(
        filtered.days.reduce((s, d) => s + d.completed, 0),
        1
      );
    }
  );
  await t.test(
    "assignment changes update the same credential; scheduled-but-unvisited outlets remain distinct from Directory scope",
    async () => {
      await db
        .prepare(
          "UPDATE sales_force_supervisors SET supervisor_user_id='sup-b' WHERE sales_force_id='SF1'"
        )
        .run();
      assert.deepEqual((await get("", "sup-a")).summary, {
        totalSalesForce: 2,
        totalOutlets: 4,
        totalSchedules: 28,
        completedSchedules: 2,
        pendingSchedules: 26,
      });
      await db
        .prepare(
          "UPDATE sales_force_supervisors SET supervisor_user_id='sup-b' WHERE sales_force_id='SF2'"
        )
        .run();
      assert.deepEqual((await get("", "sup-a")).summary, {
        ...zero,
        totalSalesForce: 1,
      });
      assert.deepEqual((await get()).summary, full);
      await db
        .prepare(
          "UPDATE sales_force_supervisors SET supervisor_user_id='sup-a' WHERE sales_force_id IN ('SF1','SF2')"
        )
        .run();
      const res = await app.request(
        "/outlets/o4",
        { headers: { Authorization: `Bearer ${tokens["sup-a"]}` } },
        env
      );
      // o4 has an actual next-week Visit; use o5, scheduled only for the other team.
      assert.equal(res.status, 200);
      assert.equal(
        (
          await app.request(
            "/outlets/o5",
            { headers: { Authorization: `Bearer ${tokens["sup-b"]}` } },
            env
          )
        ).status,
        404
      );
      assert.equal((await get("", "sup-b")).summary.totalOutlets, 1);
    }
  );
  await t.test(
    "Demo is independently scoped, read-only, empty/zero-safe and never falls back to Real",
    async () => {
      await demo
        .prepare(
          "INSERT INTO users(id,display_name,status,role) VALUES ('sup-a','Demo Supervisor','active','supervisor'),('admin','Demo Admin','active','admin')"
        )
        .run();
      for (const id of ["sup-a", "admin"]) {
        const login = await app.request(
          "/auth/demo/login",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId: id }),
          },
          env
        );
        assert.equal(login.status, 200);
        tokens[`demo-${id}`] = (await login.json()).token;
      }
      assert.deepEqual((await get("", "demo-admin")).summary, zero);
      await demo
        .prepare("INSERT INTO sales_force(id,name) VALUES ('SF1','Demo Alpha')")
        .run();
      assert.deepEqual((await get("", "demo-admin")).summary, {
        ...zero,
        totalSalesForce: 1,
      });
      assert.deepEqual((await get("", "demo-sup-a")).summary, zero);
      await demo.batch([
        demo.prepare(
          "INSERT INTO sales_force_supervisors(sales_force_id,supervisor_user_id) VALUES ('SF1','sup-a')"
        ),
        demo.prepare(
          "INSERT INTO outlets(id,name) VALUES ('o1','Demo Outlet')"
        ),
        demo.prepare(
          "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday) VALUES ('SF1-o1-1','SF1','o1',1)"
        ),
      ]);
      await visit("another-duplicate", "SF1", "o1", monday + 2);
      await demo
        .prepare(
          "INSERT INTO visits(id,sales_force_id,outlet_id,visited_at,submission_channel) VALUES ('monday','SF1','o1',?,'web')"
        )
        .bind(monday)
        .run();
      const d = await get("q=absent", "demo-sup-a");
      assert.equal(d.total, 0);
      assert.deepEqual(d.summary, {
        totalSalesForce: 1,
        totalOutlets: 1,
        totalSchedules: 1,
        completedSchedules: 1,
        pendingSchedules: 0,
      });
      assert.equal(
        (await get("", "demo-admin")).items[0].outletName,
        "Demo Outlet"
      );
      assert.deepEqual((await get()).summary, full);
      assert.equal(
        (await request("", "demo-admin", { ...env, DEMO_DB: undefined }))
          .status,
        503
      );
      assert.equal(
        (
          await db
            .prepare(
              "SELECT count(*) AS n FROM stock_reports WHERE visit_id IS NULL"
            )
            .first()
        ).n,
        1,
        "historical reports are untouched"
      );
    }
  );
  await t.test(
    "disabled actors fail closed and SQL uses existing Visit indexes",
    async () => {
      await db
        .prepare("UPDATE users SET status='disabled' WHERE id='sup-a'")
        .run();
      assert.equal((await request("", "sup-a")).status, 401);
      await db
        .prepare("UPDATE users SET status='active' WHERE id='sup-a'")
        .run();
      const plan = await db
        .prepare(
          "EXPLAIN QUERY PLAN SELECT EXISTS(SELECT 1 FROM visits v WHERE v.sales_force_id=? AND v.outlet_id=? AND v.visited_at>=? AND v.visited_at<?)"
        )
        .bind("SF1", "o1", monday, monday + 86400000)
        .all();
      assert.ok(
        plan.results.some(
          (r) => r.detail.includes("INDEX") && r.detail.includes("visited_at")
        )
      );
    }
  );
  await t.test(
    "Sunday end and Monday start are exact WIB week boundaries, not UTC boundaries",
    async () => {
      const last = monday + 7 * 86400000 - 1;
      await visit("sunday-end", "SF3", "o5", last);
      t.mock.timers.setTime(last);
      assert.equal(businessClock().weekday, 7);
      assert.deepEqual((await get()).summary, {
        ...full,
        completedSchedules: 4,
        pendingSchedules: 59,
      });
      t.mock.timers.setTime(last + 1);
      assert.equal(businessClock().weekday, 1);
      assert.deepEqual((await get()).summary, {
        ...full,
        completedSchedules: 1,
        pendingSchedules: 62,
      });
      assert.equal(
        (await get("status=completed")).items[0].completedVisitId,
        "next-week"
      );
    }
  );
});
