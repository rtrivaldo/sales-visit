import {
  botActorSchema,
  type Account,
  type BotActor,
  type BotIdentityService,
  type IdentityResult,
  type ManagedAccount,
} from "@sales-visit/contracts";

import { botBusiness } from "./bot-business.ts";
import type { RealmEnvironment } from "./database-context.ts";
import { demoWriteEnabled } from "./demo-auth.ts";
import { IdentityOperations, type BootstrapEnvironment } from "./identity.ts";
import { OutletOperations } from "./outlets.ts";
import { ScheduleOperations } from "./schedules.ts";
import { TelegramDemo, type TelegramDemoContext } from "./telegram-demo.ts";
import { DemoVisitStore } from "./visits/demo-store.ts";
import { VisitWizard } from "./visits/wizard.ts";

type Env = ApiBindings & BootstrapEnvironment & RealmEnvironment;
const sandboxAccount = (row: ManagedAccount): Account => ({
  realm: "demo",
  id: row.id,
  telegramUserId: row.sandboxIdentity ?? row.id,
  status: row.status,
  role: row.role,
  salesForceId: row.salesForceId,
  username: null,
  firstName: row.displayName ?? null,
  lastName: null,
  createdAt: row.createdAt,
});
// One trusted RPC routing boundary. The sender is always the actor; the selected
// persona is an effective account, never a synthetic Telegram identity.
export function botService(env: Env): BotIdentityService {
  const demo = new TelegramDemo(env);
  const identity = new IdentityOperations(env.DB, env);
  async function dispatch<T>(
    actor: BotActor,
    write: boolean,
    real: () => Promise<T>,
    selected: (context: TelegramDemoContext) => Promise<T>,
    expired?: () => Promise<T>
  ) {
    if (!botActorSchema.safeParse(actor).success)
      return { ok: false, code: "invalid" } as const;
    const context = await demo.resolve(actor);
    if (context === "expired")
      return expired ? expired() : ({ ok: false, code: "forbidden" } as const);
    if (context !== "real" && write && !demoWriteEnabled(env))
      return { ok: false, code: "forbidden" } as const;
    return context === "real" ? real() : selected(context);
  }
  const identityFailure = (actor: BotActor) => async () => ({
    ok: false as const,
    code: await demo.failure(actor),
  });
  async function demoUsers(
    actor: BotActor,
    after = "",
    pending = false
  ): Promise<IdentityResult<{ accounts: Account[]; next: string | null }>> {
    const result = await botBusiness(env, actor, {
      path: `/admin/users?after=${encodeURIComponent(after)}${pending ? "&status=pending" : ""}`,
    });
    if (!result.ok) return { ok: false, code: "forbidden" };
    const page = result.data as {
      items: ManagedAccount[];
      next: string | null;
    };
    return {
      ok: true,
      data: { accounts: page.items.map(sandboxAccount), next: page.next },
    };
  }
  async function demoMutation(
    actor: BotActor,
    context: TelegramDemoContext,
    action: string,
    input: unknown
  ): Promise<IdentityResult<Account>> {
    if (
      !botActorSchema.safeParse(actor).success ||
      !input ||
      typeof input !== "object" ||
      Array.isArray(input)
    )
      return { ok: false, code: "invalid" };
    const roleMutation = ["approve", "role"].includes(action);
    const allowed = [
      "telegramUserId",
      "userId",
      ...(roleMutation ? ["role", "salesForceId"] : []),
    ];
    if (
      Object.keys(input).some((key) => !allowed.includes(key)) ||
      "telegramUserId" in input === "userId" in input
    )
      return { ok: false, code: "invalid" };
    const data = input as {
      telegramUserId?: unknown;
      userId?: unknown;
      role?: unknown;
      salesForceId?: unknown;
    };
    const target = data.userId ?? data.telegramUserId;
    if (typeof target !== "string" || !target || target.length > 256)
      return { ok: false, code: "invalid" };
    // Sandbox IDs may be internal IDs or explicitly imported sandbox identities.
    // This lookup never touches real Telegram identity records.
    const rows = await context.database
      .prepare(
        `SELECT u.id FROM users u LEFT JOIN demo_user_ownership d ON d.user_id=u.id WHERE u.id=? OR d.sandbox_identity=? LIMIT 2`
      )
      .bind(target, target)
      .all<{ id: string }>();
    if (rows.results.length !== 1) return { ok: false, code: "not_found" };
    const ticket = await botBusiness(
      env,
      actor,
      { path: "/admin/users/operations/new" },
      context
    );
    if (!ticket.ok) return { ok: false, code: "forbidden" };
    const result = await botBusiness(
      env,
      actor,
      {
        path: `/admin/users/${action}`,
        method: "POST",
        body: {
          userId: rows.results[0]!.id,
          operationId: (ticket.data as { operationId: string }).operationId,
          ...(["approve", "role"].includes(action)
            ? {
                role: data.role === "sales" ? "sales_force" : data.role,
                ...(data.salesForceId !== undefined
                  ? { salesForceId: data.salesForceId }
                  : {}),
              }
            : {}),
        },
      },
      context
    );
    if (result.ok)
      return { ok: true, data: sandboxAccount(result.data as ManagedAccount) };
    const known = [
      "invalid",
      "not_found",
      "not_pending",
      "sales_force_unavailable",
      "invalid_transition",
      "protected_admin",
      "last_admin",
      "last_owner",
      "association_locked",
    ];
    return {
      ok: false,
      code: known.includes(result.code ?? "")
        ? (result.code as Exclude<
            IdentityResult<Account>,
            { ok: true }
          >["code"])
        : "forbidden",
    };
  }
  return {
    business: (actor, input) => botBusiness(env, actor, input),
    demoAccounts: (actor) => demo.accounts(actor),
    demoLogin: (actor, id) => demo.login(actor, id),
    demoStatus: (actor) => demo.status(actor),
    demoLogout: (actor) => demo.logout(actor),
    me: async (actor) =>
      (await demo.active(actor)) ? demo.me(actor) : identity.me(actor),
    register: async (actor) => {
      if (!botActorSchema.safeParse(actor).success)
        return { ok: false, code: "invalid" };
      const selected = await demo.resolve(actor);
      if (selected === "expired")
        return { ok: false, code: await demo.failure(actor) };
      if (selected !== "real") return { ok: false, code: "demo_active" };
      return identity.register(actor);
    },
    users: (actor, after) =>
      dispatch(
        actor,
        false,
        () => identity.users(actor, after),
        () => demoUsers(actor, after),
        identityFailure(actor)
      ),
    pending: (actor, after) =>
      dispatch(
        actor,
        false,
        () => identity.pending(actor, after),
        () => demoUsers(actor, after, true),
        identityFailure(actor)
      ),
    approve: (actor, input) =>
      dispatch(
        actor,
        true,
        () => identity.approve(actor, input),
        (c) => demoMutation(actor, c, "approve", input),
        identityFailure(actor)
      ),
    reject: (actor, input) =>
      dispatch(
        actor,
        true,
        () => identity.reject(actor, input),
        (c) => demoMutation(actor, c, "reject", input),
        identityFailure(actor)
      ),
    setRole: (actor, input) =>
      dispatch(
        actor,
        true,
        () => identity.setRole(actor, input),
        (c) => demoMutation(actor, c, "role", input),
        identityFailure(actor)
      ),
    disable: (actor, input) =>
      dispatch(
        actor,
        true,
        () => identity.disable(actor, input),
        (c) => demoMutation(actor, c, "disable", input),
        identityFailure(actor)
      ),
    enable: (actor, input) =>
      dispatch(
        actor,
        true,
        () => identity.enable(actor, input),
        (c) => demoMutation(actor, c, "enable", input),
        identityFailure(actor)
      ),
    listOutlets: (actor, input) =>
      dispatch(
        actor,
        false,
        () => new OutletOperations(env.DB).list(actor, input),
        (c) => new OutletOperations(c.database, true).list(actor, input)
      ),
    getOutlet: (actor, input) =>
      dispatch(
        actor,
        false,
        () => new OutletOperations(env.DB).get(actor, input),
        (c) => new OutletOperations(c.database, true).get(actor, input)
      ),
    createOutlet: (actor, input) =>
      dispatch(
        actor,
        true,
        () => new OutletOperations(env.DB).create(actor, input),
        (c) => new OutletOperations(c.database, true).create(actor, input)
      ),
    updateOutlet: (actor, input) =>
      dispatch(
        actor,
        true,
        () => new OutletOperations(env.DB).update(actor, input),
        (c) => new OutletOperations(c.database, true).update(actor, input)
      ),
    deleteOutlet: (actor, input) =>
      dispatch(
        actor,
        true,
        () => new OutletOperations(env.DB).delete(actor, input),
        (c) => new OutletOperations(c.database, true).delete(actor, input)
      ),
    ownSchedule: (actor, input) =>
      dispatch(
        actor,
        false,
        () => new ScheduleOperations(env.DB).own(actor, input),
        (c) => new ScheduleOperations(c.database, true).own(actor, input)
      ),
    listSchedules: (actor, input) =>
      dispatch(
        actor,
        false,
        () => new ScheduleOperations(env.DB).list(actor, input),
        (c) => new ScheduleOperations(c.database, true).list(actor, input)
      ),
    createSchedule: (actor, input) =>
      dispatch(
        actor,
        true,
        () => new ScheduleOperations(env.DB).create(actor, input),
        (c) => new ScheduleOperations(c.database, true).create(actor, input)
      ),
    visitWizard: async (actor, input) => {
      try {
        const selected = await demo.resolve(actor);
        if (selected === "expired") return { ok: false, code: "demo_expired" };
        if (selected === "real") {
          if (
            typeof input === "object" &&
            input &&
            "demo" in input &&
            input.demo === true
          )
            return { ok: false, code: "demo_expired" };
          return new VisitWizard(env.DB).handle(actor, input);
        }
        if (
          selected.account.role !== "sales_force" ||
          !selected.account.salesForceId
        )
          return { ok: false, code: "forbidden" };
        return new VisitWizard(
          selected.database,
          new DemoVisitStore(
            selected.database,
            {
              key: selected.generation,
              userId: selected.account.id,
              salesForceId: selected.account.salesForceId,
              expiresAt: selected.expiresAt,
            },
            { writable: demoWriteEnabled(env), environment: env.APP_ENV! }
          )
        ).handle(actor, input);
      } catch {
        return { ok: false, code: "unavailable" };
      }
    },
  };
}
