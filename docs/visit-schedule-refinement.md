# Visit Schedule refinement

## 1. Initial findings

The starting worktree was **not clean**: it contained the preceding stock combobox, schedule-dashboard, navigation, and test improvements on top of `aa523d1`. Those changes were retained. This delivery supersedes only the earlier schedule card rendering and browser-side full-week traversal.

- The current schedule page used cards for Sales Force and mobile monitoring, a separate desktop monitoring table, a page-level `Muat ulang`, and cursor navigation.
- `GET /schedules` returned 50-row cursor pages with no total. Search covered outlet name/business ID only. Telegram and the personal workspace also consume that legacy contract.
- Schedules are recurring weekday assignments. Completion is the latest report for the same Sales Force/outlet on its applicable date in the **current Jakarta Monday–Sunday week**, not a lifetime report count.
- Existing `Table` already provides a native horizontally scrollable container. `ReadPagination` is previous/next-only and has fixed assumptions used by unrelated pages, so it was not changed. No existing numbered pagination/table-sorting abstraction met this feature's requirements.
- Owner/Admin monitor the permitted realm; Supervisor is team-scoped; Sales Force is self-scoped. Web schedule reads do not provide schedule mutation/import endpoints. Existing Telegram schedule management and other Web management workflows must remain unchanged.

## 2. Completed changes

- Remove the page-level reload button and its exclusive handler/import. Keep lifecycle revalidation, successful-mutation invalidation, and API-error retry.
- Use one shared schedule table on desktop, tablet, and mobile for all roles, without per-schedule cards.
- Add unified debounced server search, all applicable sortable headers, exact numbered pagination, and filtered result ranges.
- Keep personal day selection, server-wide personal summary/progress, completion and repeat-report actions, management filters/actions, and read-only Demo behavior.
- Replace full-week browser crawling with one bounded table request and small server-side personal day aggregates.
- Add account-scope tagging/suppression and cancellation checks so old role/realm or aborted page results cannot repaint the current table.
- Fix a schedule-specific slow-search race: committed router search can lag behind the requested URL. Debounced controls now echo requested URL values, preserving newer typing while older loaders are pending. The common debounce hook and unrelated pages were not modified.

## 3. Files and purposes

Files changed **by this request**, including files already dirty at its start:

| Path                                                         | Purpose                                                                                      |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `apps/api/src/web-schedules.ts`                              | Dispatch the opt-in table mode; preserve legacy adapter                                      |
| `apps/api/src/web-schedule-table.ts`                         | Authorized batch queries, search/order/counts, clamped numbered pages, day aggregates        |
| `apps/api/src/visit-reads.ts`                                | Strict query allowlist/schema for this new schedule mode only                                |
| `apps/api/tests/schedule-table.test.mjs`                     | Native D1 HTTP regressions across roles/realms and page boundaries                           |
| `packages/contracts/src/schedule-table.ts`                   | Shared query validation, sort allowlist, response types, 50-row constant                     |
| `packages/contracts/src/index.ts`                            | Export the additive table contract                                                           |
| `packages/contracts/tests/schedule-table.test.mjs`           | Defaults, bounds, identifier preservation, invalid-query tests                               |
| `apps/web/src/features/visits/lib/schedule-data.ts`          | URL validation, one-page loading, scope/cancellation checks, aggregates, page-number windows |
| `apps/web/src/features/visits/components/schedule-table.tsx` | Shared role-configurable table/actions and numbered pagination                               |
| `apps/web/src/features/visits/pages/schedules-page.tsx`      | Remove reload/cards; compose controls, summaries, table, pagination                          |
| `apps/web/src/router.tsx`                                    | Schedule query/dependency integration with cancellation and account scope                    |
| `apps/web/tests/operational-ui.test.mjs`                     | Updated schedule tests; retain stock/navigation regressions                                  |
| `apps/web/tests/sales-workflow.test.mjs`                     | Schedule fixture/boundary updates, preserving all existing workflow assertions               |
| `docs/visit-schedule-refinement.md`                          | This structured report                                                                       |

No new project dependencies or changes to manifests, lockfile, migrations, database bindings, authentication, Owner recovery, Bot workflows, currency components, stock combobox implementation, sidebar implementation, or unrelated page implementations.

## 4. Responsive table

