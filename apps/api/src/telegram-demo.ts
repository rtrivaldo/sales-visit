import {
  botActorSchema,
  observeTelegramOperation,
  planningIdSchema,
  type BotActor,
  type BotDemoResult,
  type DemoAccount,
  type Account,
} from "@sales-visit/contracts";

import {
  demoDatabase,
  dedicatedDemoSql,
  realDatabase,
  type DatabaseContext,
  type RealmEnvironment,
} from "./database-context.ts";
import {
  demoEnabled,
  demoWriteEnabled,
  demoEligibility,
  demoAccountQuery,
} from "./demo-auth.ts";
import type { DemoVisitSession } from "./visits/demo-store.ts";

// Runs only inside the already selected business database. Never joins a real
// identity to a demo persona. Local credentials allow transactional live guards.
export const demoActorCte = `WITH actor AS (
  SELECT u.id AS userId, u.role, u.sales_force_id AS salesForceId FROM users u
  JOIN telegram_demo_sessions session ON session.user_id=u.id
  WHERE session.telegram_user_id=? AND session.expires_at>unixepoch('subsec')*1000
    AND ${dedicatedDemoSql} AND ${demoEligibility}
)`;
type Route = { sessionKey: string; expiresAt: number };
export type TelegramDemoContext = DatabaseContext & {
  generation: string;
  expiresAt: number;
};

