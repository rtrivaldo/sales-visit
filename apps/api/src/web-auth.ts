import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

import {
  demoDatabase,
  realDatabase as verifiedRealDatabase,
  webCredential,
  type DatabaseContext,
  type RealmEnvironment,
} from "./database-context.ts";
import {
  demoEnabled,
  demoWriteEnabled,
  demoEligibility,
  demoAccountQuery,
  type DemoEnvironment,
} from "./demo-auth.ts";
export { demoEnabled, demoEligibility } from "./demo-auth.ts";

import {
  FirstOwnerBootstrapError,
  IdentityOperations,
  type BootstrapEnvironment,
} from "./identity.ts";

const telegramKeys = createRemoteJWKSet(
  URL.parse("https://oauth.telegram.org/.well-known/jwks.json")!
);
const random = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
export const hashToken = async (token: string) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))
    ),
    (b) => b.toString(16).padStart(2, "0")
  ).join("");
export interface WebAccount {
  id: string;
  role: "owner" | "admin" | "supervisor" | "sales_force";
  salesForceId: string | null;
  name: string;
  realm?: "real" | "demo";
  demo?: { environment: string; writable: boolean };
}
export type WebEnv = {
  Bindings: ApiBindings & BootstrapEnvironment & Partial<RealmEnvironment>;
  Variables: {
    account: WebAccount;
    database: DatabaseContext;
    demoDatabase: D1Database;
  };
};
export function configured(env: ApiBindings) {
  return (
    /^[1-9][0-9]*$/.test(env.TELEGRAM_CLIENT_ID ?? "") &&
    Number.isSafeInteger(Number(env.TELEGRAM_CLIENT_ID)) &&
    typeof env.AUTH_IP_LIMITER?.limit === "function" &&
    typeof env.AUTH_GLOBAL_LIMITER?.limit === "function"
  );
}

// profile scope returns `id` at the top level, not `sub` (nor callback.user).
export async function verifyTelegram(
  token: string,
  clientId: string,
  keys: JWTVerifyGetKey = telegramKeys
) {
  const { payload } = await jwtVerify(token, keys, {
    issuer: "https://oauth.telegram.org",
    audience: clientId,
    algorithms: ["RS256"],
    requiredClaims: ["exp", "iat", "nonce", "id"],
    clockTolerance: 30,
    maxTokenAge: "5m",
  });
  if (
    typeof payload.iat !== "number" ||
    payload.iat > Date.now() / 1000 + 30 ||
    typeof payload.nonce !== "string" ||
    !/^[a-f0-9]{64}$/.test(payload.nonce)
  )
    throw new Error("Invalid proof");
  // Validate only signed claims, after JOSE and nonce validation. Keep string
  // IDs as text: converting through Number could round a distinct identity.
  const id = payload.id;
  if (
    !(
      (typeof id === "string" && /^[1-9][0-9]*(?![\s\S])/.test(id)) ||
      (typeof id === "number" && Number.isSafeInteger(id) && id > 0)
    )
  )
    throw new Error("Invalid proof");
  return { telegramId: String(id), nonce: payload.nonce };
}

