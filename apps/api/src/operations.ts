import {
  createStockReportSchema,
  createVisitSchema,
  visitReportSchema,
  reportingCalendar,
  idempotencyKeySchema,
  type StockReport,
  type SubmissionChannel,
  type Visit,
} from "@sales-visit/contracts";
import {
  type Database,
  demoWriteAudit,
  stockReportItems,
  stockReports,
  visits,
  sql,
} from "@sales-visit/db";

import { dedicatedDemoSql } from "./database-context.ts";
import { demoEligibility } from "./demo-auth.ts";
import { toStockReport, toVisit } from "./records.ts";
import { visitOutletAssignment } from "./visit-outlet-scope.ts";

// Only the private draft boundary constructs this additional atomic guard.
export type TelegramVisitGuard = {
  telegramUserId: string;
  userId: string;
  draftKey: string;
  demoSessionKey?: string;
};

// Only an authentication boundary may construct this context, never request JSON.
export type TrustedIdentity = {
  salesForceId: string;
  submissionChannel: SubmissionChannel;
  sessionHash?: string;
  demo?: {
    userId: string;
    actorId: string;
    sessionId: string;
    environment: string;
  };
};

export class OperationError extends Error {
  status: 400 | 401 | 404 | 409;

  constructor(status: 400 | 401 | 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

export async function submissionId(
  identity: TrustedIdentity,
  key: unknown,
  operation: "visit" | "stock-report"
) {
  const parsed = idempotencyKeySchema.safeParse(key);
  if (!parsed.success) throw new OperationError(400, "Invalid Idempotency-Key");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(
      JSON.stringify([
        "write-v1",
        operation,
        identity.salesForceId,
        identity.submissionChannel,
        parsed.data.toLowerCase(),
      ])
    )
  );
  return `${operation}-${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

async function validateReferences(
  db: Database,
  identity: TrustedIdentity,
  outletId: string,
  report?: { visitId?: string; items: { productId: string }[] }
) {
  const actor = await db.query.salesForce.findFirst({
    where: (table, { eq }) => eq(table.id, identity.salesForceId),
  });
  if (!actor) throw new OperationError(401, "Unauthorized");
  const outlet = await db.query.outlets.findFirst({
    where: (table, { eq }) => eq(table.id, outletId),
  });
  if (!outlet) throw new OperationError(404, "Outlet not found");
  const mode = identity.demo ? 1 : 0;
  if (identity.demo) {
    if (
      !(await db.get(
        sql`SELECT 1 AS allowed WHERE ${sql.raw(dedicatedDemoSql)}`
      ))
    )
      throw new OperationError(401, "Unauthorized");
  } else if (actor.demoOnly !== mode || outlet.demoOnly !== mode)
    throw new OperationError(404, "Outlet not found");
  const visitId = report?.visitId;
  if (visitId) {
    const visit = await db.query.visits.findFirst({
      where: (table, { eq }) => eq(table.id, visitId),
    });
    if (!visit) throw new OperationError(404, "Visit not found");
    if (
      (identity.sessionHash || identity.demo) &&
      visit.salesForceId !== identity.salesForceId
    )
      throw new OperationError(404, "Visit not found");
    if (visit.outletId !== outletId)
      throw new OperationError(400, "Visit belongs to another Outlet");
  }
  if (report) {
    const ids = report.items.map((item) => item.productId);
    const products = await db.query.products.findMany({
      where: (table, { inArray }) => inArray(table.id, ids),
    });
    if (products.length !== ids.length)
      throw new OperationError(404, "Product not found");
    if (products.some((product) => !product.active))
      throw new OperationError(
        400,
        "Produk telah dinonaktifkan. Pilih produk aktif tanpa menghapus data laporan lainnya."
      );
  }
}

function eligibleProducts(items?: { productId: string }[]) {
  return items
    ? sql`NOT EXISTS(SELECT 1 FROM json_each(${JSON.stringify(items.map((i) => i.productId))}) wanted LEFT JOIN products p ON p.id=wanted.value WHERE p.id IS NULL OR p.active<>1)`
    : sql`1=1`;
}

function reportStatements(
  db: Database,
  report: StockReport,
  guard?: ReturnType<typeof sql>
) {
  return [
    guard
      ? db
          .insert(stockReports)
          .select(
            sql`SELECT ${report.id},${report.outletId},${report.reporterSalesForceId},${report.visitId ?? null},${Date.parse(report.reportedAt)},${report.submissionChannel},${Date.now()} WHERE ${guard}`
          )
      : db
          .insert(stockReports)
          .values({ ...report, reportedAt: new Date(report.reportedAt) }),
    ...report.items.map((item) =>
      guard
        ? db
            .insert(stockReportItems)
            .select(
              sql`SELECT ${report.id},${item.productId},${item.quantity} WHERE ${guard}`
            )
        : db
            .insert(stockReportItems)
            .values({ ...item, stockReportId: report.id })
    ),
  ] as const;
}
function webWriteGuard(identity: TrustedIdentity) {
  if (identity.sessionHash && identity.demo)
    return sql`EXISTS (
      SELECT 1 FROM web_sessions ws JOIN users u ON u.id=ws.user_id
      JOIN sales_force sf ON sf.id=u.sales_force_id
      WHERE ws.token_hash=${identity.sessionHash} AND ws.demo_mode=1 AND ws.revoked_at IS NULL
        AND ws.expires_at>unixepoch('subsec')*1000
        AND u.id=${identity.demo.userId} AND u.role='sales_force'
        AND sf.id=${identity.salesForceId} AND ${sql.raw(dedicatedDemoSql)}
        AND ${sql.raw(demoEligibility)})`;
  return identity.sessionHash
    ? sql`EXISTS (
    SELECT 1 FROM web_sessions ws JOIN users u ON u.id=ws.user_id JOIN telegram_identities t ON t.user_id=u.id
    WHERE ws.token_hash=${identity.sessionHash} AND ws.demo_mode=0 AND ws.revoked_at IS NULL AND ws.expires_at>unixepoch('subsec')*1000
    AND u.status='active' AND u.role='sales_force' AND u.sales_force_id=${identity.salesForceId}
    AND (SELECT count(*) FROM users WHERE sales_force_id=u.sales_force_id)=1)`
    : undefined;
}

function boundaryGuard(
  identity: TrustedIdentity,
  outletId: string,
  assigned = false
) {
  const mode = identity.demo ? 1 : 0;
  return sql`EXISTS(SELECT 1 FROM sales_force sf JOIN outlets o ON o.id=${outletId}
    WHERE sf.id=${identity.salesForceId} AND (${identity.demo ? sql.raw(dedicatedDemoSql) : sql`sf.demo_only=${mode} AND o.demo_only=${mode}`})
    AND ${assigned ? sql.raw(visitOutletAssignment("sf.id", "o.id", !!identity.demo)) : sql`1=1`})`;
}

function demoAudit(
  db: Database,
  identity: TrustedIdentity,
  operation: string,
  targetId: string,
  guard: ReturnType<typeof sql>
) {
  if (!identity.demo) return [];
  const demo = identity.demo;
  return [
    db
      .insert(demoWriteAudit)
      .select(sql`SELECT
      ${`${operation}:${targetId}`},${demo.actorId},${demo.userId},'sales_force',
      ${operation},${targetId},${demo.sessionId},${demo.environment},${Date.now()}
    WHERE ${guard}`)
      .onConflictDoNothing(),
  ];
}

async function readReport(db: Database, id: string) {
  const row = await db.query.stockReports.findFirst({
    where: (table, { eq }) => eq(table.id, id),
    with: { items: { orderBy: (table, { asc }) => [asc(table.productId)] } },
  });
  if (!row) return undefined;
  const report = toStockReport(row);
  return { ...report, items: sortedItems(report.items) };
}

// Compare normalized public fields, not createdAt or JSON property order.
function equal(actual: unknown, expected: unknown): boolean {
  const canonical = (value: unknown): string => {
    if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
    if (value && typeof value === "object")
      return canonical(
        Object.entries(value)
          .filter(([, entry]) => entry !== undefined)
          .toSorted(([a], [b]) => a.localeCompare(b))
      );
    return JSON.stringify(value);
  };
  return canonical(actual) === canonical(expected);
}

function assertRetry(actual: unknown, expected: unknown) {
  if (!equal(actual, expected))
    throw new OperationError(409, "Conflicting submission");
}

function sortedItems(items: StockReport["items"]) {
  // Match SQLite BINARY collation, not JavaScript's UTF-16 string order.
  const encoder = new TextEncoder();
  return items.toSorted((a, b) => {
    const left = encoder.encode(a.productId);
    const right = encoder.encode(b.productId);
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
      // Both indexes are in bounds by the minimum-length loop condition.
      if (left[i] !== right[i]) return left[i]! - right[i]!;
    }
    return left.length - right.length;
  });
}

export async function createVisit(
  db: Database,
  identity: TrustedIdentity,
  key: unknown,
  input: unknown,
  telegram?: TelegramVisitGuard
) {
  const parsed = createVisitSchema.safeParse(input);
  if (!parsed.success) throw new OperationError(400, "Invalid request");
  const data = parsed.data;
  // Never let an RPC caller supply attribution. Authorization is checked before
  // replay AND inside the INSERT's D1 batch, serializing against account changes.
  const sessionGuard =
    telegram?.demoSessionKey && identity.demo
      ? sql`EXISTS (
      SELECT 1 FROM telegram_demo_sessions ds JOIN users u ON u.id=ds.user_id
      JOIN sales_force sf ON sf.id=u.sales_force_id
      JOIN telegram_demo_visit_drafts d ON d.user_id=ds.telegram_user_id AND d.session_key=ds.session_key
      WHERE ds.telegram_user_id=${telegram.telegramUserId} AND ds.session_key=${telegram.demoSessionKey}
        AND ds.expires_at>unixepoch('subsec')*1000 AND u.id=${identity.demo.userId}
        AND u.role='sales_force' AND sf.id=${identity.salesForceId} AND ${sql.raw(dedicatedDemoSql)}
        AND d.sales_force_id=sf.id AND d.submission_key=${telegram.draftKey} AND d.submission_key=${key}
        AND d.step IN ('submitting','submitted') AND ${sql.raw(demoEligibility)})`
      : telegram
        ? sql`EXISTS (
    SELECT 1 FROM users u
    JOIN telegram_identities t ON t.user_id = u.id
    JOIN sales_force sf ON sf.id = u.sales_force_id
    JOIN telegram_visit_drafts d ON d.user_id = u.id
    WHERE u.id = ${telegram.userId} AND t.telegram_user_id = ${telegram.telegramUserId}
      AND u.status = 'active' AND u.role = 'sales_force'
      AND sf.id = ${identity.salesForceId} AND d.sales_force_id = sf.id
      AND d.submission_key = ${telegram.draftKey} AND d.submission_key = ${key}
      AND d.step IN ('submitting', 'submitted')
      AND NOT EXISTS(SELECT 1 FROM telegram_realm_routes route WHERE route.telegram_user_id = ${telegram.telegramUserId})
      AND NOT EXISTS(SELECT 1 FROM telegram_demo_sessions ds WHERE ds.telegram_user_id = ${telegram.telegramUserId})
  )`
        : webWriteGuard(identity);
  if (identity.demo && !sessionGuard)
    throw new OperationError(401, "Unauthorized");
  const outletGuard = boundaryGuard(identity, data.outletId, true);
  const guard = sql`${sessionGuard ?? sql`1=1`} AND ${outletGuard} AND ${eligibleProducts(data.stockReport?.items)}`;
  const checkOutlet = async () => {
    if (!(await db.get(sql`SELECT 1 WHERE ${outletGuard}`)))
      throw new OperationError(404, "Outlet not found or not assigned");
  };
  if (guard) {
    if (telegram && identity.submissionChannel !== "telegram")
      throw new OperationError(400, "Invalid Telegram submission");
    if (sessionGuard && !(await db.get(sql`SELECT 1 WHERE ${sessionGuard}`)))
      throw new OperationError(401, "Unauthorized");
  }
  const id = await submissionId(identity, key, "visit");
  const visit: Visit = {
    id,
    ...visitReportSchema.parse(data),
    ...reportingCalendar(data.visitedAt),
    outletId: data.outletId,
    salesForceId: identity.salesForceId,
    submissionChannel: identity.submissionChannel,
    visitedAt: data.visitedAt,
    notes: data.notes,
    followUp: data.followUp,
  };
  const report: StockReport | undefined = data.stockReport
    ? {
        id: `${id}-stock`,
        outletId: data.outletId,
        reporterSalesForceId: identity.salesForceId,
        submissionChannel: identity.submissionChannel,
        visitId: id,
        reportedAt: data.stockReport.reportedAt,
        items: sortedItems(data.stockReport.items),
      }
    : undefined;
  const result = { ...visit, stockReports: report ? [report] : [] };
  const retry = async () => {
    const row = await db.query.visits.findFirst({
      where: (table, { eq }) => eq(table.id, id),
    });
    if (!row) return false;
    assertRetry(toVisit(row), visit);
    assertRetry(await readReport(db, `${id}-stock`), report);
    await checkOutlet();
    return true;
  };
  // Check retries before references: changed payloads must still be conflicts.
  if (await retry()) return { data: result, replayed: true };
  await validateReferences(db, identity, data.outletId, data.stockReport);
  await checkOutlet();
  try {
    // D1 batch is atomic; do not use unsupported interactive transactions.
    await db.batch([
      guard
        ? db.insert(visits).select(sql`SELECT ${id},
            ${visit.reportingWeek}, ${visit.reportingMonth}, ${visit.reportingYear},
            ${visit.digiposBalance}, ${visit.perdanaSaStock}, ${visit.perdanaSaSelling}, ${visit.perdanaSaSellout},
            ${visit.vfDataStock}, ${visit.vfDataSelling}, ${visit.vfDataSellout},
            ${visit.vfVoiceStock}, ${visit.vfVoiceSelling}, ${visit.vfVoiceSellout},
            ${visit.isCvmActive ? 1 : 0}, ${visit.isVoiceActive ? 1 : 0}, ${visit.isDigitalActive ? 1 : 0}, ${visit.totalPurchase}, ${visit.outletId},
            ${visit.salesForceId}, ${Date.parse(visit.visitedAt)}, ${visit.submissionChannel},
            ${visit.notes ?? null}, ${visit.followUp ?? null}, ${Date.now()}
            WHERE ${guard}`)
        : db
            .insert(visits)
            .values({ ...visit, visitedAt: new Date(visit.visitedAt) }),
      ...(report ? reportStatements(db, report, guard) : []),
      ...demoAudit(db, identity, "visit.create", id, guard),
      ...(report
        ? demoAudit(db, identity, "stock-report.create", report.id, guard)
        : []),
    ]);
  } catch (error) {
    // A concurrent identical request may have won the primary-key race.
    if (await retry()) return { data: result, replayed: true };
    throw error;
  }
  if (!(await retry())) {
    // Distinguish a revoked assignment from an expired/revoked credential. The
    // INSERT and all attached Stock Report/audit writes use the same SQL guard.
    await checkOutlet();
    await validateReferences(db, identity, data.outletId, data.stockReport);
    throw new OperationError(401, "Unauthorized");
  }
  return { data: result, replayed: false };
}

export async function createStockReport(
  db: Database,
  identity: TrustedIdentity,
  key: unknown,
  input: unknown
) {
  const parsed = createStockReportSchema.safeParse(input);
  if (!parsed.success) throw new OperationError(400, "Invalid request");
  const data = parsed.data;
  const sessionGuard = webWriteGuard(identity);
  if (identity.demo && !sessionGuard)
    throw new OperationError(401, "Unauthorized");
  const guard = sql`${sessionGuard ?? sql`1=1`} AND ${boundaryGuard(identity, data.outletId)} AND ${eligibleProducts(data.items)}
    AND (${data.visitId ?? null} IS NULL OR EXISTS(SELECT 1 FROM visits
      WHERE id=${data.visitId ?? null} AND sales_force_id=${identity.salesForceId} AND outlet_id=${data.outletId}))`;
  if (sessionGuard && !(await db.get(sql`SELECT 1 WHERE ${sessionGuard}`)))
    throw new OperationError(401, "Unauthorized");
  const id = await submissionId(identity, key, "stock-report");
  const report: StockReport = {
    ...data,
    id,
    reporterSalesForceId: identity.salesForceId,
    submissionChannel: identity.submissionChannel,
    items: sortedItems(data.items),
  };
  const retry = async () => {
    const existing = await readReport(db, id);
    if (!existing) return false;
    assertRetry(existing, report);
    return true;
  };
  if (await retry()) return { data: report, replayed: true };
  await validateReferences(db, identity, data.outletId, data);
  try {
    await db.batch([
      ...reportStatements(db, report, guard),
      ...demoAudit(db, identity, "stock-report.create", id, guard),
    ]);
  } catch (error) {
    if (await retry()) return { data: report, replayed: true };
    throw error;
  }
  if (guard && !(await retry())) {
    await validateReferences(db, identity, data.outletId, data);
    throw new OperationError(401, "Unauthorized");
  }
  return { data: report, replayed: false };
}
