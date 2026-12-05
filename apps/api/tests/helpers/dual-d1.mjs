import { readFileSync, readdirSync } from "node:fs";

import { Miniflare, convertV4MiniflareOptions } from "miniflare";

import { sqlStatements } from "../../../../scripts/demo-refresh-preflight.mjs";

export async function migrateDatabase(db, { through = "9999" } = {}) {
  const folder = new URL(
    "../../../../packages/db/migrations/",
    import.meta.url
  );
  for (const name of readdirSync(folder)
    .filter((f) => f.endsWith(".sql") && f.slice(0, 4) <= through)
    .toSorted()) {
    const sql = readFileSync(new URL(name, folder), "utf8").replace(
      /^\s*--.*$/gm,
      ""
    );
    await db.batch(
      sqlStatements(sql)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => db.prepare(s))
    );
  }
}
export async function dualD1(t, options = {}) {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      compatibilityDate: "2026-11-02",
      script: 'export default {fetch(){return new Response("local fixture")}}',
      d1Databases: { DB: "isolated-real", DEMO_DB: "isolated-demo" },
    })
  );
  t.after(() => mf.dispose());
  const real = await mf.getD1Database("DB"),
    demo = await mf.getD1Database("DEMO_DB");
  await migrateDatabase(real, options);
  await migrateDatabase(demo, options);
  await demo
    .prepare("UPDATE database_metadata SET realm='demo' WHERE singleton=1")
    .run();
  return {
    real,
    demo,
    env: {
      DB: real,
      DEMO_DB: demo,
      APP_ENV: "local",
      ACCOUNT_REALM_MODE: "dual-d1",
      DEMO_AUTH_ENABLED: "true",
      DEMO_WRITE_ENABLED: "true",
    },
  };
}
