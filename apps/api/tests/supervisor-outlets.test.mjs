import assert from "node:assert/strict";
import { test } from "node:test";

import { createDb, outlets, sql } from "@sales-visit/db";

import { webDemoCatalogScope, demoOutletPredicate } from "../src/demo-data.ts";
import { createApp } from "../src/index.ts";
import { outletDirectoryScope } from "../src/read-scope.ts";
import { hashToken } from "../src/web-auth.ts";
import { dualD1 } from "./helpers/dual-d1.mjs";

const roles = [
  ["owner", "owner", null],
  ["admin", "admin", null],
  ["sup-a", "supervisor", null],
  ["sup-b", "supervisor", null],
  ["sup-empty", "supervisor", null],
  ["sup-no-visits", "supervisor", null],
  ["sf-user", "sales_force", "sf-a"],
];
const ids = (rows) => rows.map((r) => r.id).sort();

test("Supervisor outlet directory authorization uses actual visits and live assignments in isolated native D1 realms", async (t) => {
  const { real, demo, env } = await dualD1(t),
    app = createApp(),
    tokens = {};
  env.DEMO_WRITE_ENABLED = "false";
  const visit = (db, id, outlet, sf) =>
    db
      .prepare(
        "INSERT INTO visits(id,outlet_id,sales_force_id,visited_at,submission_channel) VALUES (?,?,?,?,'web')"
      )
      .bind(id, outlet, sf, Date.now());
  for (const [realm, db] of [
    ["real", real],
    ["demo", demo],
  ]) {
    tokens[realm] = {};
    await db
      .prepare(
        "INSERT INTO sales_force(id,name) VALUES ('sf-a','A'),('sf-a2','A2'),('sf-b','B'),('sf-none','No visits')"
      )
      .run();
    for (const [i, [id, role, sf]] of roles.entries()) {
      await db
        .prepare(
          "INSERT INTO users(id,display_name,role,status,sales_force_id) VALUES (?,?,?,'active',?)"
        )
        .bind(id, `${realm} ${id}`, role, sf)
        .run();
      if (realm === "real") {
        await db
          .prepare(
            "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES (?,?)"
          )
          .bind(id, String(100 + i))
          .run();
        const token = String(i + 1).repeat(64);
        await db
          .prepare(
            "INSERT INTO web_sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)"
          )
          .bind(await hashToken(token), id, Date.now(), Date.now() + 600000)
          .run();
        tokens[realm][id] = token;
      } else {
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
        tokens[realm][id] = (await login.json()).token;
      }
    }
    await db
      .prepare(
        "INSERT INTO sales_force_supervisors(sales_force_id,supervisor_user_id) VALUES ('sf-a','sup-a'),('sf-a2','sup-a'),('sf-b','sup-b'),('sf-none','sup-no-visits')"
      )
      .run();
    for (let i = 1; i <= 30; i++) {
      const id = `o${String(i).padStart(2, "0")}`;
      await db.batch([
        db
          .prepare("INSERT INTO outlets(id,name,business_id) VALUES (?,?,?)")
          .bind(id, `${realm} Outlet ${i}`, `000${i}`),
        visit(db, `v-${id}`, id, "sf-a"),
      ]);
    }
    for (const id of ["other", "scheduled", "stock-only", "never"])
      await db
        .prepare("INSERT INTO outlets(id,name) VALUES (?,?)")
        .bind(id, `${realm} ${id}`)
        .run();
    await db.batch([
      visit(db, "v-shared-a2", "o01", "sf-a2"),
      visit(db, "v-shared-b", "o01", "sf-b"),
      visit(db, "v-other", "other", "sf-b"),
      db.prepare(
        "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday) VALUES ('schedule-a','sf-a','scheduled',1),('schedule-none','sf-none','never',1)"
      ),
      db
        .prepare(
          "INSERT INTO stock_reports(id,outlet_id,reporter_sales_force_id,reported_at,submission_channel,visit_id) VALUES ('r-a','o01','sf-a',?,'web','v-o01'),('r-a2','o01','sf-a2',?,'web','v-shared-a2'),('r-b','o01','sf-b',?,'web','v-o01'),('r-only','stock-only','sf-a',?,'web',null)"
        )
        .bind(...Array(4).fill(Date.now())),
    ]);
  }
  // Legacy provenance still constrains the Real catalog, even with an own-team visit.
  await real.batch([
    real.prepare(
      "INSERT INTO outlets(id,name,demo_only) VALUES ('legacy-demo','Legacy Demo',1)"
    ),
    visit(real, "v-legacy", "legacy-demo", "sf-a"),
  ]);
  const request = (path, who = "sup-a", realm = "real", bindings = env) =>
    app.request(
      path,
      { headers: { Authorization: `Bearer ${tokens[realm][who]}` } },
      bindings
    );
  const get = async (path, who = "sup-a", realm = "real") => {
    const response = await request(path, who, realm);
    assert.equal(response.status, 200, `${realm} ${who} ${path}`);
    return response.json();
  };
  for (const realm of ["real", "demo"]) {
    await t.test(
      `${realm}: Owner/Admin retain full realm catalog; Supervisors get only distinct visited team outlets`,
      async () => {
        for (const who of ["owner", "admin"]) {
          assert.equal((await get("/outlets?view=page", who, realm)).total, 34);
          assert.equal((await get("/outlets", who, realm)).length, 34);
          assert.equal(
            (await get("/outlets/never", who, realm)).name,
            `${realm} never`
          );
        }
        const page = await get("/outlets?view=page&limit=25", "sup-a", realm);
        assert.equal(page.total, 30);
        assert.equal(page.items.length, 25);
        const next = await get(
          "/outlets?view=page&limit=25&offset=25",
          "sup-a",
          realm
        );
        assert.equal(next.total, 30);
        assert.equal(next.items.length, 5);
        assert.equal(
          new Set([...page.items, ...next.items].map((r) => r.id)).size,
          30
        );
        const legacy = await get("/outlets", "sup-a", realm);
        assert.deepEqual(ids(legacy), ids([...page.items, ...next.items]));
        assert.equal(legacy.filter((r) => r.id === "o01").length, 1);
        assert.ok(legacy.every((r) => r.name.startsWith(realm)));
        assert.deepEqual(
          ids((await get("/outlets?view=page", "sup-b", realm)).items),
          ["o01", "other"]
        );
        for (const who of ["sup-empty", "sup-no-visits"]) {
          assert.deepEqual(await get("/outlets?view=page", who, realm), {
            items: [],
            total: 0,
          });
          assert.deepEqual(await get("/outlets", who, realm), []);
        }
      }
    );
    await t.test(
      `${realm}: search, optional filters and direct IDs cannot broaden scope`,
      async () => {
        for (const id of [
          "other",
          "scheduled",
          "stock-only",
          "never",
          "missing",
          "legacy-demo",
        ]) {
          const response = await request(`/outlets/${id}`, "sup-a", realm);
          assert.equal(response.status, 404);
          assert.deepEqual(await response.json(), {
            error: "Outlet not found",
          });
        }
        for (const q of [
          "other",
          "scheduled",
          "stock-only",
          "' OR 1=1 --",
          "%",
        ])
          assert.deepEqual(
            await get(
              `/outlets?view=page&q=${encodeURIComponent(q)}`,
              "sup-a",
              realm
            ),
            { items: [], total: 0 }
          );
        assert.equal(
          (await get("/outlets?view=page&q=0001", "sup-a", realm)).total,
          11
        );
        assert.equal(
          (await get("/outlets?view=page&assigned=own", "sup-a", realm)).total,
          0
        );
        assert.equal(
          (await request("/outlets?supervisorId=sup-b", "sup-a", realm)).status,
          400
        );
        assert.equal(
          (await request("/admin/outlets/detail?id=other", "sup-a", realm))
            .status,
          403
        );
        assert.equal(
          (await request("/visits/outlet-options", "sup-a", realm)).status,
          403
        );
      }
    );
    await t.test(
      `${realm}: shared outlet histories and detail references remain operationally scoped`,
      async () => {
        assert.equal((await get("/outlets/o01", "sup-a", realm)).id, "o01");
        const visits = await get(
          "/visits?view=page&outletId=o01",
          "sup-a",
          realm
        );
        assert.deepEqual(ids(visits.items), ["v-o01", "v-shared-a2"]);
        assert.equal(visits.total, 2);
        assert.equal(
          visits.items.find((r) => r.id === "v-o01").stockReportCount,
          1
        );
        const reports = await get(
          "/stock-reports?view=page&outletId=o01",
          "sup-a",
          realm
        );
        assert.equal(reports.total, 2);
        assert.deepEqual(ids(reports.items), ["r-a", "r-a2"]);
        assert.equal(
          (await request("/visits/v-shared-b", "sup-a", realm)).status,
          404
        );
        assert.equal(
          (await request("/stock-reports/r-b", "sup-a", realm)).status,
          404
        );
      }
    );
    await t.test(
      `${realm}: Sales Force retains schedule, visit and standalone stock-report visibility`,
      async () => {
        const own = await get(
          "/outlets?view=page&assigned=own",
          "sf-user",
          realm
        );
        assert.equal(own.total, 32);
        assert.ok(own.items.some((r) => r.id === "scheduled"));
        assert.ok(own.items.some((r) => r.id === "stock-only"));
        assert.ok(own.items.some((r) => r.id === "o01"));
        assert.equal((await get("/outlets", "sf-user", realm)).length, 34);
        assert.equal(
          (await get("/outlets/never", "sf-user", realm)).id,
          "never"
        );
        const options = await get("/visits/outlet-options", "sf-user", realm);
        assert.deepEqual(ids(options.items), ["scheduled"]);
      }
    );
    await t.test(
      `${realm}: assignment removal/reassignment and status changes take effect with the same credential`,
      async () => {
        const db = realm === "real" ? real : demo;
        await db
          .prepare(
            "UPDATE sales_force_supervisors SET supervisor_user_id='sup-b' WHERE sales_force_id='sf-a'"
          )
          .run();
        assert.deepEqual(
          ids((await get("/outlets?view=page", "sup-a", realm)).items),
          ["o01"]
        );
        assert.equal(
          (await get("/outlets?view=page", "sup-b", realm)).total,
          31
        );
        await db
          .prepare(
            "UPDATE sales_force_supervisors SET supervisor_user_id='sup-a' WHERE sales_force_id='sf-a'"
          )
          .run();
        await db
          .prepare(
            "DELETE FROM sales_force_supervisors WHERE sales_force_id='sf-a'"
          )
          .run();
        assert.deepEqual(
          ids((await get("/outlets?view=page", "sup-a", realm)).items),
          ["o01"]
        );
        assert.equal(
          (await request("/outlets/o02", "sup-a", realm)).status,
          404
        );
        await db
          .prepare(
            "DELETE FROM sales_force_supervisors WHERE sales_force_id='sf-a2'"
          )
          .run();
        assert.equal(
          (await get("/outlets?view=page", "sup-a", realm)).total,
          0
        );
        assert.equal(
          (await request("/outlets/o01", "sup-a", realm)).status,
          404
        );
        await db
          .prepare(
            "INSERT INTO sales_force_supervisors(sales_force_id,supervisor_user_id) VALUES ('sf-a','sup-a'),('sf-a2','sup-a')"
          )
          .run();
        assert.equal(
          (await get("/outlets?view=page", "sup-a", realm)).total,
          30
        );
        for (const status of ["disabled", "pending"]) {
          await db
            .prepare("UPDATE users SET status=? WHERE id='sup-a'")
            .bind(status)
            .run();
          for (const path of ["/outlets?view=page", "/outlets", "/outlets/o01"])
            assert.equal((await request(path, "sup-a", realm)).status, 401);
          const rows = await createDb(db)
            .select({ id: outlets.id })
            .from(outlets)
            .where(outletDirectoryScope("sup-a", outlets.id));
          assert.deepEqual(
            rows,
            [],
            "SQL scope also fails closed after account deactivation"
          );
        }
        await db
          .prepare("UPDATE users SET status='active' WHERE id='sup-a'")
          .run();
      }
    );
  }
  await t.test(
    "realm validation never falls back to Real; anonymous requests fail closed",
    async () => {
      for (const path of ["/outlets?view=page", "/outlets", "/outlets/o01"])
        assert.equal((await app.request(path, {}, env)).status, 401);
      assert.equal(
        (
          await request("/outlets?view=page", "sup-a", "demo", {
            ...env,
            DEMO_DB: undefined,
          })
        ).status,
        503
      );
      await demo
        .prepare("UPDATE database_metadata SET realm='real' WHERE singleton=1")
        .run();
      assert.equal(
        (await request("/outlets/o01", "sup-a", "demo")).status,
        503
      );
      assert.equal(
        (await get("/outlets/o01", "sup-a", "real")).name,
        "real Outlet 1"
      );
      await demo
        .prepare("UPDATE database_metadata SET realm='demo' WHERE singleton=1")
        .run();
    }
  );
  await t.test(
    "existing indexes support the actual correlated SQL predicate",
    async () => {
      const query = createDb(real)
        .select({ id: outlets.id })
        .from(outlets)
        .where(
          sql`${webDemoCatalogScope("sup-a", demoOutletPredicate())} AND ${outletDirectoryScope("sup-a", outlets.id)}`
        )
        .toSQL();
      const plan = await real
        .prepare(`EXPLAIN QUERY PLAN ${query.sql}`)
        .bind(...query.params)
        .all();
      assert.ok(
        plan.results.some((r) => r.detail.includes("visits_outlet_time_idx")),
        JSON.stringify(plan.results)
      );
      assert.ok(
        plan.results.some(
          (r) =>
            r.detail.includes("scope_assignment") && r.detail.includes("INDEX")
        ),
        JSON.stringify(plan.results)
      );
    }
  );
});
