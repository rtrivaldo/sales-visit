import assert from "node:assert/strict";
import { test } from "node:test";

import {
  salesForceConsoleQuerySchema,
  salesForceOutletQuerySchema,
  outletAssignmentChangeSchema,
} from "../src/index.ts";
test("console filters and grouped assignment snapshots are bounded and strict; removals are deliberate empty weekdays, not an outlet deletion", () => {
  const requestId = crypto.randomUUID(),
    value = {
      requestId,
      salesForceId: "SF/001",
      outletId: "out",
      targetSalesForceId: "SF/001",
      weekdays: [1, 7],
      expected: [{ id: "s1", weekday: 1, updatedAt: 123 }],
    };
  assert.equal(outletAssignmentChangeSchema.safeParse(value).success, true);
  assert.equal(
    outletAssignmentChangeSchema.safeParse({ ...value, weekdays: [] }).success,
    true
  );
  for (const bad of [
    { ...value, expected: [] },
    { ...value, expected: [...value.expected, ...value.expected] },
    { ...value, weekdays: [1, 1] },
    { ...value, weekdays: [0] },
    { ...value, weekdays: [8] },
    { ...value, weekdays: [], targetSalesForceId: "other" },
    { ...value, actorUserId: "spoof" },
    { ...value, expected: [{ id: "s1", weekday: 1, updatedAt: 1.5 }] },
  ])
    assert.equal(
      outletAssignmentChangeSchema.safeParse(bad).success,
      false,
      JSON.stringify(bad)
    );
  assert.equal(salesForceConsoleQuerySchema.parse({}).page, 1);
  assert.equal(
    salesForceOutletQuerySchema.parse({ id: "x".repeat(1500) }).id.length,
    1500,
    "legacy reads use existing transport bounds, not modern create-code restrictions"
  );
  for (const bad of [
    { account: "injected" },
    { supervisor: "anything" },
    { outlet: "owned-exclusively" },
    { page: 1.5 },
    { page: 0 },
    { q: "x".repeat(201) },
  ])
    assert.equal(salesForceConsoleQuerySchema.safeParse(bad).success, false);
  assert.equal(
    salesForceOutletQuerySchema.parse({ id: "../SF / old" }).id,
    "../SF / old"
  );
});
