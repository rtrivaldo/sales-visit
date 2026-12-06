import type { Context } from "hono";

import { businessDatabase } from "./database-context.ts";
import { ScheduleOperations } from "./schedules.ts";
import { businessClock } from "./summary.ts";
import type { WebEnv } from "./web-auth.ts";
import { webScheduleTable } from "./web-schedule-table.ts";

// Additive read-only endpoint. Existing Web routes and response shapes remain
// intact. GET /schedules equals /jadwal semua for SF, /jadwalsales for monitors;
// weekday=1..7 corresponds to a Bot day filter (no filter means all weekdays).
export async function webSchedules(c: Context<WebEnv>) {
  if (c.req.query("view") === "table") return webScheduleTable(c);
  const account = c.get("account");
  const own = account.role === "sales_force";
  if (own && c.req.query("salesForceId") !== undefined)
    return c.json({ error: "Forbidden" }, 403);
  const weekday = c.req.query("weekday");
  if (weekday !== undefined && !/^[1-7]$/.test(weekday))
    return c.json({ error: "Invalid request" }, 400);
  const input = {
    ...(weekday === undefined ? {} : { weekday: Number(weekday) }),
    ...(c.req.query("after") === undefined
      ? {}
      : { after: c.req.query("after") }),
    ...(c.req.query("salesForceId") === undefined
      ? {}
      : { salesForceId: c.req.query("salesForceId") }),
  };
  const result = await new ScheduleOperations(
    businessDatabase(c),
    !!account.demo
  ).web(account.id, input, own, c.req.query("q")?.trim() ?? "");
  if (!result.ok)
    return c.json(
      { error: "Schedule unavailable" },
      result.code === "forbidden" ? 403 : result.code === "invalid" ? 400 : 503
    );
  const clock = businessClock();
  // Each recurring row applies to its date in the current Jakarta Monday–Sunday
  // week, never to a visit from the preceding week.
  const targets = result.data.items.map((item) => ({
    id: item.id,
    sf: item.salesForceId,
    outlet: item.outletId,
    start: clock.start + (item.weekday - clock.weekday) * 86400000,
  }));
  const completed = await businessDatabase(c)
    .prepare(`
    SELECT json_extract(target.value,'$.id') AS scheduleId,
      (SELECT id FROM visits WHERE sales_force_id=json_extract(target.value,'$.sf')
        AND outlet_id=json_extract(target.value,'$.outlet')
        AND visited_at>=json_extract(target.value,'$.start')
        AND visited_at<json_extract(target.value,'$.start')+86400000
        ORDER BY visited_at DESC,id LIMIT 1) AS visitId
    FROM json_each(?) target`)
    .bind(JSON.stringify(targets))
    .all<{ scheduleId: string; visitId: string | null }>();
  const visits = new Map(
    completed.results.map((r) => [r.scheduleId, r.visitId])
  );
  return c.json({
    ...result.data,
    today: clock.today,
    weekday: clock.weekday,
    items: result.data.items.map((item) => ({
      ...item,
      applicableDate: new Date(
        clock.start + (item.weekday - clock.weekday) * 86400000 + 7 * 3600000
      )
        .toISOString()
        .slice(0, 10),
      completedVisitId: visits.get(item.id) ?? null,
      completedToday: item.weekday === clock.weekday && !!visits.get(item.id),
    })),
  });
}
