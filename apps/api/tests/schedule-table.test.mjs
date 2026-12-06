import assert from "node:assert/strict";
import { test } from "node:test";

import { createApp } from "../src/index.ts";
import { businessClock } from "../src/summary.ts";
import { hashToken } from "../src/web-auth.ts";
import { dualD1 } from "./helpers/dual-d1.mjs";

test("schedule table: complete scoped search, natural sorting, exact totals, numbered boundaries and unchanged legacy reads on native D1", async (t) => {
  const { real: db, demo, env } = await dualD1(t),
    app = createApp(),
    clock = businessClock();
  await db
    .prepare(
      "INSERT INTO sales_force(id,name) VALUES ('SF2','Budi Pratama'),('SF10','Zahra Putri')"
    )
    .run();
  const tokens = {};
  for (const [id, role, sf, telegram] of [
    ["owner", "owner", null, "9001"],
    ["admin", "admin", null, "9002"],
    ["super", "supervisor", null, "9003"],
    ["sf", "sales_force", "SF2", "9004"],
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
      .bind(id, telegram, id)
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
      "INSERT INTO sales_force_supervisors(sales_force_id,supervisor_user_id) VALUES ('SF2','super')"
    )
    .run();
  for (let i = 1; i <= 128; i++) {
    const id = String(i).padStart(4, "0"),
      sf = i <= 125 ? "SF2" : "SF10";
    const business =
      i === 125
        ? null
        : i === 1
          ? "000002"
          : i === 2
            ? "000010"
            : i === 3
              ? "000100"
              : `9${id}`;
    await db.batch([
      db
        .prepare(
          "INSERT INTO outlets(id,name,business_id,no_rs) VALUES (?,?,?,?)"
        )
        .bind(`outlet-${id}`, `Outlet ${i}`, business, `08${id}`),
      db
        .prepare(
          "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday) VALUES (?,?,?,?)"
        )
        .bind(`schedule-${id}`, sf, `outlet-${id}`, (i % 7) + 1),
    ]);
  }
  const target = clock.start + (2 - clock.weekday) * 86400000;
  for (const [id, when] of [
    ["v-first", target],
    ["v-latest", target + 1],
  ])
    await db
      .prepare(
        "INSERT INTO visits(id,outlet_id,sales_force_id,visited_at,submission_channel) VALUES (?,'outlet-0001','SF2',?,'web')"
      )
      .bind(id, when)
      .run();
  await db
    .prepare(
      "INSERT INTO visits(id,outlet_id,sales_force_id,visited_at,submission_channel) VALUES ('v-old','outlet-0002','SF2',?,'web')"
    )
    .bind(clock.start + (3 - clock.weekday) * 86400000 - 7 * 86400000)
    .run();
  const request = (query = "", who = "sf") => {
    const params = new URLSearchParams(query);
    params.set("view", "table");
    if (!params.has("weekday")) params.set("weekday", "all");
    return app.request(
      `/schedules?${params}`,
      { headers: { Authorization: `Bearer ${tokens[who]}` } },
      env
    );
  };
  const get = async (query = "", who = "sf") => {
    const response = await request(query, who);
    assert.equal(response.status, 200);
    return response.json();
  };

  await t.test(
    "all roles retain exact authorized totals and global four-field search",
    async () => {
      for (const role of ["owner", "admin", "super", "sf"]) {
        const data = await get("", role);
        assert.equal(data.total, ["owner", "admin"].includes(role) ? 128 : 125);
        assert.equal(data.items.length, 50);
        assert.equal(data.pageSize, 50);
        for (const q of [" bUdI ", "sf2", "OUTLET 125", "OUTLET-0125"])
          assert.equal(
            (await get(`q=${encodeURIComponent(q)}`, role)).total,
            q.toLowerCase().includes("125") ? 1 : 125
          );
      }
      assert.equal((await get("q=Zahra", "super")).total, 0);
      assert.equal((await get("q=SF10", "sf")).total, 0);
      assert.equal((await get("q=does-not-exist")).total, 0);
      assert.equal((await request("salesForceId=SF10")).status, 403);
      assert.equal((await get("salesForceId=SF10", "super")).total, 0);
      assert.equal((await get("salesForceId=SF10", "admin")).total, 3);
      assert.equal((await get("q=Outlet%20125&weekday=1")).total, 0);
    }
  );
  await t.test(
    "sorting happens before pagination, uses natural identifier order, preserves zeros, and is stable",
    async () => {
      const pages = await Promise.all(
        [1, 2, 3].map((p) => get(`sort=outletId&page=${p}`))
      );
      const ids = pages.flatMap((p) => p.items.map((r) => r.outletId));
      assert.equal(ids.length, 125);
      assert.equal(new Set(ids).size, 125);
      assert.equal(ids[0], "outlet-0001");
      assert.equal(ids.at(-1), "outlet-0125");
      assert.equal(
        (await get("sort=outletId&direction=desc")).items[0].outletId,
        "outlet-0125"
      );
      assert.equal(
        (await get("sort=outletName")).items[0].outletName,
        "Outlet 1"
      );
      assert.equal(
        (await get("sort=outletName&direction=desc")).items[0].outletName,
        "Outlet 99"
      );
      assert.equal(
        (await get("sort=salesForceName&direction=desc", "admin")).items[0]
          .salesForceName,
        "Zahra Putri"
      );
      assert.equal(
        (await get("sort=salesForceName&page=1")).items.at(-1).id,
        "schedule-0050"
      );
      assert.equal(
        (await get("sort=salesForceName&page=2")).items[0].id,
        "schedule-0051"
      );
      const numeric = await get("sort=outletBusinessId");
      assert.deepEqual(
        numeric.items.slice(0, 3).map((r) => r.outletBusinessId),
        ["000002", "000010", "000100"]
      );
      assert.equal(
        (await get("sort=outletBusinessId&direction=desc&page=3")).items.at(-1)
          .outletBusinessId,
        null,
        "missing values stay last descending"
      );
      assert.equal(
        (await get("sort=salesForceId", "admin")).items[0].salesForceId,
        "SF2"
      );
      assert.equal(
        (await get("sort=salesForceId&direction=desc", "admin")).items[0]
          .salesForceId,
        "SF10"
      );
      const days = (
        await Promise.all([1, 2, 3].map((p) => get(`sort=weekday&page=${p}`)))
      ).flatMap((p) => p.items.map((r) => r.weekday));
      assert.deepEqual(
        days,
        days.toSorted((a, b) => a - b)
      );
      assert.deepEqual(
        (await get("sort=salesForceName")).items.map((r) => r.id),
        (await get("sort=salesForceName")).items.map((r) => r.id)
      );
    }
  );
  await t.test(
    "completion/summary uses the applicable date, not report count, and pagination recovers after deletion",
    async () => {
      const done = await get("status=completed");
      assert.equal(done.total, 1);
      assert.equal(done.items[0].completedVisitId, "v-latest");
      assert.equal(
        done.days.reduce((n, d) => n + d.completed, 0),
        1
      );
      assert.equal(
        done.days.reduce((n, d) => n + d.total, 0),
        125
      );
      assert.equal((await get("status=pending")).total, 124);
      assert.equal(
        (await get("sort=status&direction=desc")).items[0].completedVisitId,
        "v-latest"
      );
      assert.equal((await get("page=3")).items.length, 25);
      await db
        .prepare(
          "DELETE FROM visit_schedules WHERE sales_force_id='SF2' AND id>'schedule-0100'"
        )
        .run();
      const clamped = await get("page=3");
      assert.equal(clamped.page, 2);
      assert.equal(clamped.total, 100);
      assert.equal(clamped.items.length, 50);
      const empty = await get("page=999&q=absent");
      assert.equal(empty.page, 1);
      assert.equal(empty.total, 0);
      assert.deepEqual(empty.items, []);
    }
  );
  await t.test(
    "invalid input fails closed, literal search is parameterized, and legacy consumers retain cursors",
    async () => {
      for (const query of [
        "sort=DROP%20TABLE%20users",
        "direction=sideways",
        "page=0",
        "page=1.2",
        "page=1000001",
        "weekday=8",
        "status=fake",
        `q=${"a".repeat(201)}`,
        "q=%00",
        "sort=weekday&sort=status",
        "pageSize=1000",
      ])
        assert.equal((await request(query)).status, 400);
      assert.equal((await get("q=%27%20OR%201%3D1%20--")).total, 0);
      const legacy = await app.request(
        "/schedules",
        { headers: { Authorization: `Bearer ${tokens.sf}` } },
        env
      );
      assert.equal(legacy.status, 200);
      const data = await legacy.json();
      assert.equal(data.items.length, 50);
      assert.ok(data.next);
      assert.equal(data.total, undefined);
      await db
        .prepare(
          "DELETE FROM sales_force_supervisors WHERE supervisor_user_id='super'"
        )
        .run();
      assert.equal((await get("", "super")).total, 0);
    }
  );
  await t.test(
    "dedicated Demo reads cannot search or count real data, even with colliding IDs",
    async () => {
      await demo
        .prepare(
          "INSERT INTO sales_force(id,name) VALUES ('SF2','Demo Person')"
        )
        .run();
      await demo
        .prepare(
          "INSERT INTO users(id,display_name,status,role,sales_force_id) VALUES ('demo-sf','Demo User','active','sales_force','SF2')"
        )
        .run();
      await demo
        .prepare(
          "INSERT INTO outlets(id,name) VALUES ('outlet-0001','Demo Outlet')"
        )
        .run();
      await demo
        .prepare(
          "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday) VALUES ('schedule-0001','SF2','outlet-0001',1)"
        )
        .run();
      const login = await app.request(
        "/auth/demo/login",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: "demo-sf" }),
        },
        { ...env, DEMO_WRITE_ENABLED: "false" }
      );
      assert.equal(login.status, 200);
      tokens.demo = (await login.json()).token;
      env.DEMO_WRITE_ENABLED = "false";
      assert.equal((await get("", "demo")).total, 1);
      assert.equal((await get("q=Budi", "demo")).total, 0);
      assert.equal((await get("q=Demo", "admin")).total, 0);
      const response = await request("", "demo");
      assert.equal((await response.json()).items[0].outletName, "Demo Outlet");
    }
  );
});