export async function issueSession(
  db: D1Database,
  account: WebAccount,
  demoOnly = false,
  replacedDemoHash?: string,
  telegram?: { actorId: string; generation: string },
  lifetimeMs = 3600000
) {
  const token = (demoOnly ? "demo." : "") + random(),
    now = Date.now(),
    expiresAt = now + lifetimeMs;
  // Recheck demo eligibility in the write itself, not just a preflight read.
  const newHash = await hashToken(token);
  const telegramGuard = demoOnly
    ? `EXISTS(SELECT 1 FROM telegram_demo_sessions ds WHERE ds.telegram_user_id=? AND ds.session_key=? AND ds.user_id=u.id AND ds.expires_at>unixepoch('subsec')*1000)`
    : `EXISTS(SELECT 1 FROM telegram_identities t WHERE t.user_id=u.id AND t.telegram_user_id=?)
       AND NOT EXISTS(SELECT 1 FROM telegram_realm_routes route WHERE route.telegram_user_id=?)
       AND NOT EXISTS(SELECT 1 FROM telegram_demo_sessions legacy WHERE legacy.telegram_user_id=?)`;
  const insert = db
    .prepare(`INSERT INTO web_sessions (token_hash, user_id, created_at, expires_at, demo_mode,telegram_actor_id,telegram_session_key)
    SELECT ?, u.id, ?, ?, ?, ?, ? FROM users u WHERE u.id = ? AND u.status='active' AND (? = 0 OR (${demoEligibility}))
      AND (? IS NULL OR (${telegramGuard})) RETURNING token_hash`)
    .bind(
      newHash,
      now,
      expiresAt,
      demoOnly ? 1 : 0,
      telegram?.actorId ?? null,
      telegram?.generation ?? null,
      account.id,
      demoOnly ? 1 : 0,
      telegram?.actorId ?? null,
      ...(demoOnly
        ? [telegram?.actorId ?? null, telegram?.generation ?? null]
        : [
            telegram?.actorId ?? null,
            telegram?.actorId ?? null,
            telegram?.actorId ?? null,
          ])
    );
  const issued =
    demoOnly && replacedDemoHash
      ? (
          await db.batch([
            insert,
            db
              .prepare(`UPDATE web_sessions SET revoked_at=? WHERE token_hash=? AND demo_mode=1
          AND EXISTS(SELECT 1 FROM web_sessions WHERE token_hash=?)`)
              .bind(now, replacedDemoHash, newHash),
          ])
        )[0]?.results[0]
      : await insert.first();
  return issued
    ? {
        token,
        expiresAt,
        account: {
          ...account,
          realm: demoOnly ? ("demo" as const) : ("real" as const),
        },
      }
    : null;
}

