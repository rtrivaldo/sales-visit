import {
  salesForceConsoleQuerySchema,
  salesForceOutletQuerySchema,
} from "@sales-visit/contracts";
import type { Context } from "hono";

import {
  managementGuard,
  managementSfScope,
  managementUserScope,
  managementDenied,
} from "./admin-sandbox.ts";
import { businessDatabase, dedicatedDemoSql } from "./database-context.ts";
import { hashToken, type WebEnv } from "./web-auth.ts";
const validQuery = (c: Context<WebEnv>, keys: string[]) =>
  c.req.url.length <= 16384 &&
  Object.keys(c.req.query()).every(
    (k) => keys.includes(k) && (c.req.queries(k)?.length ?? 0) === 1
  );
export async function salesForceConsole(
  c: Context<WebEnv>,
  projection: string,
  references: readonly (readonly [string, string, string])[]
) {
  const p = salesForceConsoleQuerySchema.safeParse(c.req.query());
  if (
    !p.success ||
    !validQuery(c, ["view", ...Object.keys(salesForceConsoleQuerySchema.shape)])
  )
    return c.json({ error: "Invalid request" }, 400);
  const q = p.data,
    demo = !!c.get("account").demo,
    guard = managementGuard(c.env, demo),
    hash = await hashToken(c.req.header("Authorization")!.slice(7)),
    db = businessDatabase(c);
  const cte = `WITH plan_counts AS(SELECT s.sales_force_id,count(*) scheduleCount,count(DISTINCT s.outlet_id) outletCount FROM visit_schedules s JOIN outlets o ON o.id=s.outlet_id WHERE (${dedicatedDemoSql} OR (s.demo_only=0 AND o.demo_only=0)) GROUP BY s.sales_force_id),members AS(
 SELECT sf.id,sf.name,sf.created_at AS createdAt,
 (SELECT group_concat(status, ', ') FROM users u WHERE u.sales_force_id=sf.id AND ${managementUserScope("u", demo)}) accountStatus,
 a.supervisor_user_id supervisorUserId,coalesce(nullif(trim(supervisor.display_name),''),nullif(trim(coalesce(t.first_name,'')||' '||coalesce(t.last_name,'')),''),supervisor.id) supervisorName,supervisor.status supervisorStatus,supervisor.role supervisorRole,
 coalesce(p.outletCount,0) outletCount,coalesce(p.scheduleCount,0) scheduleCount
 FROM sales_force sf LEFT JOIN plan_counts p ON p.sales_force_id=sf.id LEFT JOIN sales_force_supervisors a ON a.sales_force_id=sf.id
 LEFT JOIN users supervisor ON supervisor.id=a.supervisor_user_id AND ${managementUserScope("supervisor", demo)} LEFT JOIN telegram_identities t ON t.user_id=supervisor.id
 WHERE ${managementSfScope("sf", demo)} AND ${guard})`;
  const filter = `(?='' OR id=?) AND (?='' OR id>?) AND instr(lower(name||' '||id),lower(?))>0
 AND (?='all' OR (?='unlinked' AND accountStatus IS NULL) OR instr(','||replace(coalesce(accountStatus,''),', ', ',')||',',','||?||',')>0)
 AND (?='all' OR (?='assigned' AND supervisorUserId IS NOT NULL) OR (?='unassigned' AND supervisorUserId IS NULL))
 AND (?='all' OR (?='assigned' AND outletCount>0) OR (?='unassigned' AND outletCount=0))`;
  const values = [
    q.id ?? "",
    q.id ?? "",
    q.after ?? "",
    q.after ?? "",
    q.q,
    q.account,
    q.account,
    q.account,
    q.supervisor,
    q.supervisor,
    q.supervisor,
    q.outlet,
    q.outlet,
    q.outlet,
  ];
  const [permission, rows, count, summary] = await db.batch<
    Record<string, unknown>
  >([
    db.prepare(`SELECT 1 WHERE ${guard}`).bind(hash),
    db
      .prepare(
        `${cte},filtered AS(SELECT * FROM members WHERE ${filter}) SELECT sf.*,${projection} FROM filtered sf ORDER BY sf.name COLLATE NOCASE,sf.id LIMIT 25 OFFSET min(?,(SELECT max(0,CAST((count(*)-1)/25 AS INTEGER)) FROM filtered)*25)`
      )
      .bind(hash, ...values, (q.page - 1) * 25),
    db
      .prepare(`${cte} SELECT count(*) total FROM members WHERE ${filter}`)
      .bind(hash, ...values),
    db
      .prepare(
        `${cte} SELECT count(*) total,coalesce(sum(instr(','||replace(coalesce(accountStatus,''),', ', ',')||',',',active,')>0),0) activeAccounts,coalesce(sum(supervisorUserId IS NULL),0) withoutSupervisor,coalesce(sum(outletCount=0),0) withoutOutlets FROM members`
      )
      .bind(hash),
  ]);
  if (!permission!.results.length)
    return c.json(
      { error: "Access denied" },
      await managementDenied(c.req.raw, db)
    );
  const total = Number(count!.results[0]!.total);
  return c.json({
    items: rows!.results.map((r) => ({
      id: r.id,
      name: r.name,
      createdAt: r.createdAt,
      accountStatus: r.accountStatus,
      supervisorUserId: r.supervisorUserId,
      supervisorName: r.supervisorName,
      supervisorStatus: r.supervisorStatus,
      supervisorRole: r.supervisorRole,
      outletCount: r.outletCount,
      scheduleCount: r.scheduleCount,
      references: references
        .filter(([, , key]) => r[key])
        .map(([, , key]) => key),
    })),
    total,
    page: Math.min(q.page, Math.max(1, Math.ceil(total / 25))),
    next: null,
    summary: summary!.results[0],
  });
}
export async function salesForceOutlets(c: Context<WebEnv>) {
  const p = salesForceOutletQuerySchema.safeParse(c.req.query());
  if (
    !p.success ||
    !validQuery(c, Object.keys(salesForceOutletQuerySchema.shape))
  )
    return c.json({ error: "Invalid request" }, 400);
  const q = p.data,
    demo = !!c.get("account").demo,
    guard = managementGuard(c.env, demo),
    hash = await hashToken(c.req.header("Authorization")!.slice(7)),
    db = businessDatabase(c);
  const cte = `WITH member AS(SELECT sf.id FROM sales_force sf WHERE sf.id=? AND ${managementSfScope("sf", demo)} AND ${guard}),groups AS(
 SELECT o.id,o.name,o.business_id businessId,o.no_rs noRs,json_group_array(json_object('id',s.id,'weekday',s.weekday,'updatedAt',s.updated_at)) schedules
 FROM visit_schedules s JOIN member m ON m.id=s.sales_force_id JOIN outlets o ON o.id=s.outlet_id
 WHERE (${dedicatedDemoSql} OR (s.demo_only=0 AND o.demo_only=0)) AND instr(lower(o.name||' '||coalesce(o.business_id,'')||' '||coalesce(o.no_rs,'')),lower(?))>0 GROUP BY o.id)`;
  const [permission, member, rows, count] = await db.batch<
    Record<string, unknown>
  >([
    db.prepare(`SELECT 1 WHERE ${guard}`).bind(hash),
    db
      .prepare(
        `SELECT 1 FROM sales_force sf WHERE sf.id=? AND ${managementSfScope("sf", demo)} AND ${guard}`
      )
      .bind(q.id, hash),
    db
      .prepare(
        `${cte} SELECT * FROM groups ORDER BY name COLLATE NOCASE,id LIMIT 25 OFFSET min(?,(SELECT max(0,CAST((count(*)-1)/25 AS INTEGER)) FROM groups)*25)`
      )
      .bind(q.id, hash, q.q, (q.page - 1) * 25),
    db
      .prepare(`${cte} SELECT count(*) total FROM groups`)
      .bind(q.id, hash, q.q),
  ]);
  if (!permission!.results.length) return c.json({ error: "Forbidden" }, 403);
  if (!member!.results.length)
    return c.json({ error: "Sales Force not found" }, 404);
  const total = Number(count!.results[0]!.total);
  return c.json({
    items: rows!.results.map((r) => ({
      ...r,
      schedules: (
        JSON.parse(String(r.schedules)) as {
          id: string;
          weekday: number;
          updatedAt: number;
        }[]
      ).toSorted((a, b) => a.weekday - b.weekday),
    })),
    total,
    page: Math.min(q.page, Math.max(1, Math.ceil(total / 25))),
  });
}