`ScheduleTable` renders one semantic `Table` for every viewport. Role-specific columns come from a single definition list:

- Monitoring: Sales Force name and ID, outlet name/internal ID/business ID/No. RS, scheduled weekday/date, completion, reports.
- Sales Force: the same outlet/day/status/report columns without redundant Sales Force identity columns.

The existing table container owns horizontal scrolling. A shrinkable, bounded outer wrapper prevents page overflow; search/pagination stay outside it. Native touch scrolling is retained—no touch-action restriction, iOS-specific event hack, or custom scrolling library. Identifiers remain readable and unwrapped; long names are bounded with full titles and authorized outlet-detail links. Sorting controls retain focus indicators and touch-sized header buttons. Summary cards are retained, but rows are never rendered as cards.

## 5. Search

The monitoring search says `Cari nama atau ID Sales Force dan outlet...`; the personal search refers only to outlet name/ID. Existing exact Sales Force filtering remains a separate, clearly labelled monitoring filter.

The API searches Sales Force name/ID and outlet name/internal ID **before pagination**, retaining business-ID and No. RS matching as well. Search uses parameterized `instr(lower(...),lower(?))`, not string-interpolated SQL or wildcard expansion. Whitespace is trimmed/collapsed, length is bounded to 200, control characters are rejected, and SQLite's existing case-folding semantics are retained.

Use the existing 300 ms debounce. Changing search resets to page one without losing day, status, or sorting. Clear remounts the input to cancel even an uncommitted draft; clearing an already empty first-page search does not navigate unnecessarily. URL-requested values, rather than stale committed-match values, prevent slow results from erasing subsequent typing.

## 6. Sorting

Allowlisted fields: `salesForceName`, `salesForceId`, `outletName`, `outletId`, `outletBusinessId`, `outletNoRs`, `weekday`, `status`. Directions: `asc`, `desc`. Defaults: outlet name ascending.

- A new column starts ascending; the active column toggles ascending/descending. Functional URL updates preserve pending filter changes and reset the page.
- Headers contain real buttons, neutral/up/down icons, and `aria-sort`. Only one primary sort is active. `Laporan` has neither a sort control nor `aria-sort` and is rejected as an API sort key.
- Names sort case-insensitively using SQLite `NOCASE`. Identifier sorting compares prefix and trailing digit run length/value without numeric conversion: `SF2 < SF10`, arbitrary-length numeric suffixes stay exact, and output strings/leading zeros are unchanged.
- Missing values sort last in both directions. Status sorts as a boolean. Weekdays sort 1–7 (Monday–Sunday), which also orders the combined date column chronologically within the current week.
- Every order has stable `schedule.id ASC` as the secondary tie-breaker. Sorting occurs in SQL before `LIMIT/OFFSET`; no active-page client sort exists.

## 7. Numbered pagination

Keep 50 rows per page. Render compact numbers, active-page state, previous/next arrow controls, and ellipsis windows rather than all page numbers. Active-page clicks do not trigger redundant navigation. First/last and empty boundaries disable the applicable controls.

The summary is `Menampilkan 1–50 dari 125 jadwal`, using the **actual filtered total**. Empty results show `Menampilkan 0–0 dari 0 jadwal`.

Search, sorting, day/status, and exact Sales Force filter changes reset to page one. Page navigation preserves the current filters/order. Explicit day/sort/page navigation keeps browser history; debounced search uses replacement navigation.

If deletion makes a requested page invalid, SQL selects the last valid page and the response supplies its authoritative page number. The UI immediately uses that page/range without a corrective second request. The URL may retain the originally requested page until the next navigation; no incorrect page is highlighted. An explicit integer cast is essential because D1 binds JavaScript numbers as REAL—native-D1 testing caught and fixed a fractional last-page-offset defect without weakening the full-page assertion.

Route cancellation reaches `fetch`, the loader checks abort/scope again after resolution, and account-scoped router keys separate datasets. Cached rows with a mismatched role/realm/writability scope are suppressed before a replacement loader commits.

## 8. Sales Force and management views

Personal day selectors, today indication, summary cards, exact completion progress, status filter, and all-days target semantics remain. The API returns at most seven personal day aggregates; the browser no longer traverses all assignments. These aggregates reflect the complete authorized search result, not just the visible page. As before, status filters the list while progress compares all targets for the selected day/search, explicitly explained in the UI.

