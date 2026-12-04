import { isAdministrator } from "@sales-visit/contracts";
import {
  demoAccountCreateSchema,
  accountRoleSchema,
  planningIdSchema,
  webUserRoleSchema,
  webOperationIdSchema,
  webOperationDeadline,
  type WebOperationOutcome,
  webUserTargetSchema,
  type ManagedAccount,
} from "@sales-visit/contracts";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";

import {
  operationRange,
  operationWindowMs,
  operationWriteGuard,
  operationWriteBindings,
} from "./admin-operation.ts";
import {
  managementGuard,
  managementOutcome,
  managementUserScope,
  managementSfScope,
  sandboxAudit,
  managementDenied,
} from "./admin-sandbox.ts";
import { businessDatabase } from "./database-context.ts";
import { demoWriteEnabled } from "./demo-auth.ts";
import {
  webAccountQuery as accountQuery,
  IdentityOperations,
} from "./identity.ts";
import {
  demoEnabled,
  hashToken,
  authenticateWeb,
  type WebEnv,
} from "./web-auth.ts";

// A failed in-transaction guard may mean logout, expiry, disabling, or demotion
// since middleware. Reclassify without disclosing target records.
const denied = managementDenied;

export function adminUserRoutes() {
  const app = new Hono<WebEnv>();
  app.use("*", async (c, next) => {
    const account = await authenticateWeb(c);
    if (!account) return c.json({ error: "Unauthorized" }, 401);
    if (
      !isAdministrator(account.role) ||
      (account.demo && c.req.method === "POST" && !demoWriteEnabled(c.env))
    )
      return c.json({ error: "Forbidden" }, 403);
    c.set("account", account);
    await next();
  });
  app.use(
    "*",
    bodyLimit({
      maxSize: 16384,
      onError: (c) => c.json({ error: "Invalid request" }, 400),
    })
  );

  // A primary read after the cutoff fences out a delayed POST: either its
  // serialized batch already committed an audit, or its write guard must fail.
  app.get("/operations/new", async (c) => {
    const webAdminGuard = managementGuard(c.env, !!c.get("account").demo, true);
    const hash = await hashToken(c.req.header("Authorization")!.slice(7));
    const row = await businessDatabase(c)
      .withSession("first-primary")
      .prepare(
        `SELECT CAST(unixepoch('subsec') * 1000 AS INTEGER) AS now WHERE ${webAdminGuard}`
      )
      .bind(hash)
      .first<{ now: number }>();
    if (!row)
      return c.json(
        { error: "Access denied" },
        await denied(c.req.raw, businessDatabase(c))
      );
    return c.json({
      operationId: `web:${row.now + operationWindowMs}:${crypto.randomUUID()}`,
    });
  });
  app.get("/operations/:operationId", async (c) => {
    const demo = !!c.get("account").demo;
    const webAdminGuard = managementGuard(c.env, demo);
    const parsed = webOperationIdSchema.safeParse(c.req.param("operationId"));
    if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
    const hash = await hashToken(c.req.header("Authorization")!.slice(7));
    // One primary statement observes both the audit and database clock. Never
    // infer non-commit from a possibly stale replica or a pre-request timestamp.
    const outcome = await businessDatabase(c)
      .withSession("first-primary")
      .prepare(
        `SELECT ${managementOutcome("access_audit", demo)} AS status WHERE ${webAdminGuard}`
      )
      .bind(
        ...operationRange(parsed.data),
        ...operationRange(parsed.data),
        hash,
        webOperationDeadline(parsed.data),
        hash
      )
      .first<WebOperationOutcome | { status: "forbidden" }>();
    if (!outcome)
      return c.json(
        { error: "Access denied" },
        await denied(c.req.raw, businessDatabase(c))
      );
    if (outcome.status === "forbidden")
      return c.json({ error: "Access denied" }, 403);
    return c.json(outcome);
  });

  app.get("/sales-force-options", async (c) => {
    const demo = !!c.get("account").demo;
    const webAdminGuard = managementGuard(c.env, demo);
    if (!demo && c.req.query("sandbox") === "demo")
      return c.json({ error: "Forbidden" }, 403);
    const optionDemo = demo;
    if (optionDemo && !demoEnabled(c.env)) return c.notFound();
    const after = c.req.query("after") ?? "";
    if (after.length > 256) return c.json({ error: "Invalid request" }, 400);
    const hash = await hashToken(c.req.header("Authorization")!.slice(7));
    const [permission, rows] = await businessDatabase(c).batch([
      businessDatabase(c).prepare(`SELECT 1 WHERE ${webAdminGuard}`).bind(hash),
      businessDatabase(c)
        .prepare(`SELECT sf.id, sf.name FROM sales_force sf
        WHERE sf.id > ? AND ${managementSfScope("sf", optionDemo)} AND NOT EXISTS (SELECT 1 FROM users u WHERE u.sales_force_id = sf.id)
        AND ${webAdminGuard} ORDER BY sf.id LIMIT 51`)
        .bind(after, hash),
    ]);
    if (!permission!.results.length)
      return c.json(
        { error: "Access denied" },
        await denied(c.req.raw, businessDatabase(c))
      );
    const items = rows!.results.slice(0, 50) as { id: string; name: string }[];
    return c.json({
      items,
      next: rows!.results.length > 50 ? items.at(-1)!.id : null,
    });
  });

  app.get("/", async (c) => {
    const role = c.req.query("role") ?? "";
    if (role && !accountRoleSchema.safeParse(role).success)
      return c.json({ error: "Invalid request" }, 400);
    const demo = !!c.get("account").demo;
    const webAdminGuard = managementGuard(c.env, demo);
    const q = c.req.query("q") ?? "";
    if (q.length > 200) return c.json({ error: "Invalid request" }, 400);
    const after = c.req.query("after") ?? "";
    const status = c.req.query("status") ?? "";
    const telegramId = c.req.query("telegramId") ?? "";
    if (
      telegramId &&
      (demo
        ? !planningIdSchema.safeParse(telegramId).success
        : !/^[1-9][0-9]{0,19}$/.test(telegramId))
    )
      return c.json({ error: "Invalid request" }, 400);
    const limit = c.req.query("limit") ?? "50";
    if (
      after.length > 256 ||
      !["", "pending", "active", "rejected", "disabled"].includes(status) ||
      !/^\d{1,3}$/.test(limit) ||
      Number(limit) < 1 ||
      Number(limit) > 100
    )
      return c.json({ error: "Invalid request" }, 400);
    const hash = await hashToken(c.req.header("Authorization")!.slice(7));
    const [permission, rows] = await businessDatabase(c).batch([
      businessDatabase(c).prepare(`SELECT 1 WHERE ${webAdminGuard}`).bind(hash),
      businessDatabase(c)
        .prepare(`SELECT accounts.*, sf.name AS salesForceName FROM (${accountQuery}) accounts
        LEFT JOIN sales_force sf ON sf.id = accounts.salesForceId
        WHERE EXISTS(SELECT 1 FROM users scoped_user WHERE scoped_user.id=accounts.id AND ${managementUserScope("scoped_user", demo)}) AND instr(lower(coalesce(accounts.displayName,'') || ' ' || coalesce(accounts.firstName,'') || ' ' || coalesce(accounts.lastName,'') || ' ' || coalesce(accounts.username,'') || ' ' || coalesce(accounts.telegramUserId,'') || ' ' || coalesce(accounts.sandboxIdentity,'') || ' ' || accounts.id),lower(?))>0 AND accounts.id > ? AND (? = '' OR accounts.status = ?) AND (? = '' OR ${demo ? "accounts.sandboxIdentity" : "accounts.telegramUserId"} = ? OR (${demo ? 1 : 0}=1 AND accounts.id=?)) AND (?='' OR accounts.role=?) AND ${webAdminGuard}
        ORDER BY accounts.id LIMIT ?`)
        .bind(
          q.trim(),
          after,
          status,
          status,
          telegramId,
          telegramId,
          telegramId,
          role,
          role,
          hash,
          Number(limit) + 1
        ),
    ]);
    if (!permission!.results.length)
      return c.json(
        { error: "Access denied" },
        await denied(c.req.raw, businessDatabase(c))
      );
    // SAFETY: Projection is Account plus the optional business record name; D1 cannot infer SQL aliases.
    const items = rows!.results.slice(
      0,
      Number(limit)
    ) as unknown as ManagedAccount[];
    return c.json({
      items: items.map((row) => ({ ...row, realm: c.get("database").realm })),
      next: rows!.results.length > Number(limit) ? items.at(-1)!.id : null,
    });
  });

  app.post("/demo", async (c) => {
    const demo = !!c.get("account").demo;
    // A real Admin may enter Demo Mode, but cannot manufacture demo business
    // accounts in the production-critical real database.
    if (!demo)
      return c.json(
        { error: "Gunakan akun Demo Admin untuk pendaftaran sandbox." },
        403
      );
    const webAdminGuard = managementGuard(c.env, demo, true);
    if (!demoEnabled(c.env)) return c.notFound();
    let input: unknown;
    try {
      input = await c.req.json();
    } catch {
      return c.json({ error: "Invalid request" }, 400);
    }
    const parsed = demoAccountCreateSchema.safeParse(input);
    if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
    const { displayName, role, salesForceId, operationId } = parsed.data;
    if (role === "owner" && c.get("account").role !== "owner")
      return c.json({ error: "Forbidden" }, 403);
    const pending = parsed.data.pending === true;
    const hash = await hashToken(c.req.header("Authorization")!.slice(7));
    const id = crypto.randomUUID(),
      eventId = operationId + ":" + crypto.randomUUID();
    // register is the existing account-creation audit action. A serialized batch
    // makes the actor, ownership, operation deadline and audit atomic with creation.
    const [created] = await businessDatabase(c).batch([
      businessDatabase(c)
        .prepare(`INSERT INTO users (id, display_name, status, role, sales_force_id)
        SELECT ?, ?, '${pending ? "pending" : "active"}', ?, ? WHERE ${webAdminGuard} AND ${operationWriteGuard}
        AND (? IS NOT 'owner' OR EXISTS(SELECT 1 FROM web_sessions ws JOIN users a ON a.id=ws.user_id WHERE ws.token_hash=? AND a.role='owner' AND a.status='active'))
        AND (? IS NULL OR (EXISTS (SELECT 1 FROM sales_force WHERE id = ? AND ${managementSfScope("sales_force", true)})
          AND NOT EXISTS (SELECT 1 FROM users WHERE sales_force_id = ?))) RETURNING id`)
        .bind(
          id,
          displayName,
          pending ? null : role,
          pending ? null : (salesForceId ?? null),
          hash,
          ...operationWriteBindings(operationId),
          role,
          hash,
          salesForceId ?? null,
          salesForceId ?? null,
          salesForceId ?? null
        ),
      businessDatabase(c)
        .prepare(
          `INSERT INTO demo_user_ownership(user_id) SELECT id FROM users WHERE id=? ON CONFLICT(user_id) DO NOTHING`
        )
        .bind(id),
      businessDatabase(c)
        .prepare(`INSERT INTO access_audit (id, actor_user_id, target_user_id, action, before_state, after_state)
        SELECT ?, (SELECT user_id FROM web_sessions WHERE token_hash = ?), u.id, 'register', 'null',
        json_object('status', u.status, 'role', u.role, 'salesForceId', u.sales_force_id, 'displayName', u.display_name)
        FROM users u WHERE u.id = ?`)
        .bind(eventId, hash, id),
      ...(demo
        ? [
            await sandboxAudit(
              businessDatabase(c),
              hash,
              [eventId],
              c.env,
              "access_audit"
            ),
          ]
        : []),
    ]);
    if (created!.results.length) return c.json({ id }, 201);
    const permitted = await businessDatabase(c)
      .prepare(`SELECT 1 WHERE ${webAdminGuard}`)
      .bind(hash)
      .first();
    if (!permitted)
      return c.json(
        { error: "Access denied" },
        await denied(c.req.raw, businessDatabase(c))
      );
    return c.json(
      { error: "Association unavailable or operation already used/expired" },
      409
    );
  });

  // Current account state is informational, not proof of a mutation's outcome.
  app.get("/:id", async (c) => {
    const demo = !!c.get("account").demo;
    const webAdminGuard = managementGuard(c.env, demo);
    const id = c.req.param("id");
    if (!id || id.length > 256)
      return c.json({ error: "Invalid request" }, 400);
    const hash = await hashToken(c.req.header("Authorization")!.slice(7));
    const [permission, rows] = await businessDatabase(c).batch([
      businessDatabase(c).prepare(`SELECT 1 WHERE ${webAdminGuard}`).bind(hash),
      businessDatabase(c)
        .prepare(
          `${accountQuery} WHERE u.id = ? AND ${managementUserScope("u", demo)} AND ${webAdminGuard}`
        )
        .bind(id, hash),
    ]);
    if (!permission!.results.length)
      return c.json(
        { error: "Access denied" },
        await denied(c.req.raw, businessDatabase(c))
      );
    if (!rows!.results.length) return c.json({ error: "User not found" }, 404);
    return c.json(rows!.results[0]);
  });

  for (const action of [
    "approve",
    "reject",
    "role",
    "disable",
    "enable",
  ] as const) {
    app.post("/" + action, async (c) => {
      let input: unknown;
      try {
        input = await c.req.json();
      } catch {
        return c.json({ error: "Invalid request" }, 400);
      }
      const isRole = action === "approve" || action === "role";
      const parsed = (
        isRole ? webUserRoleSchema : webUserTargetSchema
      ).safeParse(input);
      if (!parsed.success) return c.json({ error: "Invalid request" }, 400);
      const data = parsed.data;
      const roleInput = isRole ? webUserRoleSchema.parse(input) : null;
      const hash = await hashToken(c.req.header("Authorization")!.slice(7));
      const result = await new IdentityOperations(
        businessDatabase(c)
      ).webMutation(
        hash,
        data.userId,
        action === "role" ? "setrole" : action,
        roleInput?.role ?? null,
        roleInput?.salesForceId ?? null,
        data.operationId,
        { env: c.env, demo: !!c.get("account").demo }
      );
      if (result.ok) return c.json(result.data);
      if (result.code === "forbidden")
        return c.json(
          { error: "Access denied" },
          await denied(c.req.raw, businessDatabase(c))
        );
      return c.json(
        { error: result.code },
        result.code === "not_found"
          ? 404
          : result.code === "invalid"
            ? 400
            : 409
      );
    });
  }
  return app;
}
