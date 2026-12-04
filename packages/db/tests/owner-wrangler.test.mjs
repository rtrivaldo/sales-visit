import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
const migrations = fileURLToPath(new URL("../migrations/", import.meta.url)),
  cli = fileURLToPath(
    new URL(
      "../../../apps/api/node_modules/wrangler/bin/wrangler.js",
      import.meta.url
    )
  );
test("local Wrangler upgrades both populated previous-version DBs and never reapplies an already recorded migration", () => {
  const dir = mkdtempSync(join(tmpdir(), "owner-local-migrations-"));
  try {
    const previous = join(dir, "previous");
    mkdirSync(previous);
    for (const file of readdirSync(migrations).filter(
      (f) => f.endsWith(".sql") && f < "0022"
    ))
      copyFileSync(join(migrations, file), join(previous, file));
    const path = join(dir, "wrangler.json"),
      config = {
        name: "owner-local-migration-fixture",
        compatibility_date: "2026-11-02",
        d1_databases: [
          {
            binding: "DB",
            database_name: "isolated-real",
            database_id: "00000000-0000-4000-8000-000000000001",
            migrations_dir: previous,
          },
          {
            binding: "DEMO_DB",
            database_name: "isolated-demo",
            database_id: "00000000-0000-4000-8000-000000000002",
            migrations_dir: previous,
          },
        ],
      };
    writeFileSync(path, JSON.stringify(config));
    const run = (args) => {
      assert.ok(args.includes("--local"));
      assert.ok(!args.includes("--remote"));
      const result = spawnSync(
        process.execPath,
        [cli, ...args, "--config", path, "--persist-to", join(dir, "state")],
        {
          cwd: dir,
          encoding: "utf8",
          timeout: 90000,
          maxBuffer: 32 * 1024 * 1024,
          env: {
            PATH: process.env.PATH,
            HOME: process.env.HOME,
            USERPROFILE: process.env.USERPROFILE,
            CI: "true",
            WRANGLER_SEND_METRICS: "false",
          },
        }
      );
      assert.equal(result.status, 0, result.stderr);
      return result.stdout;
    };
    const seed = join(dir, "previous-seed.sql");
    writeFileSync(
      seed,
      readFileSync(
        new URL("../../../apps/api/seeds/demo.sql", import.meta.url),
        "utf8"
      ).replace(/^.*demo-owner-01.*\r?\n/m, "")
    );
    for (const binding of ["DB", "DEMO_DB"]) {
      run(["d1", "migrations", "apply", binding, "--local"]);
      run(["d1", "execute", binding, "--local", "--file", seed]);
    }
    for (const db of config.d1_databases) db.migrations_dir = migrations;
    writeFileSync(path, JSON.stringify(config));
    for (const binding of ["DB", "DEMO_DB"]) {
      run(["d1", "migrations", "apply", binding, "--local"]);
      const inspect = () =>
        JSON.parse(
          run([
            "d1",
            "execute",
            binding,
            "--local",
            "--json",
            "--command",
            "PRAGMA foreign_key_check;SELECT count(*) AS n FROM users;SELECT name FROM d1_migrations ORDER BY id;SELECT name FROM sqlite_master WHERE name LIKE '_owner_copy_%';SELECT * FROM first_owner_bootstrap;",
          ])
        );
      const first = inspect();
      assert.deepEqual(first[0].results, []);
      assert.equal(first[1].results[0].n, 20);
      assert.ok(first[2].results.some((r) => r.name === "0022_owner_role.sql"));
      assert.deepEqual(first[3].results, []);
      assert.deepEqual(first[4].results, []);
      run(["d1", "migrations", "apply", binding, "--local"]);
      assert.deepEqual(
        inspect().map((r) => r.results),
        first.map((r) => r.results)
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