Monitoring retains day and exact Sales Force filters, Sales Force identity, page-qualified summary cards, completed-report detail actions, and Owner/Admin-only related management navigation. Supervisor has no administrative action and remains team-scoped. No matrix existed to remove; no fabricated management-wide progress/matrix is introduced.

Pending and completed personal rows still open the ordinary authorized Visit form with the opaque outlet key; completed rows retain detail and repeat-report actions. Following these links does not create a report or change eligibility.

## 9. API enhancement

New opt-in read mode:

```text
GET /schedules?view=table&weekday=today&q=Budi&sort=outletId&direction=asc&page=1
```

Optional monitoring filter: `salesForceId`. Optional completion filter: `status=all|pending|completed`. Weekday accepts `today|all|1..7`; page is a validated positive integer bounded to 1,000,000. Unknown/duplicate parameters and invalid sort/direction/filter values fail with 400. Sales Force cannot supply a selected Sales Force identity.

The additive response retains schedule row/date/completion fields and includes `total`, clamped `page`, `pageSize: 50`, `next: null`, and personal `days` aggregates (empty for monitoring). Unneeded Telegram IDs are null in the new mode. Existing cursor requests, response shape, Bot operations, and workspace consumers remain unchanged.

Reuse `webPlanningBatch` with its live actor/association checks and unchanged own/monitoring policies. Permission, page rows, filtered total, and personal day aggregates share a serialized D1 batch. All use the same authorized/realm-filtered CTE. Completion uses the existing applicable-date rule and latest-report tie-break. There are no per-row HTTP/DB calls, full-dataset browser downloads, new public writes, or schema changes. SQL order expressions and direction keywords come only from the allowlist; search/identity/day/status/page values are bound parameters.

## 10. Authorization and business preservation

- No role, bootstrap, recovery, identity, session, permission, or Telegram workflow change.
- Supervisor team predicates and Sales Force verified self-association remain enforced in D1 before filtering/counting/order/pagination.
- Real/demo selection remains `businessDatabase(c)` with the established provenance predicates. Colliding IDs in disposable real/demo fixtures cannot cross-search/count. Read-only Demo cannot save.
- No migrations, remote database operations, database/binding/config changes, Worker deployment, commit, or push.
- Visit/report eligibility, legitimate repeat visits, latest-date completion, atomic optional Visit/Stock submission, numeric payloads, idempotency, stock combobox behavior, currency/caret fixes, history/export, Dashboard-first navigation, and mutation invalidation remain intact.
- Existing local test fixtures apply the repository's existing migrations only inside disposable databases. No production-critical or reserved resource was altered.

## 11. Testing

Final validation used Node 24.16.0 / pnpm 10.30.1 in the isolated Linux verification copy. All required commands passed:

| Command                                               | Result                                                       |
| ----------------------------------------------------- | ------------------------------------------------------------ |
| `pnpm typecheck`                                      | PASS                                                         |
| `pnpm lint`                                           | PASS, no diagnostics                                         |
| `pnpm format:check`                                   | PASS                                                         |
| `pnpm --filter @sales-visit/web test`                 | PASS, 61 tests                                               |
| `pnpm -r --workspace-concurrency=1 --if-present test` | PASS: contracts 31, Web 61, database 27, API 273             |
| `pnpm test:deployment`                                | PASS, 234 tests                                              |
| `git diff --check`                                    | PASS                                                         |
| `pnpm build:web:dev`                                  | PASS                                                         |
| Hono CLI bounded local-binding smoke                  | PASS, 3/3                                                    |
| Built-app Edge responsive/interaction checks          | PASS, 10 scenarios                                           |
| WebKit launch                                         | BLOCKED by host dependency validation; not counted as passed |

**626 distinct automated tests passed**, with zero failures, cancellations, skips, or todos. Standalone Web/focused API reruns are not counted twice.

Installed Edge/Chromium `158.0.4370.61` checks cover Owner/Admin/Supervisor/Sales Force at desktop/mobile widths and Admin/Sales Force at tablet width (1366, 390, and 768 pixels). They exercise a single table, contained horizontal scroll, no page overflow, non-sortable reports, keyboard sorting, numbered-page navigation, complete-result search/clear, slow stale responses, lifecycle-driven deletion recovery, error retry, role columns/actions, and Dashboard-first navigation. Personal real/read-only-demo checks also exercise opaque outlet preselection, product 101, long stock labels, a native-valid form with no accidental POST, and both Rupiah fields with sequential million formatting and middle-caret insertion. Screenshots were reviewed in light/dark layouts.

