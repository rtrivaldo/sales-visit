# Supervisor Outlet visibility and authorization

## 1. Root cause and baseline

Inspected the existing dirty worktree on `main`, HEAD `5756f067e90627cf75587f9a1c9f32251882b5b6`. The uncommitted Visit List delivery is separate work and is retained.

`catalogPage()` applied the Real/Demo catalog predicate, but only the optional `assigned=own` clause restricted operational ownership, explicitly for Sales Force. Neither the non-paginated Outlet handler nor Outlet detail added Supervisor ownership restrictions. Hiding rows in the browser would not fix either bypass.

Reproduced with the HEAD `index.ts` and `catalog-reads.ts` handlers in the disposable verification copy: both Real and Demo Supervisors received 34 outlets instead of the 30 actually visited by their assigned Sales Force. Restored the updated handlers afterwards; the authoritative worktree was not reverted.

## 2. Before and after

| Role        | Before                                                                                                                                   | After                                                                               |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Owner/Admin | All catalog outlets allowed by the selected realm/provenance boundary                                                                    | Unchanged; management endpoints and capabilities unchanged                          |
| Supervisor  | Realm-wide Outlet list/detail, even without assignments or Visits                                                                        | Only outlets with an actual Visit owned by a currently assigned Sales Force         |
| Sales Force | Web directory uses `assigned=own`: scheduled, previously visited, or stock-reported outlets; existing default/legacy and detail behavior | Unchanged, including the stock-report union and scheduled-only Visit-entry selector |

A schedule or stock report never grants Supervisor directory access. Two assigned reporters visiting one outlet still produce one directory row. No assignments or no actual Visits means an empty directory. Removing/reassigning Sales Force immediately changes subsequent server reads using the same credential; no session refresh is needed for authorization.

## 3. SQL authorization strategy

Added `outletDirectoryScope(authenticatedUserId, outletIdColumn)` in `read-scope.ts`. It checks the current active user and role in the selected database. Owner/Admin/Sales Force preserve their existing catalog behavior. For Supervisor it requires:

```sql
EXISTS (
  SELECT 1 FROM visits supervisor_outlet_visit
  WHERE supervisor_outlet_visit.outlet_id = outlets.id
    AND <operationalScope(authenticatedUserId,
                          supervisor_outlet_visit.sales_force_id)>
)
```

The existing `operationalScope()` implementation is unchanged: live role, active status, current `sales_force_supervisors` assignments, operational owner provenance, and Sales Force claimant protections remain intact. All user values are SQL parameters; the nested alias is a fixed developer-controlled SQL expression. No client-supplied Supervisor ID, realm, or assignment grants access.

The existing `webDemoCatalogScope()`/`demoOutletPredicate()` conditions remain additional mandatory predicates. Paginated rows and counts share the identical `where` object, combining authorization and search before ordering/limit/offset. `EXISTS` avoids joins duplicating Outlet rows.

Actual native-D1 `EXPLAIN QUERY PLAN` verifies the existing `visits_outlet_time_idx` and an indexed `scope_assignment` lookup support this predicate. No new index or migration is needed; this is not a production-scale latency benchmark.

## 4. Endpoint and consumer coverage

| Path/consumer                                   | Treatment                                                                                                                        |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `GET /outlets?view=page`                        | Mandatory scope in rows and exact filtered total                                                                                 |
| `GET /outlets`                                  | Same mandatory scope before existing limit/offset and ordering; removing `view` cannot widen access                              |
| `GET /outlets/:id`                              | Same mandatory scope before returning metadata; unauthorized/missing returns existing `404 { error: "Outlet not found" }`        |
| `GET /admin/outlets/*`                          | Existing administrator-only authorization retained; Supervisor requests denied                                                   |
| `GET /visits/outlet-options`                    | Existing Sales Force-only scheduled assignment eligibility retained; not a Supervisor catalog bypass                             |
| Visit and Stock Report lists/details/references | Existing `operationalScope()` retained; records remain scoped by Visit owner or report reporter, not merely by outlet visibility |
| Internal Bot catalogs/management                | Not changed or indiscriminately given the Web directory predicate                                                                |

