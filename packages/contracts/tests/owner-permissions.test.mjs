import assert from "node:assert/strict";
import { test } from "node:test";

import {
  accountRoleSchema,
  isAdministrator,
  canAssignRole,
  canManageAccount,
  assignableRoles,
  createVisitSchema,
} from "../src/index.ts";
import { visitReport } from "./visit-fixture.mjs";
test("central administrative and role assignment capabilities include multiple Owners without Admin escalation", () => {
  assert.equal(accountRoleSchema.parse("owner"), "owner");
  assert.equal(accountRoleSchema.safeParse("root").success, false);
  for (const role of ["owner", "admin"])
    assert.equal(isAdministrator(role), true);
  for (const role of ["supervisor", "sales_force", null, undefined])
    assert.equal(isAdministrator(role), false);
  assert.deepEqual(assignableRoles("owner"), [
    "owner",
    "admin",
    "supervisor",
    "sales_force",
  ]);
  assert.deepEqual(assignableRoles("admin"), [
    "admin",
    "supervisor",
    "sales_force",
  ]);
  assert.equal(canAssignRole("admin", "owner"), false);
  assert.equal(canAssignRole("owner", "owner"), true);
  assert.equal(canAssignRole("supervisor", "admin"), false);
  assert.equal(canManageAccount("owner", "admin", true), true);
  assert.equal(
    canManageAccount("owner", "owner", true),
    true,
    "last-active checks are serialized server-side"
  );
  assert.equal(canManageAccount("admin", "owner"), false);
  assert.equal(canManageAccount("admin", "admin", true), false);
});
test("optional stock keeps legacy clients valid and rejects empty, inconsistent, duplicate and invalid quantities", () => {
  const data = {
    ...visitReport,
    outletId: "out",
    visitedAt: "2026-12-01T00:00:00Z",
  };
  assert.equal(createVisitSchema.safeParse(data).success, true);
  const stockReport = {
    reportedAt: data.visitedAt,
    items: [{ productId: "0001", quantity: 0 }],
  };
  assert.equal(
    createVisitSchema.safeParse({ ...data, stockReport }).success,
    true
  );
  for (const items of [
    [],
    [{ productId: "p", quantity: -1 }],
    [{ productId: "p", quantity: 1.1 }],
    [
      { productId: "p", quantity: 1 },
      { productId: "p", quantity: 2 },
    ],
  ])
    assert.equal(
      createVisitSchema.safeParse({
        ...data,
        stockReport: { ...stockReport, items },
      }).success,
      false
    );
  for (const attribution of [
    { visitId: "fake" },
    { outletId: "other" },
    { reporterSalesForceId: "other" },
  ])
    assert.equal(
      createVisitSchema.safeParse({
        ...data,
        stockReport: { ...stockReport, ...attribution },
      }).success,
      false
    );
});