The complete diff and new files were reviewed against the 14-file request inventory. The starting unrelated tracked worktree diff blocks were compared byte-for-byte and retained. Protected currency, authentication, recovery, Bot, database/schema, configuration, and dependency paths have no new changes. Validation logs are at `$HOME/.cache/sales-refactor/schedule-*.log`; browser runner/results/screenshots and the WebKit failure log are under `E:/tmp/sales-visit-ui-browser/`, outside the repository.

Coverage includes four-field complete-dataset search beyond page 50, case/partial matching, combined filters, all real roles, Supervisor assignment changes, own-identity injection rejection, colliding demo IDs, name/natural-ID/status/weekday ordering, leading zeros, stable cross-page ties, null placement, exact counts/ranges, page windows/boundaries, deletion clamping, strict query allowlists, legacy cursor compatibility, debounce/clear, slow committed-search races, stale/aborted/role-changed responses, scope suppression, retry, responsive shared rendering, role-specific actions, and existing stock/currency/sidebar regressions.

Browser validation uses built assets, fictional intercepted API fixtures, and temporary tooling outside the repository. Unknown external requests and every POST are blocked. Real API authorization/SQL behavior is covered separately on native disposable D1, not claimed from browser mocks.

Hono CLI route inspection and a bounded health/legacy/table authorization smoke are also used. An initial bindingless broad CLI probe returned 503 because environment bindings were absent; it is **not** evidence of functional API behavior. Re-running the bounded GET smoke with local bindings passes 3/3; no remote resources or authenticated writes are involved.

## 12. Limitations

- Physical iPhone/iPad Safari remains unavailable. Mobile emulation does not exercise the physical virtual keyboard or iOS touch/momentum behavior.
- A fresh Playwright WebKit download was attempted outside the repository. Windows host validation refuses to launch with `ssl-60.dll` reported as a missing dependency, even though the bundle contains that DLL; adding the trusted bundle to PATH did not resolve it. **No WebKit scenario passed or was counted.** Resolve the host runtime before claiming WebKit acceptance; validation was not bypassed.
- SQLite `LOWER/NOCASE` retain the existing ASCII case-folding semantics, not ICU/accent-insensitive collation. Natural identifiers use prefix plus trailing digit-run semantics, not arbitrary multi-run locale collation.
- Numbered pages are individually consistent D1 reads, not a cross-request snapshot: concurrent insertions can move later offsets. Stable keys prevent nondeterminism for unchanged data; deletion recovery and refresh handle invalid boundaries.
- Existing Web schedule mutations/imports are not invented. Existing Telegram and authorized management surfaces remain the place for available operations.
- The earlier report's pre-existing long selected Outlet-label overflow in the unrelated Visit-entry control is not modified by this task. Stock long-product wrapping remains tested separately.
- Existing nonblocking large-bundle and Wrangler Node-types advisories may remain; no dependency/chunking or environment-repair refactor is included.

## 13. Recommended deployment steps

**This implementation requires both API Worker and Web Worker deployments, not a Web-only release. Nothing has been deployed.**

1. Review this request's diff separately from the preserved prior worktree changes.
2. With separate authorization, release the backward-compatible API enhancement first. Confirm legacy cursor consumers and scoped `view=table` reads, counts, filters, order, and deletion clamping in the intended environment/realm. If rolling back the API later, roll back the Web assets first.
3. Release the matching Web assets through the existing Web Worker workflow. No migration, role update, credential rotation, binding change, bootstrap/recovery action, or Bot deployment is required.
4. Verify Owner/Admin/Supervisor/Sales Force, real/writable-demo/read-only-demo, desktop/tablet/mobile table scrolling, keyboard header controls, slow search/clear, page navigation/history, automatic lifecycle revalidation, and error retry.
5. Resolve the WebKit host dependency and complete physical Safari acceptance, including both Rupiah fields/caret behavior and the existing stock combobox.
6. Perform report-submission acceptance only under separate authorization in an appropriately isolated realm; never create production reports inadvertently during UI checks.
