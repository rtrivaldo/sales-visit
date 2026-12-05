import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { databaseExecutor, root } from "./database-targets.mjs";

export async function migrate(
  target,
  binding,
  { env = process.env, spawn = spawnSync } = {}
) {
  const run = await databaseExecutor(target, binding, { env, spawn });
  const dir = mkdtempSync(join(tmpdir(), "sales-visit-migrate-"));
  try {
    const empty = join(dir, "empty.env");
    writeFileSync(empty, "");
    const result = spawn(
      process.execPath,
      [
        fileURLToPath(
          new URL("apps/api/node_modules/wrangler/bin/wrangler.js", root)
        ),
        "d1",
        "migrations",
        "apply",
        binding,
        target === "dev" ? "--remote" : "--local",
        "--config",
        `wrangler.${target}.jsonc`,
        "--env-file",
        empty,
      ],
      {
        cwd: fileURLToPath(new URL("apps/api/", root)),
        stdio: "inherit",
        env: {
          PATH: env.PATH,
          HOME: env.HOME,
          USERPROFILE: env.USERPROFILE,
          SystemRoot: env.SystemRoot,
          PNPM_HOME: env.PNPM_HOME,
          CLOUDFLARE_ACCOUNT_ID: env.CLOUDFLARE_ACCOUNT_ID,
          CLOUDFLARE_API_TOKEN: env.CLOUDFLARE_API_TOKEN,
          WRANGLER_SEND_METRICS: "false",
        },
      }
    );
    if (result.error || result.status !== 0)
      throw new Error("Migration failed; no seed/reset was attempted");
    if (binding === "DEMO_DB") {
      await run(
        "UPDATE database_metadata SET realm='demo' WHERE singleton=1 AND NOT EXISTS(SELECT 1 FROM telegram_identities) AND NOT EXISTS(SELECT 1 FROM first_admin_bootstrap) AND NOT EXISTS(SELECT 1 FROM first_owner_bootstrap) AND NOT EXISTS(SELECT 1 FROM owner_recovery_receipt);",
        true
      );
      const marker = await run(
        "SELECT realm FROM database_metadata WHERE singleton=1;"
      );
      if (marker[0]?.results?.[0]?.realm !== "demo")
        throw new Error(
          "Refusing to mark a database containing real identities as demo"
        );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    if (process.argv.length !== 4)
      throw new Error(
        "Use the fixed package migration commands; overrides are forbidden"
      );
    await migrate(process.argv[2], process.argv[3]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
