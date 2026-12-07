import assert from "node:assert/strict";
import { test } from "node:test";

import {
  outletDirectoryQuerySchema,
  outletDashboardQuerySchema,
  OUTLET_PAGE_SIZE,
} from "../src/index.ts";

test("Outlet monitoring contracts preserve defaults, identifiers, bounded paging and independent tabs", () => {
  const d = outletDirectoryQuerySchema.parse({});
  assert.equal(d.sort, "name");
  assert.equal(d.direction, "asc");
  assert.equal(d.page, 1);
  assert.equal(d.period, "current");
  assert.equal(OUTLET_PAGE_SIZE, 25);
  assert.equal(
    outletDirectoryQuerySchema.parse({ q: "  00001  ", salesForceId: "0002" })
      .salesForceId,
    "0002"
  );
  for (const bad of [
    { sort: "Detail" },
    { direction: "UP" },
    { page: 4002 },
    { page: 1.2 },
    { q: "x".repeat(201) },
    { q: "\0" },
    { period: "all" },
    { period: "custom" },
    { period: "custom", month: 13, year: 2026 },
  ])
    assert.equal(outletDirectoryQuerySchema.safeParse(bad).success, false);
  const s = outletDashboardQuerySchema.parse({
    tab: "stock",
    reportPage: 7,
    schedulePage: 3,
    period: "all",
  });
  assert.equal(s.reportPage, 7);
  assert.equal(s.schedulePage, 3);
  for (const bad of [
    { tab: "admin" },
    { reportFrom: "2026-02-31" },
    { reportFrom: "2026-03-02", reportTo: "2026-03-01" },
    { scheduleSort: "DROP TABLE visits" },
    { reportLinked: "yes" },
  ])
    assert.equal(outletDashboardQuerySchema.safeParse(bad).success, false);
});
