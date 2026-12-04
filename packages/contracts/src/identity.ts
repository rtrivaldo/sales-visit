import { z } from "zod";

import type { BotPlanningService } from "./planning.ts";
import type { BotVisitService } from "./visit-wizard.ts";

export const accountRoles = [
  "owner",
  "admin",
  "supervisor",
  "sales_force",
] as const;
export type AccountRole = (typeof accountRoles)[number];
export const accountRoleSchema = z.enum(accountRoles);
export const administrativeRoles = ["owner", "admin"] as const;
export function isAdministrator(
  role: string | null | undefined
): role is "owner" | "admin" {
  return role === "owner" || role === "admin";
}
export function canAssignRole(actor: AccountRole, target: AccountRole) {
  return isAdministrator(actor) && (target !== "owner" || actor === "owner");
}
export function assignableRoles(actor: AccountRole | undefined) {
  return actor ? accountRoles.filter((role) => canAssignRole(actor, role)) : [];
}
export function canManageAccount(
  actor: AccountRole,
  target: AccountRole | null,
  reducing = false
) {
  return (
    isAdministrator(actor) &&
    (actor === "owner" ||
      (target !== "owner" && !(target === "admin" && reducing)))
  );
}
export const telegramIdSchema = z.string().regex(/^[1-9][0-9]*$/);
export const botActorSchema = z
  .object({
    telegramUserId: telegramIdSchema,
    username: z.string().max(128).nullable().optional(),
    firstName: z.string().max(256).nullable().optional(),
    lastName: z.string().max(256).nullable().optional(),
  })
  .strict();
export type BotActor = z.infer<typeof botActorSchema>;
export interface Account {
  // Server-attested result metadata. Never accepted as actor authorization.
  realm?: "real" | "demo";
  id: string;
  telegramUserId: string;
  status: "pending" | "active" | "rejected" | "disabled";
  role: AccountRole | null;
  salesForceId: string | null;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  createdAt: number;
}
export type IdentityResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      code:
        | "invalid"
        | "forbidden"
        | "not_found"
        | "not_pending"
        | "sales_force_unavailable"
        | "invalid_transition"
        | "demo_active"
        | "demo_expired"
        | "demo_unavailable"
        | "last_owner"
        | "protected_admin"
        | "last_admin"
        | "association_locked";
    };
export interface DemoAccount {
  id: string;
  name: string;
  role: AccountRole;
  salesForceId: string | null;
}
export type BotDemoResult =
  | { ok: false; code: "disabled" | "invalid" | "expired" | "unavailable" }
  | {
      ok: true;
      data: {
        account: DemoAccount;
        expiresAt: number;
        writable?: boolean;
      } | null;
    };
export interface BotIdentityService
  extends BotPlanningService, BotVisitService {
  business(
    actor: BotActor,
    input: unknown
  ): Promise<{ ok: true; data: unknown } | { ok: false; error: string }>;
  demoAccounts(
    actor: BotActor
  ): Promise<{ ok: false } | { ok: true; items: DemoAccount[] }>;
  // accountId is an internal eligible demo User ID, NOT an opaque picker token.
  // The verified actor is always the owner of the resulting Telegram session.
  demoLogin(actor: BotActor, accountId: unknown): Promise<BotDemoResult>;
  demoStatus(actor: BotActor): Promise<BotDemoResult>;
  demoLogout(actor: BotActor): Promise<BotDemoResult>;
  register(actor: BotActor): Promise<IdentityResult<Account>>;
  me(actor: BotActor): Promise<IdentityResult<Account | null>>;
  pending(
    actor: BotActor,
    after?: string
  ): Promise<IdentityResult<{ accounts: Account[]; next: string | null }>>;
  users(
    actor: BotActor,
    after?: string
  ): Promise<IdentityResult<{ accounts: Account[]; next: string | null }>>;
  setRole(actor: BotActor, input: unknown): Promise<IdentityResult<Account>>;
  disable(actor: BotActor, input: unknown): Promise<IdentityResult<Account>>;
  enable(actor: BotActor, input: unknown): Promise<IdentityResult<Account>>;
  approve(actor: BotActor, input: unknown): Promise<IdentityResult<Account>>;
  reject(actor: BotActor, input: unknown): Promise<IdentityResult<Account>>;
}
export const approvalSchema = z
  .object({
    telegramUserId: telegramIdSchema,
    role: z
      .enum(["owner", "admin", "supervisor", "sales", "sales_force"])
      .transform((role) =>
        role === "sales" ? ("sales_force" as const) : role
      ),
    salesForceId: z.string().trim().min(1).max(256).optional(),
  })
  .strict()
  .refine((input) =>
    input.role === "sales_force"
      ? !!input.salesForceId
      : input.salesForceId === undefined
  );
// Same explicit association rule as approval, including the legacy sales alias.
export const roleChangeSchema = approvalSchema;
// Deadlines travel in the identifier: lookup and mutation cannot disagree about
// the cutoff. The server issues these from its database clock, not browser time.
export const webOperationIdSchema = z
  .string()
  .regex(
    /^web:[0-9]{13}:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(?![\s\S])/
  );
export const webOperationDeadline = (operationId: string) =>
  Number(operationId.split(":")[1]);
export type WebOperationOutcome = {
  status: "pending" | "committed" | "not_committed";
};

// Web targets stored User IDs, never Telegram identity or a supplied actor.
export const webUserTargetSchema = z
  .object({
    userId: z.string().min(1).max(256),
    operationId: webOperationIdSchema,
  })
  .strict();
export const webUserRoleSchema = webUserTargetSchema
  .extend({
    role: accountRoleSchema,
    salesForceId: z.string().min(1).max(256).optional(),
  })
  .refine((input) =>
    input.role === "sales_force"
      ? !!input.salesForceId
      : input.salesForceId === undefined
  );
export interface WebUserAccount extends Omit<Account, "telegramUserId"> {
  telegramUserId: string | null;
  displayName: string | null;
}
export interface ManagedAccount extends WebUserAccount {
  sandboxIdentity?: string | null;
  salesForceName: string | null;
}
export const demoAccountCreateSchema = z
  .object({
    displayName: z
      .string()
      .trim()
      .min(1)
      .max(256)
      .refine(
        (value) =>
          ![...value].some(
            (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127
          )
      ),
    role: accountRoleSchema,
    salesForceId: z.string().min(1).max(256).optional(),
    operationId: webOperationIdSchema,
    pending: z.boolean().optional(),
  })
  .strict()
  .refine((input) =>
    input.pending
      ? input.salesForceId === undefined
      : input.role === "sales_force"
        ? !!input.salesForceId
        : input.salesForceId === undefined
  );
export interface UserPage {
  items: ManagedAccount[];
  next: string | null;
}

export const rejectionSchema = z
  .object({ telegramUserId: telegramIdSchema })
  .strict();