export async function liveAccount(
  db: D1Database,
  userId: string
): Promise<WebAccount | null> {
  const row = await db
    .prepare(`SELECT u.id, u.role, u.sales_force_id AS salesForceId,
    CASE WHEN t.user_id IS NOT NULL THEN coalesce(t.first_name, u.display_name, 'Akun Telegram')
      ELSE trim(u.display_name) END AS name FROM users u
    LEFT JOIN telegram_identities t ON t.user_id = u.id
    WHERE u.id = ? AND u.status = 'active' AND u.role IN ('owner','admin','supervisor','sales_force')
      AND (t.user_id IS NOT NULL OR (${demoEligibility}))`)
    .bind(userId)
    .first<WebAccount>();
  if (!row) return null;
  if (row.role === "sales_force") {
    const link = await db
      .prepare(`SELECT s.id FROM sales_force s WHERE s.id = ?
      AND (SELECT count(*) FROM users WHERE sales_force_id = s.id) = 1`)
      .bind(row.salesForceId)
      .first();
    if (!link) return null;
  }
  return row;
}
export async function resolveWebSession(
  request: Request,
  realDatabase: D1Database,
  env: DemoEnvironment & Partial<RealmEnvironment> = {}
): Promise<DatabaseContext | null> {
  const credential = webCredential(request);
  if (!credential || (credential.realm === "demo" && !demoEnabled(env)))
    return null;
  const db =
    credential.realm === "demo"
      ? await demoDatabase({ ...env, DB: realDatabase })
      : await verifiedRealDatabase(realDatabase);
  const hash = await hashToken(credential.token);
  const session = await db
    .prepare(`SELECT user_id AS userId, demo_mode AS demoMode FROM web_sessions
    WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?`)
    .bind(hash, Date.now())
    .first<{ userId: string; demoMode: number }>();
  if (!session || session.demoMode !== (credential.realm === "demo" ? 1 : 0))
    return null;
  const account = await liveAccount(db, session.userId);
  if (!account) return null;
  const real = await db
    .prepare("SELECT 1 FROM telegram_identities WHERE user_id=?")
    .bind(account.id)
    .first();
  // A demo credential cannot become a real credential after account linking.
  if (credential.realm === "real" && !real) return null;
  if (credential.realm === "demo" && real) return null;
  return Object.freeze({
    realm: credential.realm,
    database: db,
    account: {
      ...account,
      realm: credential.realm,
      ...(credential.realm === "demo"
        ? {
            demo: {
              environment: env.APP_ENV!,
              writable: demoWriteEnabled(env),
            },
          }
        : {}),
    },
  });
}
// Compatibility adapter for narrowly scoped credential inspection. Business
// handlers use authenticateWeb() so the DB and live account resolve only once.
export async function sessionAccount(
  request: Request,
  db: D1Database,
  env: DemoEnvironment & Partial<RealmEnvironment> = {}
) {
  return (await resolveWebSession(request, db, env))?.account ?? null;
}
export async function authenticateWeb(c: Context<WebEnv>) {
  const cached = c.get("database");
  if (cached) return cached.account;
  const resolved = await resolveWebSession(c.req.raw, c.env.DB, c.env);
  if (!resolved) return null;
  c.set("database", resolved);
  c.set("account", resolved.account);
  return resolved.account;
}
export function authRoutes(keys: JWTVerifyGetKey = telegramKeys) {
  const app = new Hono<WebEnv>();
  app.on("POST", ["/challenge", "/telegram"], async (c, next) => {
    if (!configured(c.env)) return c.json({ error: "Login unavailable" }, 503);
    // Cloudflare overwrites this header for incoming Internet traffic. Never use
    // forwarded headers, unverified profile IDs, challenge references or tokens.
    const ip = c.req.header("CF-Connecting-IP");
    if (!ip || !/^[0-9a-f:.]{3,45}$/i.test(ip))
      return c.json({ error: "Login unavailable" }, 503);
    try {
      const ipDecision = await c.env.AUTH_IP_LIMITER.limit({
        key: `web-auth:ip:${await hashToken(ip)}`,
      });
      if (typeof ipDecision?.success !== "boolean")
        throw new Error("Unavailable limiter");
      if (!ipDecision.success) {
        c.header("Retry-After", "60");
        return c.json({ error: "Too many requests" }, 429);
      }
      const globalDecision = await c.env.AUTH_GLOBAL_LIMITER.limit({
        key: "web-auth:all",
      });
      if (typeof globalDecision?.success !== "boolean")
        throw new Error("Unavailable limiter");
      if (!globalDecision.success) {
        c.header("Retry-After", "60");
        return c.json({ error: "Too many requests" }, 429);
      }
    } catch {
      return c.json({ error: "Login unavailable" }, 503);
    }
    await next();
  });
  app.use(
    "*",
    bodyLimit({
      maxSize: 16384,
      onError: (c) => c.json({ error: "Invalid request" }, 400),
    })
  );
  app.use("/demo/*", async (c, next) => {
    if (!demoEnabled(c.env)) return c.notFound();
    try {
      c.set("demoDatabase", await demoDatabase(c.env));
    } catch {
      return c.json({ error: "Database demo tidak tersedia." }, 503);
    }
    await next();
  });
  app.get("/demo/accounts", async (c) => {
    const rows = await c
      .get("demoDatabase")
      .prepare(`${demoAccountQuery} WHERE ${demoEligibility}
      ORDER BY u.role, u.display_name, u.id`)
      .all<WebAccount>();
    return c.json({ environment: c.env.APP_ENV, items: rows.results });
  });
  app.post("/demo/login", async (c) => {
    let input: unknown;
    try {
      input = await c.req.json();
    } catch {
      return c.json({ error: "Invalid request" }, 400);
    }
    if (
      !input ||
      typeof input !== "object" ||
      !("userId" in input) ||
      typeof input.userId !== "string" ||
      !input.userId ||
      input.userId.length > 256 ||
      Object.keys(input).length !== 1
    )
      return c.json({ error: "Invalid request" }, 400);
    const eligible = await c
      .get("demoDatabase")
      .prepare(`SELECT u.id FROM users u WHERE u.id = ? AND ${demoEligibility}`)
      .bind(input.userId)
      .first();
    const account =
      eligible && (await liveAccount(c.get("demoDatabase"), input.userId));
    if (!account) return c.json({ error: "Login failed" }, 401);
    account.demo = {
      environment: c.env.APP_ENV!,
      writable: demoWriteEnabled(c.env),
    };
    const previous = webCredential(c.req.raw);
    const session = await issueSession(
      c.get("demoDatabase"),
      account,
      true,
      previous?.realm === "demo" ? await hashToken(previous.token) : undefined
    );
    return session ? c.json(session) : c.json({ error: "Login failed" }, 401);
  });
  app.get("/config", (c) =>
    configured(c.env)
      ? c.json({
          clientId: Number(c.env.TELEGRAM_CLIENT_ID),
          scope: ["profile"],
        })
      : c.json({ error: "Login unavailable" }, 503)
  );
  app.post("/challenge", async (c) => {
    if (!configured(c.env)) return c.json({ error: "Login unavailable" }, 503);
    const id = random(),
      nonce = random(),
      now = Date.now(),
      expiresAt = now + 180000;
    // Bounded retention cleanup after the shared auth abuse budgets permit work.
    await c.env.DB.batch([
      c.env.DB.prepare(
        "DELETE FROM web_login_challenges WHERE id IN (SELECT id FROM web_login_challenges WHERE expires_at < ? LIMIT 100)"
      ).bind(now - 3600000),
      c.env.DB.prepare(
        "INSERT INTO web_login_challenges (id, nonce, created_at, expires_at) VALUES (?, ?, ?, ?)"
      ).bind(id, nonce, now, expiresAt),
    ]);
    return c.json({ challenge: id, nonce, expiresAt });
  });
  app.post("/telegram", async (c) => {
    if (!configured(c.env)) return c.json({ error: "Login unavailable" }, 503);
    let input: unknown;
    try {
      input = await c.req.json();
    } catch {
      return c.json({ error: "Invalid request" }, 400);
    }
    if (
      !input ||
      typeof input !== "object" ||
      !("idToken" in input) ||
      !("challenge" in input) ||
      typeof input.idToken !== "string" ||
      input.idToken.length > 14000 ||
      typeof input.challenge !== "string" ||
      !/^[a-f0-9]{64}$/.test(input.challenge) ||
      Object.keys(input).some((k) => !["idToken", "challenge"].includes(k))
    )
      return c.json({ error: "Invalid request" }, 400);
    let proof;
    try {
      proof = await verifyTelegram(
        input.idToken,
        c.env.TELEGRAM_CLIENT_ID,
        keys
      );
    } catch {
      return c.json({ error: "Login failed" }, 401);
    }
    const now = Date.now();
    // Conditional UPDATE RETURNING is the sole winner even for concurrent callbacks.
    const consumed =
      await c.env.DB.prepare(`UPDATE web_login_challenges SET consumed_at = ?
      WHERE id = ? AND nonce = ? AND consumed_at IS NULL AND expires_at > ? RETURNING id`)
        .bind(now, input.challenge, proof.nonce, now)
        .first();
    if (!consumed) return c.json({ error: "Login failed" }, 401);
    await verifiedRealDatabase(c.env.DB);
    try {
      await new IdentityOperations(c.env.DB, c.env).bootstrapVerifiedTelegram({
        telegramUserId: proof.telegramId,
      });
    } catch (error) {
      // Operator-actionable diagnostics, never the token, profile or challenge.
      console.error(
        error instanceof FirstOwnerBootstrapError
          ? error.message
          : "First Owner initialization database failure: inspect schema and binding"
      );
      return c.json(
        { error: "Inisialisasi Admin gagal. Hubungi operator." },
        503
      );
    }
    const identity = await c.env.DB.prepare(
      "SELECT user_id AS userId FROM telegram_identities WHERE telegram_user_id = ?"
    )
      .bind(proof.telegramId)
      .first<{ userId: string }>();
    const account = identity && (await liveAccount(c.env.DB, identity.userId));
    if (!account) return c.json({ error: "Login failed" }, 401);
    const session = await issueSession(c.env.DB, account);
    return session ? c.json(session) : c.json({ error: "Login failed" }, 401);
  });
  // A disabled account may still destroy its own credential, never read data.
  app.post("/logout", async (c) => {
    const credential = webCredential(c.req.raw);
    if (!credential) return c.json({ error: "Unauthorized" }, 401);
    const selected =
      credential.realm === "demo"
        ? await demoDatabase(c.env, true)
        : await verifiedRealDatabase(c.env.DB);
    const now = Date.now();
    const revoked = await selected
      .prepare(
        "UPDATE web_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ? RETURNING token_hash"
      )
      .bind(now, await hashToken(credential.token), now)
      .first();
    if (!revoked) return c.json({ error: "Unauthorized" }, 401);
    return c.json({ ok: true });
  });
  app.use("*", async (c, next) => {
    const account = await authenticateWeb(c);
    if (!account) return c.json({ error: "Unauthorized" }, 401);
    c.set("account", account);
    await next();
  });
  app.get("/me", (c) => c.json({ account: c.get("account") }));
  return app;
}
