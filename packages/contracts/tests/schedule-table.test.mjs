import assert from "node:assert/strict";
import { test } from "node:test";

import { scheduleTableQuerySchema, SCHEDULE_PAGE_SIZE } from "../src/index.ts";

test("schedule table query has bounded, allowlisted defaults without changing identifier strings", () => {
  const value = scheduleTableQuerySchema.parse({});
  assert.equal(value.page, 1);
  assert.equal(value.sort, "outletName");
  assert.equal(value.direction, "asc");
  assert.equal(value.weekday, "today");
  assert.equal(SCHEDULE_PAGE_SIZE, 50);
  assert.equal(
    scheduleTableQuerySchema.parse({
      q: "  Budi   Outlet  ",
      salesForceId: "00012",
      page: "12",
    }).salesForceId,
    "00012"
  );
  assert.equal(
    scheduleTableQuerySchema.parse({ q: "  Budi   Outlet  " }).q,
    "Budi Outlet"
  );
  for (const input of [
    { sort: "Laporan" },
    { sort: "id; DROP TABLE users" },
    { direction: "DESC" },
    { page: 0 },
    { page: 1.5 },
    { page: 1000001 },
    { weekday: "8" },
    { status: "all;DELETE" },
    { q: "a".repeat(201) },
    { q: String.fromCharCode(0) },
  ])
    assert.equal(scheduleTableQuerySchema.safeParse(input).success, false);
});
