import { dedicatedDemoSql, webCredential } from "./database-context.ts";
import {
  demoEnabled,
  demoWriteEnabled,
  demoEligibility,
  type DemoEnvironment,
} from "./demo-auth.ts";
import { hashToken } from "./web-auth.ts";

// Trusted identifiers only. Non-flattenable views combine explicit ownership,
// exact baseline evidence and relationship boundaries within D1 expression depth.
export const managementUserScope = (u: string, demo: boolean) =>
  `(${dedicatedDemoSql} OR EXISTS(SELECT 1 FROM management_user_scope scope WHERE scope.user_id=${u}.id AND scope.demo_mode=${demo ? 1 : 0}))`;
export const managementSfScope = (sf: string, demo: boolean) =>
  `(${dedicatedDemoSql} OR EXISTS(SELECT 1 FROM management_sales_force_scope scope WHERE scope.sales_force_id=${sf}.id AND scope.demo_mode=${demo ? 1 : 0}))`;
export function managementGuard(
  env: DemoEnvironment,
  demo: boolean,
  write = false
) {
  return `EXISTS(SELECT 1 FROM web_sessions session JOIN users a ON a.id=session.user_id
 WHERE session.token_hash=? AND session.revoked_at IS NULL AND session.expires_at>unixepoch('subsec')*1000
 AND a.status='active' AND a.role IN ('owner','admin') AND session.demo_mode=${demo ? 1 : 0}
 AND ${demo ? `${(write ? demoWriteEnabled(env) : demoEnabled(env)) ? 1 : 0}=1 AND ${dedicatedDemoSql} AND ${demoEligibility.replaceAll("u.", "a.")} AND ${managementUserScope("a", true)}` : "EXISTS(SELECT 1 FROM telegram_identities real_actor WHERE real_actor.user_id=a.id)"})`;
}
// Classification only, never authorization: distinguish an active credential
// denied a capability from an expired/disabled one without reading target data.
export async function managementDenied(request: Request, db: D1Database) {
  const bearer = webCredential(request);
  if (!bearer) return 401 as const;
  const active = await db
    .prepare(`SELECT 1 FROM web_sessions s JOIN users u ON u.id=s.user_id
 WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND u.status='active'`)
    .bind(await hashToken(bearer.token), Date.now())
    .first();
  return active ? (403 as const) : (401 as const);
}
// Inaccessible receipts must never become false proofs of non-commit after a
// persona/realm switch. The atomic audit context records the credential realm.
export const managementOutcome = (
  table: "access_audit" | "sales_force_master_audit",
  demo: boolean
) => `CASE
 WHEN EXISTS (SELECT 1 FROM ${table} operation_audit WHERE id > ? AND id < ?) THEN
 CASE WHEN EXISTS (SELECT 1 FROM ${table} operation_audit WHERE id > ? AND id < ? AND
 (actor_user_id IS NOT (SELECT user_id FROM web_sessions WHERE token_hash=?) OR
 EXISTS(SELECT 1 FROM demo_write_audit context WHERE context.id=operation_audit.id||':demo') <> ${demo ? 1 : 0}))
 THEN 'forbidden' ELSE 'committed' END
 WHEN unixepoch('subsec') * 1000 >= ? THEN 'not_committed' ELSE 'pending' END`;

export async function sandboxAudit(
  db: D1Database,
  hash: string,
  eventIds: string[],
  env: DemoEnvironment,
  table: "access_audit" | "sales_force_master_audit"
) {
  const sessionId = await hashToken(`demo-audit:${hash}`);
  const target = table === "access_audit" ? "target_user_id" : "sales_force_id";
  return db
    .prepare(`INSERT INTO demo_write_audit(id,actor_id,effective_user_id,effective_role,operation,target_id,session_id,environment,created_at)
 SELECT id||':demo',coalesce((SELECT 'telegram:'||telegram_actor_id FROM web_sessions WHERE token_hash=?),?),actor_user_id,${table === "access_audit" ? "CASE WHEN actor_user_id=target_user_id THEN json_extract(before_state,'$.role') ELSE (SELECT role FROM users WHERE id=actor_user_id) END" : "(SELECT role FROM users WHERE id=actor_user_id)"},action,${target},?,?,unixepoch()*1000 FROM ${table}
 WHERE id IN (SELECT value FROM json_each(?)) AND actor_user_id=(SELECT user_id FROM web_sessions WHERE token_hash=?)
 ON CONFLICT(id) DO NOTHING`)
    .bind(
      hash,
      `browser:${sessionId}`,
      sessionId,
      env.APP_ENV!,
      JSON.stringify(eventIds),
      hash
    );
}
