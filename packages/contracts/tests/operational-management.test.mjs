import assert from "node:assert/strict";
import { test } from "node:test";

import {
  scheduleBatchSchema,
  scheduleEditSchema,
  scheduleRemoveSchema,
  productCreateSchema,
  productEditSchema,
  productStatusSchema,
  productManagementQuerySchema,
} from "../src/index.ts";
const requestId = "12345678-1234-4123-8123-123456789abc";
test("bulk contract is strict, unique, ISO 1–7, printable, and bounded by both selected outlets and Cartesian count", () => {
  const valid = {
    requestId,
    salesForceId: "SF0001",
    outletIds: Array.from({ length: 25 }, (_, i) => "00" + i),
    weekdays: [1, 2, 3, 4],
  };
  assert.equal(scheduleBatchSchema.parse(valid).outletIds[0], "000");
  for (const bad of [
    { ...valid, weekdays: [1, 2, 3, 4, 5] },
    { ...valid, outletIds: [...valid.outletIds, "26"] },
    { ...valid, outletIds: ["a", "a"] },
    { ...valid, weekdays: [1, 1] },
    { ...valid, weekdays: [0] },
    { ...valid, weekdays: [8] },
    { ...valid, weekdays: [1.5] },
    { ...valid, outletIds: [] },
    { ...valid, salesForceId: "\0" },
    { ...valid, actor: "owner" },
    { ...valid, requestId: "bad" },
  ])
    assert.equal(
      scheduleBatchSchema.safeParse(bad).success,
      false,
      JSON.stringify(bad)
    );
});
test("schedule edit/remove snapshots cannot be omitted or replaced with only caller-selected destination authority", () => {
  const expected = {
    salesForceId: "source",
    outletId: "old",
    weekday: 1,
    updatedAt: 123,
  };
  const move = {
    requestId,
    expected,
    salesForceId: "destination",
    outletId: "new",
    weekday: 7,
  };
  assert.equal(scheduleEditSchema.safeParse(move).success, true);
  assert.equal(
    scheduleRemoveSchema.safeParse({ requestId, expected }).success,
    true
  );
  for (const bad of [
    { ...move, expected: undefined },
    { ...move, expected: { ...expected, updatedAt: 1.5 } },
    { ...move, expected: { ...expected, salesForceId: undefined } },
    { ...move, realm: "demo" },
  ])
    assert.equal(scheduleEditSchema.safeParse(bad).success, false);
});
test("product names, status CAS and directory sorting remain deliberately narrow with no invented code/price/category/internal ID input", () => {
  assert.equal(
    productCreateSchema.parse({ requestId, name: "  Nama   Produk  " }).name,
    "Nama Produk"
  );
  for (const name of ["", " ", "x".repeat(257), "x\0y", "x\u202ey"])
    assert.equal(
      productCreateSchema.safeParse({ requestId, name }).success,
      false
    );
  for (const field of [
    "id",
    "code",
    "category",
    "price",
    "active",
    "actorUserId",
    "realm",
  ])
    assert.equal(
      productCreateSchema.safeParse({ requestId, name: "Valid", [field]: "x" })
        .success,
      false
    );
  assert.equal(
    productEditSchema.safeParse({
      requestId,
      name: "Valid",
      expectedRevision: 0,
    }).success,
    true
  );
  assert.equal(
    productEditSchema.safeParse({ requestId, name: "Valid" }).success,
    false
  );
  assert.equal(
    productStatusSchema.safeParse({
      requestId,
      active: false,
      expectedRevision: 0,
    }).success,
    true
  );
  assert.equal(
    productStatusSchema.safeParse({
      requestId,
      active: "false",
      expectedRevision: 0,
    }).success,
    false
  );
  for (const bad of [
    { sort: "DROP TABLE products" },
    { direction: "sideways" },
    { page: 0 },
    { page: 1.5 },
    { status: "archived" },
    { q: "x".repeat(201) },
  ])
    assert.equal(productManagementQuerySchema.safeParse(bad).success, false);
});