Schedule/summary Outlet references retain their existing operational team/realm authorization; seeing a legitimate scheduled reference does not grant Directory/detail access. The private Bot business adapter delegates `/outlets` to the same HTTP handler and therefore inherits this fix. Separate internal Bot planning catalogs retain their planning permissions.

A shared outlet detail page loads Visit/Stock Report histories from their already-scoped endpoints. Another team's Visit, report, or report count is not exposed. An authorized standalone Stock Report may still contain its own Outlet reference; operational report authorization is intentionally distinct from permission to enumerate/open the Outlet Directory. No unrelated report workflow is narrowed.

## 5. Frontend and cache safety

Supervisor description: **“Daftar outlet yang pernah dikunjungi oleh Sales Force dalam pengawasan Anda.”**

No browser-side filtering or global catalog download was added. Search, server count, pagination, detail links, empty/error/pending states, responsive layout, and administrator management controls remain in place.

Directory and detail loaders pass router abort signals, check account scope before/after asynchronous reads, and tag returned data with the existing account/role/realm/generation cache key. Both pages suppress another account's cached metadata/history before replacement loader data commits. Outlet route dependencies now include that key; zero stale/preload times and zero inactive-cache retention prevent navigating back to an old assignment snapshot. Existing browser focus/visibility/reconnect revalidation remains unchanged.

## 6. Files changed for this request

1. `apps/api/src/read-scope.ts` — shared Outlet directory/detail predicate; existing operational predicate preserved.
2. `apps/api/src/catalog-reads.ts` — paginated row/count and detail scope.
3. `apps/api/src/index.ts` — non-paginated scope.
4. `apps/api/tests/supervisor-outlets.test.mjs` — native disposable dual-D1 authorization, histories, isolation, and query plans.
5. `apps/api/tests/outlet-management.test.mjs` — update the old permissive Supervisor expectation; additionally test denial, positive access after assignment, exact authorized Outlet IDs/count, and revocation. Sales Force/Bot/management assertions retained.
6. `apps/web/src/features/outlets/lib/outlet-data.ts` — cancellation and scope-tagged loads.
7. `apps/web/src/features/outlets/pages/outlets-page.tsx` — Supervisor copy and stale-account suppression.
8. `apps/web/src/features/outlets/pages/outlet-detail-page.tsx` — stale-account metadata/history suppression.
9. `apps/web/src/router.tsx` — only the two Outlet routes for this request; prior Visit List edits preserved.
10. `apps/web/tests/operational-ui.test.mjs` — four new Outlet regressions and required mock exports; earlier tests retained.
11. `docs/supervisor-outlet-visibility.md` — this report.

Other dirty/new Visit List files are not part of this request. No contracts, authentication configuration, Worker bindings, credentials, realm metadata, schema, historical migrations, business IDs, or production assignments changed.

## 7. Regression coverage

Native migrated dual-D1 fixtures use colliding Real/Demo IDs with different labels, current Supervisor teams, 30 authorized outlets, additional unvisited/other-team outlets, schedules, standalone reports, and shared histories. Demo HTTP reads are tested with writes disabled.

| Requested case                                        | Coverage                                                                                  |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1. Owner/Admin full authorized visibility             | Paginated, legacy, and detail in both realms                                              |
| 2–3. Assigned team only, not another team             | Exact IDs/counts for both Supervisors                                                     |
| 4. Distinct outlets across multiple assigned visitors | Shared Outlet and exact 30-row union across pages                                         |
| 5. Scoped shared-outlet history                       | Exact Visit/report IDs, totals, scoped count, other-team detail 404                       |
| 6. Scheduled but unvisited excluded                   | List/search/detail denial                                                                 |
| 7–8. No assignments / no Visits                       | Exact empty rows/count in both realms                                                     |
| 9. Live assignment removal                            | Same-token reassignment/removal/restoration, shared visitor retaining access              |
| 10. Search cannot bypass                              | Other-team/scheduled/stock-only queries, SQL-like strings, literal `%`                    |
| 11. Authorized pagination totals                      | 25 + 5 rows, total 30, no duplicate IDs                                                   |
| 12–13. Legacy/direct-ID bypasses                      | Same authorized legacy set and generic detail 404                                         |
| 14. Disabled/unauthorized actors                      | Disabled/pending/anonymous HTTP 401 and direct SQL fail-closed checks                     |
| 15. Sales Force unchanged                             | Own schedule/visit/stock union; legacy/detail and Visit-entry eligibility retained        |
| 16. Realm isolation                                   | Colliding IDs, legacy provenance, missing Demo binding/bad realm marker fail closed       |
| 17. Cached account switching                          | Scope-tagged loaders, stale body/history rejection, cancellation, both page render guards |

