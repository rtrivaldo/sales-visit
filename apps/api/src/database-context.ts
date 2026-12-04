import type { Context } from "hono";

import { demoEnabled, type DemoEnvironment } from "./demo-auth.ts";
import type { WebAccount, WebEnv } from "./web-auth.ts";

export type AccountRealm = "real" | "demo";
export type RealmEnvironment = DemoEnvironment & {
  DB: D1Database;
  DEMO_DB?: D1Database;
  ACCOUNT_REALM_MODE?: string;
};
export interface DatabaseContext {
  readonly realm: AccountRealm;
  readonly database: D1Database;
  readonly account: WebAccount;
}
export class DatabaseUnavailable extends Error {}

// Compatibility policy only, never a source of authenticated account realm.
// Both databases have the same schema; guarded setup marks only DEMO_DB.
export const dedicatedDemoSql =
  "EXISTS(SELECT 1 FROM database_metadata WHERE singleton=1 AND realm='demo' AND maintenance=0)";

export async function realDatabase(database: D1Database): Promise<D1Database> {
  const marker = await database
    .prepare("SELECT realm FROM database_metadata WHERE singleton=1")
    .first<{ realm: string }>();
  if (marker?.realm !== "real")
    throw new DatabaseUnavailable(
      "Real authentication database is not initialized correctly"
    );
  return database;
}

export async function demoDatabase(
  env: RealmEnvironment,
  revokeOnly = false
): Promise<D1Database> {
  if (
    (!revokeOnly && !demoEnabled(env)) ||
    env.ACCOUNT_REALM_MODE !== "dual-d1" ||
    !env.DEMO_DB ||
    env.DEMO_DB === env.DB
  )
    throw new DatabaseUnavailable("Database demo tidak tersedia.");
  const marker = await env.DEMO_DB.prepare(
    "SELECT realm,maintenance FROM database_metadata WHERE singleton=1"
  ).first<{ realm: string; maintenance: number }>();
  if (marker?.realm !== "demo" || (!revokeOnly && marker.maintenance !== 0))
    throw new DatabaseUnavailable("Database demo belum diinisialisasi.");
  return env.DEMO_DB;
}

// A discriminator chooses ONE credential store. It grants no authority: callers
// must validate its hash, realm, expiry, revocation and live account in that store.
// Bare legacy tokens route only to real DB; legacy demo credentials are rejected.
export function webCredential(request: Request) {
  const match = /^Bearer ((demo\.)?[a-f0-9]{64})$/.exec(
    request.headers.get("Authorization") ?? ""
  );
  return match
    ? {
        token: match[1]!,
        realm: match[2] ? ("demo" as const) : ("real" as const),
      }
    : null;
}

export function businessDatabase(c: Context<WebEnv>): D1Database {
  const resolved = c.get("database");
  if (!resolved)
    throw new DatabaseUnavailable("Authenticated database context is required");
  return resolved.database;
}
