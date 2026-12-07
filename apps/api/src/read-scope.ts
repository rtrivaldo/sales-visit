import {
  sql,
  type salesForce,
  type visits,
  type stockReports,
  type outlets,
} from "@sales-visit/db";

import { dedicatedDemoSql } from "./database-context.ts";

// Web outlet directory/detail authorization, not Visit-entry eligibility.
// Keep realm predicates at the caller. Only actual visits grant a Supervisor
// visibility; schedules and stock reports deliberately confer no such access.
export function outletDirectoryScope(
  userId: string,
  outlet: typeof outlets.id | ReturnType<typeof sql>
) {
  return sql`exists (select 1 from users outlet_scope_user
    where outlet_scope_user.id=${userId} and outlet_scope_user.status='active'
    and (outlet_scope_user.role in ('owner','admin','sales_force')
      or (outlet_scope_user.role='supervisor' and exists (
        select 1 from visits supervisor_outlet_visit
        where supervisor_outlet_visit.outlet_id=${outlet}
          and ${operationalScope(userId, sql`supervisor_outlet_visit.sales_force_id`)}))))`;
}

// Resolve current roles and assignments in the data query, not a session snapshot.
// The column must be the operational owner/reporter, never a caller filter.
export function operationalScope(
  userId: string,
  owner:
    | typeof salesForce.id
    | typeof visits.salesForceId
    | typeof stockReports.reporterSalesForceId
    | ReturnType<typeof sql>
) {
  return sql`exists (select 1 from users scope_user
    where scope_user.id = ${userId} and scope_user.status = 'active'
    and exists (select 1 from sales_force scope_owner where scope_owner.id=${owner}
      and (${sql.raw(dedicatedDemoSql)} OR scope_owner.demo_only = case when exists (
        select 1 from telegram_identities scope_identity where scope_identity.user_id=scope_user.id
      ) then 0 else 1 end))
    and (
      scope_user.role IN ('owner','admin')
      or (scope_user.role = 'supervisor' and exists (
        select 1 from sales_force_supervisors scope_assignment
        where scope_assignment.supervisor_user_id = scope_user.id
          and scope_assignment.sales_force_id = ${owner}))
      or (scope_user.role = 'sales_force' and scope_user.sales_force_id = ${owner}
        and (select count(*) from users claimant where claimant.sales_force_id = scope_user.sales_force_id) = 1)
    ))`;
}