export class TelegramDemo {
  private readonly env: RealmEnvironment;
  constructor(env: RealmEnvironment) {
    this.env = env;
  }
  private valid(actor: BotActor) {
    return demoEnabled(this.env) && botActorSchema.safeParse(actor).success;
  }
  private async route(actor: BotActor) {
    const database = await realDatabase(this.env.DB);
    return database
      .prepare(
        "SELECT session_key AS sessionKey, expires_at AS expiresAt FROM telegram_realm_routes WHERE telegram_user_id=?"
      )
      .bind(actor.telegramUserId)
      .first<Route>();
  }
  async active(actor: BotActor) {
    if (!botActorSchema.safeParse(actor).success) return false;
    if (await this.route(actor)) return true;
    // Legacy credentials are tombstones, not an excuse to search the new DB or
    // fall back to real permissions. Explicit logout is required to clear them.
    return !!(await this.env.DB.prepare(
      "SELECT 1 FROM telegram_demo_sessions WHERE telegram_user_id=?"
    )
      .bind(actor.telegramUserId)
      .first());
  }
  async resolve(
    actor: BotActor
  ): Promise<TelegramDemoContext | "real" | "expired"> {
    return observeTelegramOperation("realm_resolution", "other", () =>
      this.resolveSelectedRealm(actor)
    );
  }
  private async resolveSelectedRealm(
    actor: BotActor
  ): Promise<TelegramDemoContext | "real" | "expired"> {
    if (!botActorSchema.safeParse(actor).success) return "expired";
    const route = await this.route(actor);
    if (!route) {
      const legacy = await this.env.DB.prepare(
        "SELECT 1 FROM telegram_demo_sessions WHERE telegram_user_id=?"
      )
        .bind(actor.telegramUserId)
        .first();
      return legacy ? "expired" : "real";
    }
    if (!this.valid(actor) || route.expiresAt <= Date.now()) return "expired";
    try {
      const database = await demoDatabase(this.env);
      const account = await database
        .prepare(`${demoAccountQuery} JOIN telegram_demo_sessions session ON session.user_id=u.id
        WHERE session.telegram_user_id=? AND session.session_key=? AND session.expires_at>? AND ${demoEligibility}`)
        .bind(actor.telegramUserId, route.sessionKey, Date.now())
        .first<DemoAccount>();
      if (!account) {
        await database
          .prepare(`DELETE FROM telegram_demo_visit_drafts WHERE user_id=? AND session_key=?
          AND NOT EXISTS(SELECT 1 FROM telegram_demo_sessions WHERE telegram_user_id=? AND session_key=? AND expires_at>?)`)
          .bind(
            actor.telegramUserId,
            route.sessionKey,
            actor.telegramUserId,
            route.sessionKey,
            Date.now()
          )
          .run();
        return "expired";
      }
      return Object.freeze({
        realm: "demo",
        database,
        generation: route.sessionKey,
        expiresAt: route.expiresAt,
        account: {
          ...account,
          realm: "demo" as const,
          demo: {
            environment: this.env.APP_ENV!,
            writable: demoWriteEnabled(this.env),
          },
        },
      });
    } catch {
      return "expired";
    }
  }
  async failure(actor: BotActor): Promise<"demo_expired" | "demo_unavailable"> {
    try {
      const route = await this.route(actor);
      if (!route || route.expiresAt <= Date.now() || !this.valid(actor))
        return "demo_expired";
      await demoDatabase(this.env);
      return "demo_expired";
    } catch {
      return "demo_unavailable";
    }
  }
  async accounts(actor: BotActor) {
    if (!this.valid(actor)) return { ok: false } as const;
    try {
      const db = await demoDatabase(this.env);
      const rows = await db
        .prepare(
          `${demoAccountQuery} WHERE ${demoEligibility} ORDER BY u.role,u.display_name,u.id`
        )
        .all<DemoAccount>();
      return { ok: true, items: rows.results } as const;
    } catch {
      return { ok: false } as const;
    }
  }
  async login(actor: BotActor, accountId: unknown): Promise<BotDemoResult> {
    if (!this.valid(actor)) return { ok: false, code: "disabled" };
    const parsed = planningIdSchema.safeParse(accountId);
    if (!parsed.success) return { ok: false, code: "invalid" };
    try {
      const db = await demoDatabase(this.env);
      if (
        !(await db
          .prepare(`SELECT 1 FROM users u WHERE u.id=? AND ${demoEligibility}`)
          .bind(parsed.data)
          .first())
      )
        return { ok: false, code: "unavailable" };
      const now = Date.now(),
        generation = crypto.randomUUID();
      // Install a fail-closed route before touching the target DB. An interrupted
      // switch cannot restore underlying real mutation permissions. No cross-DB
      // transaction is assumed; mismatched generations require a fresh login.
      const control = await realDatabase(this.env.DB);
      await control.batch([
        control
          .prepare(`INSERT INTO telegram_realm_routes(telegram_user_id,session_key,created_at,expires_at)
          VALUES(?,?,?,?) ON CONFLICT(telegram_user_id) DO UPDATE SET session_key=excluded.session_key,created_at=excluded.created_at,expires_at=excluded.expires_at`)
          .bind(actor.telegramUserId, generation, now, now + 3600000),
        // Fence real Bot work in the SAME transaction as installing the route.
        // Unrelated browser credentials have no telegram_actor_id and survive.
        control
          .prepare(
            "UPDATE web_sessions SET revoked_at=? WHERE telegram_actor_id=? AND revoked_at IS NULL"
          )
          .bind(now, actor.telegramUserId),
      ]);
      const [issued] = await db.batch([
        db
          .prepare(`INSERT INTO telegram_demo_sessions(telegram_user_id,user_id,created_at,expires_at,session_key)
          SELECT ?,u.id,?,?,? FROM users u WHERE u.id=? AND ${demoEligibility}
          ON CONFLICT(telegram_user_id) DO UPDATE SET user_id=excluded.user_id,created_at=excluded.created_at,expires_at=excluded.expires_at,session_key=excluded.session_key RETURNING user_id`)
          .bind(
            actor.telegramUserId,
            now,
            now + 3600000,
            generation,
            parsed.data
          ),
        db
          .prepare(
            "UPDATE web_sessions SET revoked_at=? WHERE telegram_actor_id=? AND revoked_at IS NULL"
          )
          .bind(now, actor.telegramUserId),
        db
          .prepare(
            `DELETE FROM telegram_demo_visit_drafts WHERE user_id=? AND EXISTS(SELECT 1 FROM telegram_demo_sessions WHERE telegram_user_id=? AND session_key=?)`
          )
          .bind(actor.telegramUserId, actor.telegramUserId, generation),
      ]);
      if (!issued?.results.length) return { ok: false, code: "unavailable" };
      return this.status(actor);
    } catch {
      return { ok: false, code: "unavailable" };
    }
  }
  async status(actor: BotActor): Promise<BotDemoResult> {
    if (!this.valid(actor)) return { ok: false, code: "disabled" };
    const selected = await this.resolve(actor);
    if (selected === "real") return { ok: true, data: null };
    if (selected === "expired")
      return {
        ok: false,
        code:
          (await this.failure(actor)) === "demo_unavailable"
            ? "unavailable"
            : "expired",
      };
    const { id, role, salesForceId, name } = selected.account;
    return {
      ok: true,
      data: {
        account: { id, role, salesForceId, name },
        expiresAt: selected.expiresAt,
        ...(demoWriteEnabled(this.env) ? { writable: true } : {}),
      },
    };
  }
  async visitSession(
    actor: BotActor
  ): Promise<DemoVisitSession | "real" | "forbidden" | "expired"> {
    const selected = await this.resolve(actor);
    if (typeof selected === "string") return selected;
    if (
      selected.account.role !== "sales_force" ||
      !selected.account.salesForceId
    )
      return "forbidden";
    return {
      key: selected.generation,
      userId: selected.account.id,
      salesForceId: selected.account.salesForceId,
      expiresAt: selected.expiresAt,
    };
  }
  async logout(actor: BotActor): Promise<BotDemoResult> {
    if (!botActorSchema.safeParse(actor).success)
      return { ok: false, code: "invalid" };
    const route = await this.route(actor);
    if (route) {
      try {
        const db = await demoDatabase(this.env, true);
        await db.batch([
          db
            .prepare(
              "UPDATE web_sessions SET revoked_at=? WHERE telegram_actor_id=? AND telegram_session_key=?"
            )
            .bind(Date.now(), actor.telegramUserId, route.sessionKey),
          db
            .prepare(
              "DELETE FROM telegram_demo_sessions WHERE telegram_user_id=? AND session_key=?"
            )
            .bind(actor.telegramUserId, route.sessionKey),
        ]);
        await this.env.DB.prepare(
          "DELETE FROM telegram_realm_routes WHERE telegram_user_id=? AND session_key=?"
        )
          .bind(actor.telegramUserId, route.sessionKey)
          .run();
      } catch {
        return { ok: false, code: "unavailable" };
      }
    }
    await this.env.DB.prepare(
      "DELETE FROM telegram_demo_sessions WHERE telegram_user_id=?"
    )
      .bind(actor.telegramUserId)
      .run();
    return { ok: true, data: null };
  }
  async me(actor: BotActor) {
    if (!botActorSchema.safeParse(actor).success)
      return { ok: false, code: "invalid" } as const;
    const selected = await this.resolve(actor);
    if (typeof selected === "string")
      return selected === "real"
        ? ({ ok: true, data: null } as const)
        : ({ ok: false, code: await this.failure(actor) } as const);
    const row = await selected.database
      .prepare(`${demoActorCte}
      SELECT u.id, ? AS telegramUserId,u.status,u.role,u.sales_force_id AS salesForceId,
      NULL AS username,trim(u.display_name) AS firstName,NULL AS lastName,u.created_at AS createdAt
      FROM users u JOIN actor ON actor.userId=u.id WHERE u.id=?`)
      .bind(actor.telegramUserId, actor.telegramUserId, selected.account.id)
      .first<Account>();
    return row
      ? ({ ok: true, data: { ...row, realm: "demo" as const } } as const)
      : ({ ok: false, code: await this.failure(actor) } as const);
  }
}
