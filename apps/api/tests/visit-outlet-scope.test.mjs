import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { visitQuestions } from "@sales-visit/contracts";
import { build } from "esbuild";

import { visitReport } from "../../../packages/contracts/tests/visit-fixture.mjs";
import { sqlStatements } from "../../../scripts/demo-refresh-preflight.mjs";
import { createApp } from "../src/index.ts";
import { hashToken } from "../src/web-auth.ts";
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

const visitInput = (outletId = "00001") => ({
  ...visitReport,
  outletId,
  visitedAt: new Date().toISOString(),
});

async function setup(t, demo) {
  const { real, demo: demoDB, env } = await dualD1(t);
  const db = demo ? demoDB : real;
  const execute = (sql) =>
    db.batch(
      sqlStatements(sql.replace(/^\s*--.*$/gm, ""))
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => db.prepare(s))
    );
  const mode = Number(demo);
  await execute(`INSERT INTO sales_force(id,name,demo_only) VALUES ('mine','Mine',${mode}),('other','Other',${mode});
    INSERT INTO users(id,display_name,status,role,sales_force_id) VALUES ('me','My Persona','active','sales_force','mine'),('other','Other Persona','active','sales_force','other'),('admin','Admin','active','admin',NULL);
    INSERT INTO outlets(id,business_id,name,demo_only) VALUES ('exclusive','OTHER','Other SF',${mode}),('history','HISTORY','History only',${mode}),('unrelated','NONE','Unassigned',${mode}),('mixed','MIXED','Mixed marker',${1 - mode});
    INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday,demo_only) VALUES ('exclusive','other','exclusive',1,${mode});
    INSERT INTO visits(id,outlet_id,sales_force_id,visited_at,submission_channel) VALUES ('historical','history','mine',1000,'web');`);
  if (!demo) {
    await execute(
      "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday) VALUES('mixed','mine','mixed',7)"
    );
    await execute(
      "INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES ('me','900'),('other','901'),('admin','902')"
    );
  }
  const statements = [];
  for (let n = 1; n <= 125; n++) {
    const id = String(n).padStart(5, "0");
    statements.push(
      db
        .prepare(
          "INSERT INTO outlets(id,business_id,name,demo_only) VALUES (?,?,?,?)"
        )
        .bind(id, `ID-${id}`, `Outlet ${id}`, mode)
    );
    statements.push(
      db
        .prepare(
          "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday,demo_only) VALUES (?,'mine',?,?,?)"
        )
        .bind(`schedule-${id}`, id, (n % 7) + 1, mode)
    );
  }
  await db.batch(statements);
  await execute(
    `INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday,demo_only) VALUES ('duplicate','mine','00001',7,${mode}),('shared','other','00001',1,${mode})`
  );
  const app = createApp();
  let token;
  if (demo) {
    const response = await app.request(
      "/auth/demo/login",
      { method: "POST", body: JSON.stringify({ userId: "me" }) },
      env
    );
    assert.equal(response.status, 200);
    token = (await response.json()).token;
  } else {
    token = "a".repeat(64);
    const now = Date.now();
    await db
      .prepare(
        "INSERT INTO web_sessions(token_hash,user_id,created_at,expires_at) VALUES (?,'me',?,?)"
      )
      .bind(await hashToken(token), now, now + 3600000)
      .run();
  }
  const request = (path, body, key = crypto.randomUUID(), overrides = {}) =>
    app.request(
      path,
      {
        method: body === undefined ? "GET" : "POST",
        headers: { Authorization: `Bearer ${token}`, "Idempotency-Key": key },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      { ...env, ...overrides }
    );
  const actor = { telegramUserId: "900" },
    api = botService(env);
  if (demo) assert.equal((await api.demoLogin(actor, "me")).ok, true);
  return { db, env, token, app, request, input: visitInput, api, actor };
}

