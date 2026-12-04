import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as XLSX from "@e965/xlsx";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

import { sqlStatements } from "../../../scripts/demo-refresh-preflight.mjs";
import { createApp } from "../src/index.ts";
import { hashToken } from "../src/web-auth.ts";
import { migrateDatabase } from "./helpers/dual-d1.mjs";

const script = (
  await build({
    entryPoints: [fileURLToPath(new URL("../src/index.ts", import.meta.url))],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
  })
).outputFiles[0].text;
const operation = () => `web:${Date.now() + 25000}:${crypto.randomUUID()}`;
async function setup(t) {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      compatibilityDate: "2026-11-02",
      script,
      d1Databases: { DB: "real-export", DEMO_DB: "sandbox-export" },
      bindings: {
        APP_ENV: "local",
        ACCOUNT_REALM_MODE: "dual-d1",
        DEMO_AUTH_ENABLED: "true",
        DEMO_WRITE_ENABLED: "true",
      },
    })
  );
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DEMO_DB"),
    real = await mf.getD1Database("DB");
  await migrateDatabase(real);
  const executeReal = (sql) =>
    real.batch(
      sqlStatements(sql)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => real.prepare(s))
    );
  const execute = (sql) =>
    db.batch(
      sqlStatements(sql.replace(/^\s*--.*$/gm, ""))
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => db.prepare(s))
    );
  const dir = new URL("../../../packages/db/migrations/", import.meta.url);
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .toSorted())
    await execute(readFileSync(new URL(file, dir), "utf8"));
  await execute("UPDATE database_metadata SET realm='demo'");
  await execute(
    readFileSync(new URL("../seeds/demo.sql", import.meta.url), "utf8")
  );
  await executeReal(`INSERT INTO sales_force(id,name) VALUES ('00005','=1+2'),('other01','Other Real');
 INSERT INTO users(id,display_name,status,role,sales_force_id) VALUES ('real-admin','Real Admin','active','admin',NULL),('real-sf','Real SF','active','sales_force','00005'),('real-sup','Real Supervisor','active','supervisor',NULL),('other-sf','Other SF','active','sales_force','other01');
 INSERT INTO telegram_identities(user_id,telegram_user_id) VALUES ('real-admin','900'),('real-sf','901'),('real-sup','902'),('other-sf','903');
 INSERT INTO sales_force_supervisors(sales_force_id,supervisor_user_id) VALUES ('00005','real-sup');
 INSERT INTO outlets(id,business_id,name) VALUES ('00001','0000001','=HYPERLINK("Rupiah")');`);
  const tokens = {};
  for (const [i, id] of [
    "real-admin",
    "real-sf",
    "real-sup",
    "other-sf",
  ].entries()) {
    const token = String.fromCharCode(97 + i).repeat(64);
    tokens[id] = token;
    await real
      .prepare(
        "INSERT INTO web_sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)"
      )
      .bind(await hashToken(token), id, Date.now(), Date.now() + 3600000)
      .run();
  }
  const env = {
      DB: real,
      DEMO_DB: db,
      ACCOUNT_REALM_MODE: "dual-d1",
      APP_ENV: "local",
      DEMO_AUTH_ENABLED: "true",
      DEMO_WRITE_ENABLED: "true",
    },
    app = createApp();
  const request = (path, token, body, overrides = {}) =>
    app.request(
      path,
      {
        method: body === undefined ? "GET" : "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      { ...env, ...overrides }
    );
  const login = async (id = "demo-admin-01") => {
    const response = await request("/auth/demo/login", null, { userId: id });
    assert.equal(response.status, 200);
    return (await response.json()).token;
  };
  const token = await login();
  const post = async (path, body, auth = token, overrides = {}) =>
    request(path, auth, { operationId: operation(), ...body }, overrides);
  return {
    db,
    real,
    mf,
    app,
    env,
    tokens,
    token,
    request,
    post,
    login,
    execute,
    executeReal,
  };
}

