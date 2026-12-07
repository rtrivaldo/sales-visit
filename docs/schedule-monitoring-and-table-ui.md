# Schedule monitoring and shared table UI delivery

## 1. Summary and repository baseline

Inspected clean `main` at `431735414357a026fd83798ea109b039517a77f5`. No pull, commit, push, deployment, remote migration, or remote D1 modification was performed. The existing Supervisor Outlet Directory fix is present and preserved.

| Before                                                                                      | After                                                                              | Reason                                                                   |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Management cards counted the visible schedule page                                          | Five authorized, global operational metrics and weekly progress                    | Useful monitoring independent of table controls                          |
| Visible horizontal table scrollbar; some callers focused the table rather than its scroller | Shared, scrollbar-hidden native container with keyboard focus and inset focus ring | Consistent touch, wheel and keyboard operation without nested scrolling  |
| Visit List mounted standalone historical Stock Report history                               | Visit List focuses on Visits; historical reports remain on `/stock-reports`        | Remove unrelated content and its extra request without stranding records |

No shared components were deleted. `ReportHistory` remains in Visit Detail and is reused by the dedicated Stock Reports page. Existing table structure, sorting, actions, filtering, pagination, export, reporting, and personal schedule progress remain.

## 2. Exact file inventory

1. `apps/api/src/web-schedule-table.ts` — authorized catalog/schedule CTEs and guarded management aggregation.
2. `apps/api/tests/schedule-monitoring.test.mjs` — native migrated dual-D1 regression fixtures, date boundaries and query-plan checks.
3. `packages/contracts/src/schedule-table.ts` — typed optional `ScheduleMonitoringSummary`; existing barrel export already covers it.
4. `apps/web/src/features/visits/components/schedule-monitoring.tsx` — five management cards and weekly progress.
5. `apps/web/src/features/visits/pages/schedules-page.tsx` — replace page metrics, match skeleton layout, preserve personal branch.
6. `apps/web/src/components/ui/table.tsx` — hide scrollbar on the actual native overflow container and focus that container.
7. `apps/web/src/index.css` — reusable, scoped Tailwind v4 utility.
8. `apps/web/src/features/visits/pages/visits-page.tsx` — remove historical history mount/import; restore stale-row suppression while loading.
9. `apps/web/src/features/visits/components/visit-table.tsx` — restore the loading row/skeleton required by an existing regression test.
10. `apps/web/src/features/stock-reports/pages/stock-reports-page.tsx` — dedicated historical reporting surface reusing existing history behavior.
11. `apps/web/src/router.tsx` — mount the dedicated reporting route; update legacy redirects.
12. `apps/web/src/app/components/navigation.ts` — reachable Stock Reports destination for authorized roles.
13. `apps/web/src/features/auth/pages/workspace-page.tsx` — send unlinked recent-report links to the reporting destination.
14. `apps/web/tests/operational-ui.test.mjs` — global summary assertions, zero/old-API/scope behavior, historical request cleanup and shared scroll semantics.
15. `docs/schedule-monitoring-and-table-ui.md` — this report.

Inspected but intentionally did not alter `schedule-data.ts`, `visit-reads.ts`, `schedule-table.tsx`, the shared history component, Outlet Directory authorization, authentication/database resolution, operational records, migrations, bindings, secrets, or Bot code.

## 3. Metric definitions and role scope

The existing `GET /schedules?view=table` response adds an optional `summary` object for management accounts:

```ts
interface ScheduleMonitoringSummary {
  totalSalesForce: number;
  totalOutlets: number;
  totalSchedules: number;
  completedSchedules: number;
  pendingSchedules: number;
}
```

- **Jumlah Sales Force:** authorized Sales Force catalog count, including members with no schedules.
- **Jumlah Outlet:** distinct internal Outlet primary keys referenced by authorized schedules, not the entire Master Outlet catalog.
- **Jumlah Jadwal:** all authorized recurring assignments across Monday–Sunday.
- **Jadwal selesai pekan ini:** schedule assignments with at least one actual matching Visit on their applicable date this business week.
- **Jadwal belum selesai:** total schedules minus completed schedules. Future days are pending, not overdue.

Owner/Admin use their resolved realm and existing provenance boundaries. Supervisor uses current `sales_force_supervisors` relationships in SQL, never a client-supplied Supervisor ID. No assignments gives five zeros; assigned members with no schedules still contribute to the Sales Force count.

Sales Force responses omit this management summary. Personal cards, selected-day/search semantics, status-independent target progress, and day aggregates are preserved. Schedule visibility remains deliberately different from the Outlet Directory's actual-Visit-based visibility: scheduled but unvisited outlets may contribute to schedule monitoring without becoming accessible directory details.

## 4. SQL strategy, completion and filter independence

