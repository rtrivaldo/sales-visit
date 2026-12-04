import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { parse } from "jsonc-parser";

import { validateDatabasePair } from "./database-targets.mjs";

const root = new URL("../", import.meta.url);
const read = (path) => {
  const errors = [];
  const config = parse(readFileSync(new URL(path, root), "utf8"), errors, {
    allowTrailingComma: true,
  });
  if (errors.length)
    throw new Error("Invalid development sandbox configuration");
  return config;
};
export function validateDevSandbox(api, bot, web, production) {
  const { real: database } = validateDatabasePair(api);
  if (
    api.name !== "sales-visit-api-dev" ||
    api.main !== "src/worker.ts" ||
    api.vars?.APP_ENV !== "staging" ||
    api.vars.DEMO_AUTH_ENABLED !== "true" ||
    !["true", "false"].includes(api.vars.DEMO_WRITE_ENABLED) ||
    api.d1_databases?.length !== 2 ||
    api.vars.ID_TELEGRAM_OWNER_PERTAMA !== "871331604" ||
    api.vars.TELEGRAM_CLIENT_ID !== "9096219015" ||
    api.vars.WEB_ORIGINS !==
      "http://localhost:8787,https://sales-visit-dev.rtrivaldo05.workers.dev" ||
    api.ratelimits?.length !== 2 ||
    ![
      ["AUTH_IP_LIMITER", "25001", 20],
      ["AUTH_GLOBAL_LIMITER", "25002", 300],
    ].every(([name, id, limit]) =>
      api.ratelimits.some(
        (entry) =>
          entry.name === name &&
          entry.namespace_id === id &&
          entry.simple?.limit === limit &&
          entry.simple?.period === 60
      )
    ) ||
    database?.binding !== "DB" ||
    database.database_name !== "sales-visit-dev" ||
    database.database_id !== "66aadb98-21f9-413e-8646-7347555b2268" ||
    database.migrations_dir !== "../../packages/db/migrations" ||
    Object.keys(database).length !== 4 ||
    production.d1_databases.some(
      (db) =>
        db.database_id.toLowerCase() === database.database_id.toLowerCase()
    ) ||
    api.services?.length ||
    api.env ||
    bot.name !== "sales-visit-bot-dev" ||
    bot.services?.length !== 1 ||
    bot.services[0].binding !== "IDENTITY" ||
    bot.services[0].service !== api.name ||
    bot.services[0].entrypoint !== "BotIdentity" ||
    Object.keys(bot.services[0]).length !== 3 ||
    bot.d1_databases?.length ||
    bot.env ||
    web.name !== "sales-visit-dev" ||
    web.d1_databases?.length ||
    web.services?.length ||
    web.env
  )
    throw new Error(
      "Development sandbox target or service binding is not approved"
    );
}
export function checkDevSandbox() {
  validateDevSandbox(
    read("apps/api/wrangler.dev.jsonc"),
    read("apps/bot/wrangler.dev.jsonc"),
    read("apps/web/wrangler.dev.jsonc"),
    read("apps/api/wrangler.jsonc")
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  checkDevSandbox();
  console.log(
    "Development sandbox configuration verified (no remote operations)."
  );
}
