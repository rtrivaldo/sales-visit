import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { parse } from "jsonc-parser";

import { validateActiveDeployment as validateDevSandbox } from "./ci/targets.mjs";

const read = (path) =>
  parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const approved = () => {
  const config = read("apps/api/wrangler.dev.jsonc");
  config.d1_databases[1].database_id = "22222222-2222-4222-8222-222222222222";
  return config;
};
const fixtures = () => [
  approved(),
  read("apps/bot/wrangler.dev.jsonc"),
  read("apps/web/wrangler.dev.jsonc"),
  read("apps/api/wrangler.jsonc"),
];
test("active deployment pins BOTH D1s and the existing service targets, and rejects the unprovisioned UUID", () => {
  const missing = fixtures();
  missing[0] = read("apps/api/wrangler.dev.jsonc");
  assert.doesNotThrow(() => validateDevSandbox(...missing));
  missing[0].d1_databases[1].database_id = "<DEMO_DATABASE_UUID>";
  assert.throws(() => validateDevSandbox(...missing), /UUID required/);
  assert.doesNotThrow(() => validateDevSandbox(...fixtures()));
  const readOnly = fixtures();
  readOnly[0].vars.DEMO_WRITE_ENABLED = "false";
  assert.doesNotThrow(() => validateDevSandbox(...readOnly));
  for (const mutate of [
    ([a]) => {
      a.vars.ID_TELEGRAM_OWNER_PERTAMA = "other";
    },
    ([a]) => {
      a.vars.TELEGRAM_CLIENT_ID = "1";
    },
    ([a]) => {
      a.vars.WEB_ORIGINS = "*";
    },
    ([a]) => {
      a.ratelimits = [];
    },
    ([a]) => {
      a.d1_databases[1].database_id = a.d1_databases[0].database_id;
    },
    ([a, , , p]) => {
      a.d1_databases[1].database_id = p.d1_databases[0].database_id;
    },
    ([a]) => {
      delete a.vars.DEMO_WRITE_ENABLED;
    },
    ([a]) => {
      a.vars.DEMO_WRITE_ENABLED = "TRUE";
    },
    ([a]) => {
      a.vars.APP_ENV = "production";
    },
    ([a, , , p]) => {
      a.d1_databases[0].database_id = p.d1_databases[0].database_id;
    },
    ([, b]) => {
      b.services[0].service = "sales-visit-api";
    },
    ([a, , , p]) => {
      a.d1_databases[0].preview_database_id = p.d1_databases[0].database_id;
    },
    ([a]) => {
      a.services = [{ binding: "DB", service: "production" }];
    },
    ([a]) => {
      a.env = { production: {} };
    },
    ([, , w]) => {
      w.d1_databases = [{}];
    },
  ]) {
    const config = fixtures();
    mutate(config);
    assert.throws(
      () => validateDevSandbox(...config),
      /not approved|Unapproved/
    );
  }
});