test("ownership migration is additive, honors verified provenance and does not claim prefix collisions", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("PRAGMA foreign_keys=ON");
    const dir = new URL("../../../packages/db/migrations/", import.meta.url);
    for (const file of readdirSync(dir)
      .filter((f) => f.endsWith(".sql") && f < "0019")
      .toSorted())
      db.exec(readFileSync(new URL(file, dir), "utf8"));
    // This test intentionally exercises the pre-Owner schema; its historical
    // fixture must not contain a role only introduced in 0022.
    db.exec(
      readFileSync(
        new URL("../seeds/demo.sql", import.meta.url),
        "utf8"
      ).replace(/^.*demo-owner-01.*\r?\n/m, "")
    );
    db.exec(`UPDATE users SET display_name='Unverified edit' WHERE id='demo-supervisor-04';
      INSERT INTO users(id,display_name,status,role) VALUES ('demo-prefix-collision','Non-demo collision','active','supervisor'),('verified-fixture','Verified fixture','active','supervisor');`);
    const verified = db
      .prepare("SELECT * FROM users WHERE id='verified-fixture'")
      .get();
    db.prepare(
      "INSERT INTO demo_fixture_state(table_name,record_key,record_json) VALUES (?,?,?)"
    ).run("users", JSON.stringify([verified.id]), JSON.stringify(verified));
    const tables = [
      "users",
      "sales_force",
      "telegram_identities",
      "demo_fixture_state",
    ];
    const before = Object.fromEntries(
      tables.map((table) => [
        table,
        db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all(),
      ])
    );
    db.exec(readFileSync(new URL("0019_demo_user_ownership.sql", dir), "utf8"));
    for (const table of tables)
      assert.deepEqual(
        db.prepare(`SELECT * FROM ${table} ORDER BY 1`).all(),
        before[table]
      );
    assert.ok(
      db
        .prepare(
          "SELECT 1 FROM demo_user_ownership WHERE user_id='demo-admin-01'"
        )
        .get()
    );
    assert.ok(
      db
        .prepare(
          "SELECT 1 FROM demo_user_ownership WHERE user_id='verified-fixture'"
        )
        .get()
    );
    assert.equal(
      db
        .prepare(
          "SELECT 1 FROM demo_user_ownership WHERE user_id='demo-prefix-collision'"
        )
        .get(),
      undefined
    );
    assert.equal(
      db
        .prepare(
          "SELECT 1 FROM demo_user_ownership WHERE user_id='demo-supervisor-04'"
        )
        .get(),
      undefined
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    db.close();
  }
});