`authorized_sf` resolves the catalog from the existing guarded actor and live assignments. `authorized_schedules` adds the unchanged schedule/Outlet/Sales Force realm/provenance predicates and applicable date calculation. Table-specific Sales Force/search/day/status filters are downstream and do not appear in the management summary statement.

The summary is one aggregate statement in the existing guarded D1 batch: `COUNT(*)`, `COUNT(DISTINCT outletId)`, and `SUM(EXISTS(...))`, with the Sales Force count taken from the independent authorized catalog. Rows, filtered count, management metrics and actor permission share the existing batch mechanism. Only at most 50 schedule rows and a small metadata object reach application memory.

Rows and monitoring reuse one SQL date/owner predicate: same Sales Force, same outlet, `visited_at >= dayStart AND visited_at < dayStart + 86400000`. The existing row query retains window ranking for the latest matching Visit. Summary uses indexed `EXISTS`, which stops at one Visit and does not duplicate that expensive ranking or download schedules. Existing `total`, `page`, `pageSize`, `days`, cursor behavior and completion fields retain their meanings.

The existing WIB `businessClock()` supplies today's midnight and weekday; `dayStart = clock.start + (schedule.weekday - clock.weekday) * 86400000`. This preserves Monday–Sunday boundaries without UTC-day leakage. Duplicate Visits count once per target; previous-week and next-week dates cannot complete the current target. Pending remains nonnegative and zero schedules render 0%.

Native-D1 tests inspect a representative actual Visit-existence query plan and confirm an indexed date-range lookup. Existing indexes suffice; no migration or production-scale latency claim is made.

## 5. Monitoring UI and account safety

Five compact Cards use existing typography, semantic theme tokens and Phosphor Users/Storefront/Calendar/CheckCircle/Clock icons. Values use `id-ID`; the progress bar exposes a label, percentage, bounds and completed/total accessible value. The description explicitly says summaries cover all authorized schedules regardless of table filters. Responsive grids and skeletons cover all five management cards and the progress bar; personal loading remains three cards.

The existing loader's account/role/realm/generation tagging, cancellation checks and page render guard remain intact. A previous account's summary is not rendered under a new account. An older API that lacks `summary` receives an honest unavailable message, never invented zeros or page-derived global values.

An existing Visit List regression was exposed during verification: HEAD rendered stale loaded rows during a pending navigation, and had no loading row. The unchanged slow-search/loading assertion failed. The page now suppresses pending rows and the table restores its existing expected loading status/skeleton. The regression assertion was not weakened. Search drafts, sort state, detail return state and export behavior remain covered.

## 6. Shared horizontal scrolling

The sole raw `<table>` implementation and sole `overflow-x-auto` table container in the application are in `components/ui/table.tsx`; application tables compose it. No separate custom horizontal table scroller was found.

Tailwind v4 utility:

```css
@utility scrollbar-hidden {
  scrollbar-width: none;
  -ms-overflow-style: none;
  &::-webkit-scrollbar {
    display: none;
  }
}
```

Only the actual shared table container gets this utility. It retains `overflow-x-auto`, bounded/shrinkable width, native scrolling, table sizing and existing descendant overscroll containment. No `overflow-x-hidden` replacement, global scrollbar rule, second scroll wrapper, gesture handler, scroll library or dependency was introduced.

The container is a named, focusable region with a semantic inset focus ring. An existing caller's `tabIndex` now targets the scroller rather than creating a second tab stop on the table. Native arrow keys, horizontal wheel events and focus-induced access to links/buttons remain available. All columns/actions can still be reached. Labels provide an accessible scroll cue; no conditional visual overlay or extra observer-driven indicator was added.

This covers Schedule, Visit List, Outlet lists/details, reference directories, master management, assignment and other shared tables. Sidebar, dropdown, combobox, dialog, sheet and main-page scroll styles are untouched.

## 7. Visit List cleanup and historical access

Removed the entire `<ReportHistory />` mount and its import from Visit List. Consequently its heading, content, empty state, retry/loading state, pagination, spacing and effect-owned `GET /stock-reports?view=page&limit=100&offset=0&unlinked=true` request no longer occur there. No route-loader request needed removal: that request belonged exclusively to the removed child. Visit-related `stock` filters/counts, references, Visit detail requests, export and pagination dependencies remain.

Inspection found that `/stock-reports`, legacy stock directory URLs and unlinked detail links previously redirected to the removed Visit List anchor. Leaving them unchanged would strand historical data. `/stock-reports` now reuses the existing history component as a dedicated read surface; legacy redirects, workspace links and a navigation destination lead there. Linked Stock Reports still resolve to Visit Detail. The shared history component itself and its complete pagination/retry behavior are preserved, with account-keyed remounting on the dedicated page.

No historical report, item, Visit, foreign key, table or column was modified or deleted. All stock APIs remain. Native fixtures retain their standalone historical record after reads; frontend tests cover both existing historical records and an empty historical dataset on the reporting page, while asserting no history markup or request on Visit List.