The full suite exposed an existing test relying on the bug: an unassigned Supervisor was expected to open `legacy`. It now asserts 404 without assignment and 200 with a real team Visit after assignment, preserving exact history counts. The positive fixture also contains `visit`, so the authorized directory assertion explicitly checks both IDs and total 2. No tests are skipped or timeout/assertion protections relaxed.

## 8. Validation results

Final verification used Node 24.16.0 / pnpm 10.30.1 in the Linux verification copy:

| Command/check                                                    | Result                                           |
| ---------------------------------------------------------------- | ------------------------------------------------ |
| `pnpm typecheck`                                                 | PASS                                             |
| `pnpm lint`                                                      | PASS, no diagnostics                             |
| `pnpm format:check`                                              | PASS                                             |
| `pnpm -r --workspace-concurrency=1 --if-present test`            | PASS: contracts 32, Web 70, database 27, API 291 |
| `pnpm test:deployment`                                           | PASS: 234 tests                                  |
| `git diff --check`                                               | PASS                                             |
| `pnpm build:web:dev`                                             | PASS                                             |
| Hono CLI local health and all three unauthenticated Outlet paths | PASS: 4/4                                        |

**654 distinct automated tests passed**, zero final failures/cancellations/skips/todos. Focused/standalone reruns are not counted twice. The new native-D1 suite reports 13 tests; four frontend Outlet tests cover parameters, cancellation, stale asynchronous responses, and cached directory/detail rendering. No local Wrangler timeout occurred in the final run. Expected 503 diagnostics in fixture tests exercise missing/invalid Demo realm contexts, not a production incident.

Test commands were inspected: native D1 instances are disposable/local; Wrangler rehearsals use `--local`, injected subprocess fakes, or a loopback mock API with synthetic credentials, not remote infrastructure. Earlier new-test fixture issues (a missing mock export, incorrect pending-state selector, and incomplete positive fixture count) were corrected without changing production behavior or relaxing existing assertions. The separate initial old-policy assertion failure is explained above.

Logs: `$HOME/.cache/sales-refactor/supervisor-outlets-*.log`. The expected-red HEAD-handler reproduction and initial full-suite failure logs are retained separately.

## 9. Remaining limitations

- Already displayed data is a snapshot. There is no push notification for assignments changed in another browser; subsequent reads authorize against current database relationships, while existing navigation/focus/reconnect revalidation updates displayed data. This fix does not add polling or promise instantaneous erasure of previously delivered records.
- Assignment changes between separate HTTP reads are not a cross-request snapshot transaction. Each query independently enforces its current scope.
- Existing SQLite search/collation, offset limits, page layout, and Sales Force default/legacy catalog behavior are intentionally unchanged.
- No physical-device/iOS Safari acceptance or remote production smoke is claimed for this request.

## 10. Release and migration

**Database migration: not required.** No data repair, relationship rewrite, binding/secret/configuration operation, Bot release, or database maintenance is needed.

Under separate authorization, review the combined dirty worktree (including the prior Visit List delivery), then release the API Worker first. The security restriction takes effect for old Web clients as well. Verify scoped lists/counts and generic detail 404 in the intended Real and Demo realms, Owner/Admin management, Sales Force entry, and shared Outlet history. Release matching Web assets for the description and cache protections; verify account switching and lifecycle revalidation. The deployment instructions are recommendations, not executed operations.

No commit, push, deployment, remote migration, or remote D1 modification was performed.