test("Demo Admin management is owned, writable, audited, pageable and read-only when disabled", async (t) => {
  const f = await setup(t);
  let response = await f.request("/admin/users", f.token);
  assert.equal(response.status, 200, await response.clone().text());
  let users = await response.json();
  assert.equal(users.items.length, 21);
  assert.ok(users.items.every((u) => u.telegramUserId === null));
  let sf = await (
    await f.request("/admin/sales-force?limit=100", f.token)
  ).json();
  assert.equal(sf.items.length, 14);
  const first = await (await f.request("/admin/users?limit=2", f.token)).json();
  assert.equal(first.items.length, 2);
  assert.ok(first.next);
  const second = await (
    await f.request(`/admin/users?limit=2&after=${first.next}`, f.token)
  ).json();
  assert.ok(second.items.every((u) => u.id > first.next));
  assert.equal(
    (
      await f.post("/admin/sales-force/create", {
        id: "00077",
        name: "Created in sandbox",
      })
    ).status,
    201
  );
  assert.equal(
    (
      await f.db
        .prepare("SELECT demo_only FROM sales_force WHERE id='00077'")
        .first()
    ).demo_only,
    1
  );
  sf = await (await f.request("/admin/sales-force?q=Created", f.token)).json();
  assert.equal(sf.items[0].id, "00077");
  assert.equal(
    (
      await f.post("/admin/sales-force/rename", {
        id: "00077",
        name: "Renamed",
        expectedName: "Created in sandbox",
      })
    ).status,
    200
  );
  const created = await f.post("/admin/users/demo", {
    displayName: "Sandbox Person",
    role: "sales_force",
    salesForceId: "00077",
  });
  assert.equal(created.status, 201, await created.clone().text());
  const id = (await created.json()).id;
  assert.ok(
    await f.db
      .prepare("SELECT 1 FROM demo_user_ownership WHERE user_id=?")
      .bind(id)
      .first()
  );
  assert.equal(
    (await (await f.request("/admin/users?q=Sandbox", f.token)).json()).items[0]
      .id,
    id
  );
  const registrationEvent = await f.db
    .prepare(
      "SELECT id FROM access_audit WHERE target_user_id=? AND action='register'"
    )
    .bind(id)
    .first();
  const receiptId = registrationEvent.id.split(":").slice(0, 3).join(":");
  for (const overrides of [{}, { DEMO_WRITE_ENABLED: "false" }])
    assert.equal(
      (
        await (
          await f.request(
            `/admin/users/operations/${receiptId}`,
            f.token,
            undefined,
            overrides
          )
        ).json()
      ).status,
      "committed"
    );
  const otherAdmin = await f.login("demo-admin-02");
  assert.equal(
    (await f.request(`/admin/users/operations/${receiptId}`, otherAdmin))
      .status,
    403
  );
  const realReceipt = await f.request(
    `/admin/users/operations/${receiptId}`,
    f.tokens["real-admin"]
  );
  assert.equal(realReceipt.status, 200);
  assert.ok(
    ["pending", "not_committed"].includes((await realReceipt.json()).status),
    "operation IDs in the other realm disclose no commit"
  );
  assert.equal(
    (await f.post("/admin/users/role", { userId: id, role: "supervisor" }))
      .status,
    200
  );
  assert.equal(
    (await f.post("/admin/users/disable", { userId: id })).status,
    200
  );
  assert.equal((await f.request(`/admin/users/${id}`, f.token)).status, 200);
  assert.equal(
    (await f.post("/admin/users/enable", { userId: id })).status,
    200
  );
  assert.equal(
    (await f.post("/admin/sales-force/delete", { id: "00077" })).status,
    409
  ); // account reference
  assert.equal(
    (
      await f.post("/admin/sales-force/create", {
        id: "temporary",
        name: "Temporary",
      })
    ).status,
    201
  );
  assert.equal(
    (await f.post("/admin/sales-force/delete", { id: "temporary" })).status,
    200
  );
  const deletionEvent = await f.db
    .prepare(
      "SELECT id FROM sales_force_master_audit WHERE sales_force_id='temporary' AND action='delete'"
    )
    .first();
  const deletionReceipt = deletionEvent.id.split(":").slice(0, 3).join(":");
  assert.equal(
    (
      await (
        await f.request(
          `/admin/sales-force/operations/${deletionReceipt}`,
          f.token
        )
      ).json()
    ).status,
    "committed"
  );
  assert.equal(
    (
      await f.request(
        `/admin/sales-force/operations/${deletionReceipt}`,
        otherAdmin
      )
    ).status,
    403
  );
  const pending = await f.post("/admin/users/demo", {
    displayName: "Pending Sandbox",
    role: "supervisor",
    pending: true,
  });
  assert.equal(pending.status, 201);
  const pendingId = (await pending.json()).id;
  assert.ok(
    (
      await (await f.request("/admin/users?status=pending", f.token)).json()
    ).items.some((u) => u.id === pendingId)
  );
  assert.equal(
    (
      await f.post("/admin/users/approve", {
        userId: pendingId,
        role: "supervisor",
      })
    ).status,
    200
  );
  const rejected = await (
    await f.post("/admin/users/demo", {
      displayName: "Reject Sandbox",
      role: "supervisor",
      pending: true,
    })
  ).json();
  assert.equal(
    (await f.post("/admin/users/reject", { userId: rejected.id })).status,
    200
  );
  for (const path of ["/admin/users/real-sf", "/admin/sales-force?id=00005"]) {
    const result = await f.request(path, f.token);
    if (path.includes("users/")) assert.equal(result.status, 404);
    else assert.deepEqual((await result.json()).items, []);
  }
  assert.equal(
    (await f.post("/admin/users/disable", { userId: "real-sf" })).status,
    404
  );
  assert.equal(
    (
      await f.post("/admin/sales-force/rename", {
        id: "00005",
        name: "Wrong",
        expectedName: "=1+2",
      })
    ).status,
    404
  );
  assert.equal(
    (
      await f.post("/admin/users/demo", {
        displayName: "Wrong link",
        role: "sales_force",
        salesForceId: "other01",
      })
    ).status,
    409
  );
  const before = await f.db
    .prepare("SELECT * FROM telegram_identities ORDER BY user_id")
    .all();
  const ro = { DEMO_WRITE_ENABLED: "false" };
  assert.equal(
    (await f.request("/admin/users", f.token, undefined, ro)).status,
    200
  );
  assert.equal(
    (await f.request("/admin/sales-force", f.token, undefined, ro)).status,
    200
  );
  assert.equal(
    (await f.post("/admin/users/disable", { userId: id }, f.token, ro)).status,
    403
  );
  assert.equal(
    (
      await f.post(
        "/admin/sales-force/create",
        { id: "no-write", name: "No write" },
        f.token,
        ro
      )
    ).status,
    403
  );
  assert.equal(
    (
      await f.request("/admin/users", f.token, undefined, {
        APP_ENV: "production",
      })
    ).status,
    401
  );
  for (const value of [undefined, "TRUE", "garbage", ""]) {
    const overrides = { DEMO_WRITE_ENABLED: value };
    assert.equal(
      (await f.request("/admin/users", f.token, undefined, overrides)).status,
      200
    );
    assert.equal(
      (await f.post("/admin/users/disable", { userId: id }, f.token, overrides))
        .status,
      403
    );
  }
  for (const persona of ["demo-supervisor-01", "demo-sf-01"]) {
    const auth = await f.login(persona);
    assert.equal((await f.request("/admin/users", auth)).status, 403);
    assert.equal((await f.request("/admin/sales-force", auth)).status, 403);
  }
  const realUsers = await (
    await f.request("/admin/users", f.tokens["real-admin"])
  ).json();
  assert.equal(realUsers.items.length, 4);
  assert.ok(realUsers.items.every((u) => u.telegramUserId));
  const realSf = await (
    await f.request("/admin/sales-force", f.tokens["real-admin"])
  ).json();
  assert.equal(realSf.items.length, 2);
  assert.equal(
    (
      await f.post(
        "/admin/users/disable",
        { userId: id },
        f.tokens["real-admin"]
      )
    ).status,
    404
  );
  const realSupervisors = await (
    await f.request("/supervisors", f.tokens["real-admin"])
  ).json();
  assert.deepEqual(
    realSupervisors.items.map((u) => u.id),
    ["real-sup"]
  );
  const assignments = await (
    await f.request("/supervisor-assignments", f.tokens["real-admin"])
  ).json();
  assert.ok(
    assignments.items.every((row) =>
      ["00005", "other01"].includes(row.salesForceId)
    )
  );
  const assign = (salesForceId, supervisorUserId) =>
    f.app.request(
      "/supervisor-assignments",
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${f.tokens["real-admin"]}` },
        body: JSON.stringify({ salesForceId, supervisorUserId }),
      },
      f.env
    );
  assert.equal((await assign("00005", "demo-supervisor-01")).status, 400);
  assert.equal((await assign("demo-sf-01", "real-sup")).status, 404);
  assert.equal(
    (
      await f.real
        .prepare(
          "SELECT supervisor_user_id FROM sales_force_supervisors WHERE sales_force_id='00005'"
        )
        .first()
    ).supervisor_user_id,
    "real-sup"
  );

  const auditsBefore = (
    await f.db.prepare("SELECT count(*) AS n FROM demo_write_audit").first()
  ).n;
  for (const [change, status] of [
    ["role='supervisor'", 403],
    ["status='disabled'", 401],
  ]) {
    const raced = {
      prepare: f.db.prepare.bind(f.db),
      batch: async (queries) =>
        (
          await f.db.batch([
            f.db.prepare(`UPDATE users SET ${change} WHERE id='demo-admin-01'`),
            ...queries,
          ])
        ).slice(1),
    };
    const denied = await f.post(
      "/admin/sales-force/create",
      { id: "stale-write", name: "Must not persist" },
      f.token,
      { DEMO_DB: raced }
    );
    assert.equal(denied.status, status);
    assert.equal(
      await f.db
        .prepare("SELECT 1 FROM sales_force WHERE id='stale-write'")
        .first(),
      null
    );
    assert.equal(
      (await f.db.prepare("SELECT count(*) AS n FROM demo_write_audit").first())
        .n,
      auditsBefore
    );
    await f.db
      .prepare(
        "UPDATE users SET status='active',role='admin' WHERE id='demo-admin-01'"
      )
      .run();
  }
  const context = await f.db.prepare("SELECT * FROM demo_write_audit").all();
  assert.ok(context.results.length >= 8);
  assert.ok(
    context.results.every(
      (r) =>
        r.effective_role === "admin" &&
        r.actor_id.startsWith("browser:") &&
        r.environment === "local" &&
        !JSON.stringify(r).includes(f.token)
    )
  );
  assert.deepEqual(
    (
      await f.db
        .prepare("SELECT * FROM telegram_identities ORDER BY user_id")
        .all()
    ).results,
    before.results
  );
  assert.deepEqual(
    (await f.db.prepare("PRAGMA foreign_key_check").all()).results,
    []
  );
});

function workbook(rows) {
  const b = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    b,
    XLSX.utils.aoa_to_sheet([
      ["telegram_id", "nama", "role", "kode_sf"],
      ...rows,
    ]),
    "Pengguna"
  );
  return {
    filename: "users.xlsx",
    content: Buffer.from(
      XLSX.write(b, { type: "array", bookType: "xlsx" })
    ).toString("base64"),
  };
}
test("sandbox imports use isolated identities, validate ownership and support replay without changing real identities", async (t) => {
  const f = await setup(t);
  await f.post("/admin/sales-force/create", {
    id: "00077",
    name: "Import Demo SF",
  });
  const input = workbook([
    ["900", "Sandbox SF", "sales_force", "00077"],
    ["901", "Sandbox Supervisor", "supervisor", ""],
  ]);
  const preview = await f.request("/admin/user-import/preview", f.token, input);
  assert.equal(preview.status, 200);
  assert.equal((await preview.json()).invalid, 0);
  const bad = await (
    await f.request(
      "/admin/user-import/preview",
      f.token,
      workbook([["999", "Wrong", "sales_force", "other01"]])
    )
  ).json();
  assert.equal(bad.invalid, 1);
  const before = (
    await f.db
      .prepare("SELECT * FROM telegram_identities ORDER BY user_id")
      .all()
  ).results;
  const operationId = operation();
  const data = { ...input, operationId, confirm: true };
  const saved = await f.request("/admin/user-import/commit", f.token, data);
  assert.equal(saved.status, 201, await saved.clone().text());
  assert.equal((await saved.json()).imported, 2);
  assert.equal(
    (await (await f.request("/admin/user-import/commit", f.token, data)).json())
      .replayed,
    true
  );
  const found = await (
    await f.request("/admin/users?telegramId=900", f.token)
  ).json();
  assert.equal(found.items[0].sandboxIdentity, "900");
  assert.equal(found.items[0].telegramUserId, null);
  const ro = { DEMO_WRITE_ENABLED: "false" };
  assert.equal(
    (await f.request("/admin/user-import/template", f.token, undefined, ro))
      .status,
    200
  );
  assert.equal(
    (await f.request("/admin/user-import/commit", f.token, data, ro)).status,
    403
  );
  const real = await (
    await f.request(
      "/admin/user-import/preview",
      f.tokens["real-admin"],
      workbook([["888", "Wrong scope", "sales_force", "00077"]])
    )
  ).json();
  assert.equal(real.invalid, 1);
  assert.deepEqual(
    (
      await f.db
        .prepare("SELECT * FROM telegram_identities ORDER BY user_id")
        .all()
    ).results,
    before
  );
});

test("Excel export shares all filters and role/demo scopes, writes real typed XLSX, and refuses empty/oversized results", async (t) => {
  const f = await setup(t);
  f.db = f.real;
  f.execute = f.executeReal;
  const start = Date.parse("2026-11-11T00:00:00Z");
  await f.db.batch(
    Array.from({ length: 130 }, (_, i) =>
      f.db
        .prepare(`INSERT INTO visits(id,outlet_id,sales_force_id,visited_at,submission_channel,reporting_week,reporting_month,reporting_year,digipos_balance,total_purchase,is_cvm_active,is_voice_active,is_digital_active)
 VALUES (?,'00001','00005',?,?,2,11,2026,?,?,?, ?,NULL)`)
        .bind(
          `visit-${String(i).padStart(3, "0")}`,
          start + i * 60000,
          i % 2 ? "telegram" : "web",
          i === 0 ? null : 0,
          i === 0 ? null : 0,
          i === 0 ? null : 0,
          i === 0 ? null : 1
        )
    )
  );
  await f.db
    .prepare(
      "UPDATE visits SET perdana_sa_stock=0,perdana_sa_selling=5 WHERE id='visit-001'"
    )
    .run();
  await f.execute(`INSERT INTO visits(id,outlet_id,sales_force_id,visited_at,submission_channel) VALUES ('other-visit','00001','other01',${start},'web');
 INSERT INTO stock_reports(id,outlet_id,reporter_sales_force_id,visit_id,reported_at,submission_channel) VALUES ('report','00001','00005','visit-000',${start},'web');`);
  const response = await (
    await f.mf.getWorker()
  ).fetch("https://api/visits/export.xlsx?limit=1&offset=25", {
    headers: { Authorization: `Bearer ${f.tokens["real-admin"]}` },
  });
  assert.equal(response.status, 200, await response.clone().text());
  assert.match(response.headers.get("Content-Type"), /spreadsheetml/);
  assert.match(
    response.headers.get("Content-Disposition"),
    /laporan-kunjungan-\d{4}-\d{2}\.xlsx/
  );
  const bytes = new Uint8Array(await response.arrayBuffer());
  assert.equal(bytes[0], 80);
  assert.equal(bytes[1], 75);
  const book = XLSX.read(bytes, {
    type: "array",
    cellDates: false,
    cellNF: true,
    cellStyles: true,
  });
  const sheet = book.Sheets["Laporan Kunjungan"];
  const rows = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    raw: true,
    defval: null,
  });
  assert.equal(rows.length, 132);
  assert.equal(rows[0].length, 24);
  assert.equal(sheet["!autofilter"].ref, "A1:X132");
  const zero = rows.find((r) => r[0] === "visit-001");
  assert.equal(zero[5], "00005");
  assert.equal(zero[7], "0000001");
  assert.equal(zero[6], "=1+2");
  assert.equal(zero[8], '=HYPERLINK("Rupiah")');
  assert.equal(zero[9], 0);
  assert.equal(zero[22], 0);
  assert.equal(zero[19], "Tidak");
  assert.equal(zero[20], "Ya");
  assert.equal(zero[21], null);
  const old = rows.find((r) => r[0] === "visit-000");
  assert.equal(old[9], null);
  assert.equal(old[19], null);
  assert.equal(old[22], null);
  const rowIndex = rows.findIndex((r) => r[0] === "visit-001") + 1;
  assert.equal(sheet[`F${rowIndex}`].t, "s");
  assert.equal(sheet[`H${rowIndex}`].t, "s");
  assert.equal(sheet[`J${rowIndex}`].t, "n");
  assert.equal(sheet[`K${rowIndex}`].t, "n");
  assert.equal(sheet[`K${rowIndex}`].v, 0);
  assert.equal(sheet[`L${rowIndex}`].v, 5);
  assert.match(sheet[`J${rowIndex}`].z, /Rp-421/);
  assert.match(
    XLSX.SSF.format(sheet[`B${rowIndex}`].z, sheet[`B${rowIndex}`].v),
    /07:01:00 WIB/
  );
  assert.ok(
    Object.entries(sheet).every(([key, cell]) => key.startsWith("!") || !cell.f)
  );
  const zip = XLSX.CFB.read(bytes, { type: "array" }),
    decoder = new TextDecoder();
  const xml = decoder.decode(
      XLSX.CFB.find(zip, "/xl/worksheets/sheet1.xml").content
    ),
    styles = decoder.decode(XLSX.CFB.find(zip, "/xl/styles.xml").content);
  assert.match(
    xml,
    /<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/
  );
  assert.match(styles, /<font><b\/>/);
  assert.match(xml, /<c r="A1"[^>]*s="\d+"/);
  const headerStyle = Number(/<c r="A1"[^>]*s="(\d+)"/.exec(xml)[1]);
  const styleEntries = /<cellXfs[^>]*>(.*?)<\/cellXfs>/s
    .exec(styles)[1]
    .match(/<xf\b[^>]*\/>/g);
  assert.match(styleEntries[headerStyle], /applyFont="1"/);
  for (const who of ["real-sf", "real-sup"]) {
    const r = await f.request("/visits/export.xlsx", f.tokens[who]);
    assert.equal(r.status, 200);
    assert.equal(
      XLSX.utils.sheet_to_json(
        XLSX.read(new Uint8Array(await r.arrayBuffer()), { type: "array" })
          .Sheets["Laporan Kunjungan"]
      ).length,
      130
    );
  }
  const filters =
    "q=Rupiah&outletId=00001&salesForceId=00005&date=2026-11-11&dateFrom=2026-11-11&dateTo=2026-11-11&reportingWeek=2&reportingMonth=11&reportingYear=2026&channel=web&stock=with";
  const filtered = await f.request(
    `/visits/export.xlsx?${filters}`,
    f.tokens["real-admin"]
  );
  assert.equal(filtered.status, 200);
  assert.equal(
    XLSX.utils.sheet_to_json(
      XLSX.read(new Uint8Array(await filtered.arrayBuffer()), { type: "array" })
        .Sheets["Laporan Kunjungan"]
    ).length,
    1
  );
  assert.equal(
    (
      await f.request(
        "/visits/export.xlsx?salesForceId=other01",
        f.tokens["real-sf"]
      )
    ).status,
    403
  );
  assert.equal(
    (
      await f.request(
        "/visits/export.xlsx?salesForceId=other01",
        f.tokens["real-sup"]
      )
    ).status,
    404
  );
  const demo = await f.request("/visits/export.xlsx", f.token, undefined, {
    DEMO_WRITE_ENABLED: "false",
  });
  assert.equal(demo.status, 200);
  const demoRows = XLSX.utils.sheet_to_json(
    XLSX.read(new Uint8Array(await demo.arrayBuffer()), { type: "array" })
      .Sheets["Laporan Kunjungan"],
    { header: 1 }
  );
  assert.equal(demoRows.length, 157);
  assert.ok(!demoRows.some((r) => r[5] === "00005"));
  assert.equal(
    (await f.request("/visits/export.xlsx?q=not-found", f.tokens["real-admin"]))
      .status,
    404
  );
  await f.db
    .prepare(
      `INSERT INTO visits(id,outlet_id,sales_force_id,visited_at,submission_channel) SELECT 'limit-'||value,'00001','00005',?,'web' FROM json_each(?)`
    )
    .bind(start, JSON.stringify(Array.from({ length: 2001 }, (_, i) => i)))
    .run();
  const huge = await f.request(
    "/visits/export.xlsx?q=limit-",
    f.tokens["real-admin"]
  );
  assert.equal(huge.status, 413);
  assert.match((await huge.json()).error, /Persempit/);
});
