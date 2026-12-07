import assert from "node:assert/strict";
import { test } from "node:test";

import {
  visitListSortSchema,
  visitSortFields,
  VISIT_PAGE_SIZE,
} from "../src/index.ts";

test("Visit List sort defaults preserve newest first and only allow eight data columns", () => {
  assert.deepEqual(visitListSortSchema.parse({}), {
    sort: "visitedAt",
    direction: "desc",
  });
  assert.equal(VISIT_PAGE_SIZE, 25);
  assert.equal(visitSortFields.length, 8);
  for (const sort of visitSortFields)
    for (const direction of ["asc", "desc"])
      assert.equal(
        visitListSortSchema.safeParse({ sort, direction }).success,
        true
      );
  for (const input of [
    { sort: "Detail" },
    { sort: "visitedAt; DROP TABLE visits" },
    { direction: "ASC" },
    { direction: "sideways" },
    { sort: 23 },
    { direction: null },
  ])
    assert.equal(visitListSortSchema.safeParse(input).success, false);
});