for (const demo of [false, true]) {
  test(`${demo ? "demo" : "real"} outlet options and Web submissions share current all-weekday assignment authorization`, async (t) => {
    const f = await setup(t, demo);
    const first = await f.request("/visits/outlet-options");
    assert.equal(first.status, 200);
    const a = await first.json();
    assert.equal(a.items.length, 100);
    assert.equal(a.next, "00100");
    const b = await (
      await f.request(`/visits/outlet-options?after=${a.next}`)
    ).json();
    const options = [...a.items, ...b.items];
    assert.equal(options.length, 125);
    assert.equal(new Set(options.map((o) => o.id)).size, 125);
    assert.equal(b.next, null);
    assert.equal(options[0].id, "00001");
    assert.deepEqual(
      options.map((o) => o.id),
      options.map((o) => o.id).toSorted()
    );
    assert.ok(options.every((o) => /^\d{5}$/.test(o.id)));
    // Includes all weekdays, not just today; not history-only, globally unrelated,
    // another SF's exclusive assignment, or a mixed demo/real relationship.
    const weekdays = await f.db
      .prepare(
        "SELECT DISTINCT weekday FROM visit_schedules WHERE sales_force_id='mine' AND outlet_id GLOB '0*'"
      )
      .all();
    assert.equal(weekdays.results.length, 7);
    for (const outletId of ["exclusive", "history", "unrelated", "mixed"]) {
      assert.ok(!options.some((o) => o.id === outletId));
      assert.equal((await f.request("/visits", f.input(outletId))).status, 404);
    }
    assert.equal(
      (await f.request("/visits/outlet-options?salesForceId=other")).status,
      403
    );
    assert.equal(
      (await f.request("/visits/outlet-options?after=%00")).status,
      400
    );
    assert.equal(
      (await f.request("/visits/outlet-options?after=00001&after=00002"))
        .status,
      400
    );
    const key = crypto.randomUUID(),
      input = f.input("00125");
    const saved = await f.request("/visits", input, key);
    assert.equal(saved.status, 201);
    const visit = await saved.json();
    assert.ok(
      await f.db
        .prepare(
          "SELECT 1 FROM visits WHERE id=? AND outlet_id='00125' AND sales_force_id='mine'"
        )
        .bind(visit.id)
        .first()
    );
    assert.equal((await f.request("/visits", input, key)).status, 200);
    await f.db
      .prepare(
        "DELETE FROM visit_schedules WHERE sales_force_id='mine' AND outlet_id='00125'"
      )
      .run();
    assert.equal((await f.request("/visits", input, key)).status, 404); // even a stale retry revalidates
    assert.equal((await f.request("/visits", input)).status, 404);
    const remaining = await (
      await f.request("/visits/outlet-options?after=00124")
    ).json();
    assert.deepEqual(remaining.items, []);
    // Simulate assignment removal inside the serialized write batch, after all
    // preflight reads. No Visit, attached report, item or audit may be committed.
    await f.db
      .prepare("INSERT INTO products(id,name) VALUES ('p','Product')")
      .run();
    const underlying = f.db;
    const raced = {
      prepare: underlying.prepare.bind(underlying),
      batch: async (queries) =>
        (
          await underlying.batch([
            underlying.prepare(
              "DELETE FROM visit_schedules WHERE sales_force_id='mine' AND outlet_id='00124'"
            ),
            ...queries,
          ])
        ).slice(1),
    };
    const race = await f.request(
      "/visits",
      {
        ...f.input("00124"),
        stockReport: {
          reportedAt: input.visitedAt,
          items: [{ productId: "p", quantity: 1 }],
        },
      },
      crypto.randomUUID(),
      { [demo ? "DEMO_DB" : "DB"]: raced }
    );
    assert.equal(race.status, 404);
    assert.equal(
      (
        await f.db
          .prepare("SELECT count(*) AS n FROM visits WHERE outlet_id='00124'")
          .first()
      ).n,
      0
    );
    assert.equal(
      (await f.db.prepare("SELECT count(*) AS n FROM stock_reports").first()).n,
      0
    );
    assert.equal(
      (
        await f.db
          .prepare("SELECT count(*) AS n FROM stock_report_items")
          .first()
      ).n,
      0
    );
    const expectedAudit = demo ? 1 : 0;
    assert.equal(
      (await f.db.prepare("SELECT count(*) AS n FROM demo_write_audit").first())
        .n,
      expectedAudit
    );
    await f.db
      .prepare("DELETE FROM visit_schedules WHERE sales_force_id='mine'")
      .run();
    assert.deepEqual(await (await f.request("/visits/outlet-options")).json(), {
      items: [],
      next: null,
    });
    await f.db
      .prepare("UPDATE users SET role='supervisor' WHERE id='me'")
      .run();
    assert.equal((await f.request("/visits/outlet-options")).status, 403);
    await f.db
      .prepare("UPDATE users SET status='disabled' WHERE id='me'")
      .run();
    assert.equal((await f.request("/visits/outlet-options")).status, 401);
  });

  test(`${demo ? "demo" : "real"} Telegram wizard rejects unassigned lookup and revalidates authorization at confirmation`, async (t) => {
    const f = await setup(t, demo);
    let messageId = 0;
    const wizard = (input) =>
      f.api.visitWizard(f.actor, { messageId: ++messageId, ...input });
    await wizard({ action: "start" });
    for (const value of ["OTHER", "HISTORY", "NONE", "MIXED"]) {
      const missing = await wizard({ action: "answer", value });
      assert.equal(missing.data.notice, "outlet_missing");
      assert.equal(missing.data.draft.step, "outlet");
      assert.equal(missing.data.draft.payload.outletName, undefined);
    }
    let result = await wizard({ action: "answer", value: "id-00001" });
    assert.equal(result.data.draft.payload.outletId, "00001");
    for (const [key] of visitQuestions) {
      const value =
        typeof visitReport[key] === "boolean"
          ? visitReport[key]
            ? "Y"
            : "N"
          : String(visitReport[key]);
      result = await wizard({ action: "answer", value });
      assert.equal(result.data.notice, undefined, key);
    }
    assert.equal(result.data.draft.step, "stockChoice");
    result = await wizard({ action: "answer", value: "Lewati" });
    assert.equal(result.data.draft.step, "review");
    await f.db
      .prepare(
        "DELETE FROM visit_schedules WHERE sales_force_id='mine' AND outlet_id='00001'"
      )
      .run();
    result = await wizard({ action: "confirm" });
    assert.equal(result.ok, true);
    assert.equal(result.data.notice, "outlet_missing");
    assert.equal(
      (
        await f.db
          .prepare("SELECT count(*) AS n FROM visits WHERE outlet_id='00001'")
          .first()
      ).n,
      0
    );
    assert.equal(
      (await f.db.prepare("SELECT count(*) AS n FROM demo_write_audit").first())
        .n,
      0
    );
    // Restoring a real assignment permits recovery of the same frozen submission.
    await f.db
      .prepare(
        "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday,demo_only) VALUES ('restored','mine','00001',4,?)"
      )
      .bind(Number(demo))
      .run();
    result = await wizard({ action: "confirm" });
    assert.equal(result.data.draft.step, "submitted");
    const id = result.data.draft.visitId;
    assert.ok(id);
    assert.equal((await wizard({ action: "confirm" })).data.draft.visitId, id);
    assert.equal(
      (
        await f.db
          .prepare("SELECT count(*) AS n FROM visits WHERE outlet_id='00001'")
          .first()
      ).n,
      1
    );
    if (demo) {
      f.env.DEMO_WRITE_ENABLED = "false";
      await wizard({ action: "start" });
      assert.equal(
        (await wizard({ action: "answer", value: "HISTORY" })).data.notice,
        "outlet_missing"
      );
      result = await wizard({ action: "answer", value: "ID-00001" });
      assert.equal(result.data.draft.simulation, true);
      for (const [key] of visitQuestions) {
        const value =
          typeof visitReport[key] === "boolean"
            ? visitReport[key]
              ? "Y"
              : "N"
            : String(visitReport[key]);
        result = await wizard({ action: "answer", value });
      }
      assert.equal(result.data.draft.step, "stockChoice");
      result = await wizard({ action: "answer", value: "Lewati" });
      await f.db
        .prepare(
          "DELETE FROM visit_schedules WHERE sales_force_id='mine' AND outlet_id='00001'"
        )
        .run();
      assert.equal(
        (await wizard({ action: "confirm" })).data.notice,
        "outlet_missing"
      );
      await f.db
        .prepare(
          "INSERT INTO visit_schedules(id,sales_force_id,outlet_id,weekday,demo_only) VALUES ('readonly-restored','mine','00001',4,1)"
        )
        .run();
      result = await wizard({ action: "confirm" });
      assert.equal(result.data.draft.step, "submitted");
      assert.equal(result.data.draft.visitId, null);
      assert.equal(
        (
          await f.db
            .prepare("SELECT count(*) AS n FROM visits WHERE outlet_id='00001'")
            .first()
        ).n,
        1
      );
    }
  });
}