## 8. Automated and browser verification

Final verification used Node 24.16.0 / pnpm 10.30.1 in the Linux verification copy:

| Command/check                                                                              | Result                                           |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| `pnpm typecheck`                                                                           | PASS                                             |
| `pnpm lint`                                                                                | PASS, no diagnostics                             |
| `pnpm format:check`                                                                        | PASS                                             |
| `pnpm -r --workspace-concurrency=1 --if-present test`                                      | PASS: contracts 32, Web 73, database 27, API 299 |
| `pnpm test:deployment`                                                                     | PASS: 234 tests                                  |
| `git diff --check`                                                                         | PASS                                             |
| `pnpm build:web:dev`                                                                       | PASS                                             |
| Hono CLI local health, table/legacy authorization and historical stock authorization smoke | PASS: 4/4                                        |

**665 distinct automated tests passed**, zero final failures/cancellations/skips/todos; standalone/focused reruns are not counted twice. No local Wrangler timeout occurred in the final run. Existing large-bundle and Wrangler Node-types advisories remain nonblocking.

Test scripts were inspected: workspace tests run Node test suites with disposable/local databases; deployment/configuration tests use local Wrangler rehearsals, injected fakes or synthetic loopback APIs rather than modifying remote infrastructure.

New SQL coverage includes 63 schedule assignments over multiple pages; shared outlets across reporters/weekdays; unscheduled catalog members; all management roles; empty Supervisors; current reassignment; every table filter/sort/page combination; duplicate/old/future-week Visits; pending future weekdays; actual WIB Sunday-end/Monday-start rollover; empty/zero Demo data; colliding Real/Demo IDs; read-only Demo; missing Demo binding; disabled actors; and unchanged personal aggregates. Existing complete sorting, pagination, authorization, history, export, currency and combobox regressions remain enabled.

**60 built-app browser scenarios passed** across Chromium/Edge `158.0.4370.61`, Firefox `159.0`, and WebKit `27.2`: two ten-scenario drivers per engine. Viewports 1366×900, 390×900 and selected 768×900; all roles; real and read-only Demo; light/dark. Coverage includes management summary/progress and filter independence, personal monitoring, native hidden scrollbars, horizontal movement, keyboard Tab/Shift+Tab/arrow scrolling and visible focus, horizontal wheel input where overflow exists, emulated Chromium touch swipes, no document overflow, sorting/pagination, slow search, revalidation/retry, Visit detail/back, export, no Visit List history, dedicated history, Outlet table, and existing stock combobox/Rupiah behavior.

Browser checks use fictional intercepted API fixtures; all POST and unexpected external requests are blocked. Actual SQL/realm authorization is verified independently on native disposable D1, not inferred from browser fixtures. Initial driver checks incorrectly expected scrolling on a non-overflowing desktop personal table and treated programmatic focus as keyboard focus in Firefox. The harness now tests overflow-dependent movement only when overflow exists, and genuine Tab/Shift+Tab focus. No application timeout was increased or existing assertion weakened.

Logs: `$HOME/.cache/sales-refactor/monitoring-*.log`. Browser scripts/results/screenshots are outside the repository at `E:/tmp/sales-visit-ui-browser/monitoring-*`. No Playwright or browser dependency was added to project manifests/lockfiles.

## 9. Remaining limitations

- No physical iPhone/iPad Safari, Android device, physical trackpad, or branded Google Chrome run is claimed. Chromium/Edge, Firefox and real WebKit engine checks are not physical-device acceptance. Touch-swipe automation used Chromium emulation; mobile WebKit/Firefox viewport evidence is not a physical touch test.
- Summary/card data refreshes on API reads and the existing navigation/mutation/lifecycle invalidation mechanism, not new push or polling. Separate requests are not a cross-request snapshot during concurrent changes.
- The progress percentage is rounded to the nearest whole number. No overdue metric is introduced.
- Missing summaries on older API versions show an unavailable message until the API is updated.
- Existing collation, legacy boundaries, large-bundle advisories and reporting policies are unchanged.

## 10. Deployment and migration

**No database migration is required.** No data maintenance, binding/secret change, metadata change or Bot deployment is needed.

Under separate release authorization, deploy the API Worker first and verify authorized global summaries plus unchanged filtered/personal/legacy reads in both intended realms. Then deploy matching Web Worker assets and verify five cards, weekly progress, native hidden scrolling, account switching, Visit List cleanup and dedicated historical reporting. The API extension is additive; older clients ignore it. New Web handles a temporarily older API without fabricating summary values, but API-first gives the complete UI immediately.

For rollback, restore Web before removing API summary support. These are proposed release steps only. Nothing was deployed, committed, pushed, migrated remotely or changed in remote databases.
