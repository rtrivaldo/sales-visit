# Outlet Directory and monitoring dashboard delivery

## 1. Baseline and implementation summary

Inspected clean `main` at `1e7c1c9552e51eedc52e71326f6e8a98d2c19eae`. The requested historical reference is also the current local HEAD. Current files, contracts, schema relationships/indexes, navigation, query validation and tests—not earlier delivery assumptions—were used as the source of truth.

| Before                                                          | After                                                                                                               | Reason                                                                        |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Two-column Outlet directory                                     | Eight-column operational directory, seven for Sales Force, without metric cards                                     | Useful scoped context without turning the directory into a dashboard          |
| Long vertical detail with eagerly loaded visits and stock items | Four URL-backed tabs, SQL overview, recurring schedules, reusable Visit table and lazy expandable stock history     | Faster initial reads and independent navigation/filter state                  |
| Standalone Stock Reports list/navigation destination            | Outlet-specific stock history; legacy URLs safely redirect or retain an authorized single-report compatibility view | Retire the list without deleting reports or widening Supervisor Outlet access |

Existing Card, Table, sortable headers, numbered pagination, debounced search, input/filter controls, badges, currency/time formatters, operational states, management dialogs and stock components are reused. A small Tabs wrapper uses the already-installed Base UI package; no dependency or lockfile was added. No chart library exists in the current app: the bounded purchase visualization uses a small accessible SVG with a complete data-table alternative, rather than adding a chart dependency or misusing the existing visit-count visualization for unknown monetary values.

## 2. Files changed

### Backend and shared packages

- `apps/api/src/outlet-monitoring.ts` — parameterized opt-in reads, scopes, aggregation, periods, sorting and bounded pages.
- `apps/api/src/catalog-reads.ts` — dispatch opt-in monitoring detail.
- `apps/api/src/index.ts` — dispatch opt-in directory.
- `apps/api/src/visit-reads.ts` — strict allowlists/duplicate rejection for the new read views; existing Visit behavior preserved.
- `apps/api/src/web-schedule-table.ts` — export the existing completion predicate for reuse; no completion behavior change.
- `packages/contracts/src/outlet-monitoring.ts` — typed schemas and responses.
- `packages/contracts/src/index.ts` — export those contracts.
- `packages/db/src/index.ts` — export the existing Drizzle SQLite SQL compiler, used to produce bound D1 statements; no schema or storage change.

### Frontend

- `apps/web/src/features/outlets/lib/outlet-data.ts` — typed URL state, legacy offset normalization, parallel/lazy loads, cancellation, scoped responses and bounded deletion recovery.
- `apps/web/src/features/outlets/pages/outlets-page.tsx` — focused directory redesign.
- `apps/web/src/features/outlets/pages/outlet-detail-page.tsx` — identity/actions and four tabs.
- `apps/web/src/features/outlets/management/delete-dialog.tsx` — bound the existing reason text and avoid a stretched destructive button; confirmation/protections unchanged.
- `apps/web/src/features/outlets/components/outlet-controls.tsx` — authorized member suggestions and WIB period selection.
- `apps/web/src/features/outlets/components/outlet-overview.tsx` — metrics, latest activity and bounded accessible purchase trend.
- `apps/web/src/features/outlets/components/outlet-stock-row.tsx` — lazy, keyboard-operable report expansion and product table.
- `apps/web/src/components/ui/tabs.tsx` — existing Base UI primitive styled with semantic tokens.
- `apps/web/src/features/visits/components/visit-table.tsx` — optional outlet context omits the repeated Outlet column; default Visit List remains nine columns.
- `apps/web/src/features/visits/components/filter-select.tsx` — optional explicit-only choices; existing callers retain their default all option.
- `apps/web/src/features/visits/pages/visit-detail-page.tsx` — validated return context to outlet history; missing business ID no longer falls back to a primary key.
- `apps/web/src/features/stock-reports/pages/report-compatibility-page.tsx` — authorized single-report fallback, not a list or navigation destination.
- `apps/web/src/features/stock-reports/components/stock-report-card.tsx` — missing business ID displays an em dash, not the internal outlet key.
- `apps/web/src/features/directory/directory-data.ts` — retire the unused global Stock Reports loader branch; stale callers cannot issue a standalone list request.
- `apps/web/src/router.tsx` — new URL state/loaders and safe legacy redirects.
- `apps/web/src/app/components/navigation.ts` — remove only the standalone Stock Reports item, preserving remaining order.
- `apps/web/src/app/components/dashboard-breadcrumbs.tsx` — preserve directory return filters.
- `apps/web/src/features/auth/pages/workspace-page.tsx` — unlinked recent-report links use authorized report compatibility handling.

### Removed, tests and report

- **Removed:** `apps/web/src/features/stock-reports/pages/stock-reports-page.tsx`, after inspecting references.
- `apps/api/tests/outlet-monitoring.test.mjs` — actual migrated dual-D1 authorization/SQL regression suite.
- `apps/api/tests/sales-force-management.test.mjs` — correct an exposed pre-existing actor-order assumption in one concurrency test; retain one-commit assertions and add winner receipt/loser denial checks, without production changes.
- `packages/contracts/tests/outlet-monitoring.test.mjs` — query defaults, bounds and invalid inputs.
- `apps/web/tests/operational-ui.test.mjs` — updated old API/page expectations and added dashboard, lazy fetch, context, zero/unknown, expansion and navigation regressions.
- `docs/outlet-monitoring-redesign.md` — this report.

No unrelated dirty changes existed initially. Schema, migrations, bindings, secrets, identity/recovery code, `read-scope.ts`, report submission contracts, optional combined stock entry, product Combobox, idempotency and Bot code are preserved.

## 3. Outlet Directory

Title and role descriptions follow the requested copy. Administrator creation and mutation feedback remain in the header area. No summary/statistic cards were added: the single table container includes a filtered result count, controls and rows.

Columns: Nama Outlet, ID Outlet, No. RS, distinct scheduled Sales Force count (hidden for Sales Force), all-time Total Kunjungan, latest authorized visit, monthly Status Kunjungan, and Lihat Detail. Business IDs/No. RS remain strings with leading zeros. Missing/empty values display as missing; internal outlet IDs are retained only for keys, search compatibility, relationships and routing, never substituted as business IDs in operational cells.

Search is debounced and includes name, business ID, No. RS and legacy internal-ID matching. Clear/reset cancel draft behavior consistently with Schedule. Member suggestions come from the scoped Sales Force endpoint; the first 100 are suggestions, and another authorized ID can be entered. Visit status, scheduling status and WIB month/year are server filters. The Sales Force filter selects outlets with an authorized schedule, Visit or report for that member; displayed aggregates remain the entire authorized operational scope, explicitly explained on screen. **Total Kunjungan always means all-time**, not the selected status month or current page.

Every data header sorts on the server before 25-row pagination. Name sorting uses SQLite NOCASE; aggregate counts are numeric, timestamps chronological, identifiers use the existing prefix/trailing-digit approach without integer casts, missing identifiers/timestamps are last, and internal ID is the stable final tie-breaker. The shared pager provides arrows, pages, ellipses, active state and filtered ranges. Search/filter/sort changes reset only directory pagination. URL state, browser history, detail back links and breadcrumbs preserve directory context. Existing offset URLs normalize to numbered pages.

## 4. API and SQL strategy

New opt-in responses:

- `GET /outlets?view=directory` → `OutletDirectoryPage`, enriched items, authoritative clamped page, filtered total and period label.
- `GET /outlets/:id?view=monitoring&tab=overview|schedules|visits|stock` → identity plus only the selected monitoring data. `tab=visits` supplies strictly authorized identity; history reuses the existing Visit endpoint.

Existing lightweight `/outlets`, `/outlets?view=page`, legacy identity fields, Visit reads, stock reads and write endpoints retain their compatibility contracts. Lightweight forms/Comboboxes do not pay for aggregate queries or receive large dashboard payloads. New views have validated allowlists, bounded pages, date validation and duplicate/unknown-parameter rejection.

The shared SQL base resolves visible outlets through unchanged realm predicates and `outletDirectoryScope()`. New operational views additionally require Sales Force's own schedule/Visit/report relationship; each related record is filtered through `operationalScope()` before counts, maxima, sums, snapshots or charts. Search on identity is pushed into visible candidates before relation aggregation. COUNT/DISTINCT/MAX/grouped queries run directly in D1. Directory rows and totals share identical scoped/filter CTEs. There are no per-row HTTP queries or full-dataset browser downloads.

Dashboard identity and tab statements share a D1 batch and the same scoped base. Native tests capture the actual compiled directory/overview statements and run `EXPLAIN QUERY PLAN` with their real bound fixture parameters, confirming existing indexes are used. No new index or migration was found necessary. This is representative plan evidence, not a production-load latency benchmark.

## 5. Outlet Detail: metrics and period semantics

The header shows name/icon, labeled business ID and No. RS, saved directory return link and existing administrator-only edit/delete controls. Referential checks, confirmation, feedback and read-only Demo restrictions remain in existing management components.

Tabs are Ringkasan, Jadwal Kunjungan, Riwayat Kunjungan and Riwayat Stok. Base UI provides roving focus and manual keyboard activation; mobile tab navigation scrolls horizontally within its container. Selected tab and independent history states live in URL search parameters.

### Ringkasan

Default period is the current calendar month in WIB; previous/custom month/year and all-time are supported. Period boundaries are inclusive start/exclusive next-month start, consistently used for metrics and trend queries.

- Total Kunjungan counts actual authorized Visits in the selected period.
- Total Belanja is the sum of **recorded** purchase values, not verified revenue. Missing amounts do not become zero; explicit zero is known data.
- Rata-rata Belanja divides only across Visits with recorded purchase values. Fractional averages use a separate two-decimal formatter, preserving the strict integer input formatter elsewhere.
- Jumlah Laporan Stok counts reports in the selected period, including authorized standalone history, not product items.
- Saldo Digipos Terakhir is the latest authorized **all-time Visit snapshot**, not a period sum or current balance. Missing balance on that Visit remains unavailable; it never falls back to an older report.

Known/missing purchase counts explain completeness. Aggregates beyond JavaScript's safe exact-integer range are flagged and not presented as exact monetary totals or inferred averages. SQL uses floating aggregation to avoid SQLite integer-sum overflow, then applies the explicit safe-range guard.

Latest CVM/Voice/Digital and reporter/time come from that same deterministic authorized latest Visit, preserving null/false/true. Information includes current authorized scheduled-member count and recurring weekdays. Identity is not repeatedly printed in every history row.

Monthly charts aggregate actual Visits by WIB date. All-time metrics still use all history, while the graph is explicitly bounded to the latest 24 calendar months. Missing-purchase buckets are unknown, not zero; zero is separately marked; absent buckets are not fabricated. The responsive themed SVG has readable HTML axis labels that do not shrink with SVG scaling, accessible labels and an expandable complete data table with Indonesian currency/date labels and completeness counts. Current recurring assignments are never used to infer historical performance.

### Jadwal Kunjungan

Seven-day recurring overview and table show current authorized Sales Force, ID, weekday, applicable current-week date, completion and authorized report link. Completion reuses the existing same-SF/outlet/date predicate, WIB clock and Monday–Sunday semantics, with deterministic latest-Visit ranking. Duplicate Visits do not multiply completed assignments; future days are not classified overdue. Sorting/pagination are server-side; no schedule editing was invented.

### Riwayat Kunjungan

Reuses the existing Visit API and table's new outlet-context option: eight columns without repeating Outlet name/ID. Existing timestamp, balance, recorded reporting period, purchase, channel and scoped stock counts remain. Date range, recorded month/year, authorized Sales Force, channel and stock filters are distinct from the overview period. Seven meaningful sort fields, newest-first default, numbered pages and bounded deletion recovery remain server-first. Visit Detail can return to validated outlet tab/filter/page context.

### Riwayat Stok

Compact native expandable report rows show time, reporter, distinct product count, channel and linked/standalone status. Linked-but-inaccessible Visits are explicitly distinguished and their IDs are redacted from the new summary response. Filters use reported timestamp, authorized reporter and actual association; pages contain 25 report summaries, without items. Products are fetched from the existing authorized single-report API only when expanded. Zero quantities remain zero; unavailable quantities are not replaced with zero. No inventory totals across reports are fabricated.

## 6. Lazy loading, cache and compatibility

Primary detail loads run concurrently: strict identity/active monitoring tab, management metadata only for administrators, Visit history only on its tab, and member suggestions only when needed for history filters. No initial stock-item or inactive-history request remains. Expansions are individually abortable. Router signals, account/role/realm/generation checks and both page render guards prevent old-account rows, snapshots or charts from rendering after a switch. Stock expansions are keyed by account scope and report ID.

Visit, stock and schedule pages/filters are independent. Changing one history's controls does not reset the others. Legacy visit/report offsets normalize to the appropriate new tab/page. The established 100,000-offset/4,001-page bound remains; counts/metrics still cover the complete authorized dataset. Rendered graph size is bounded independently of history counts.

## 7. Standalone Stock Reports retirement and historical access

The standalone component, list renderer, navigation item and obsolete generic-directory stock loader were removed. Desktop/mobile/collapsed/Demo menus use the same cleaned configuration; remaining order and unrelated entries are unchanged. Visit entry still optionally reports stock atomically, and `/stock-reports/new` retains its existing redirect to combined Visit entry rather than becoming a separate creation flow.

Compatibility:

- `/stock-reports` → Daftar Outlet; no list is rendered or requested.
- `/stock-reports?outletId=...` → the outlet's Stock tab only after **strict monitoring identity authorization**, otherwise a generic directory destination without the unauthorized ID.
- Legacy `/directory?kind=stock-reports` preserves an outlet context when supplied and passes through that safe compatibility handling.
- `/stock-reports/:reportId` first authorizes the report, then checks strict outlet access. Accessible outlets redirect to their Stock tab. A report whose outlet is not directory-accessible remains readable as an authenticated **single-report compatibility view**, not a replacement list/nav destination. Unauthorized reports still return not-found.
- Workspace links to unlinked recent reports use the authorized report path. Shared report components remain in Visit Detail and other consumers.

**Known policy limitation:** a Supervisor's authorized stock-only report does not grant Outlet Directory access. The compatibility view and existing authorized API/Bot reads retain access without weakening `outletDirectoryScope()`. Without a known report link, such older reports are not newly enumerable in the Web directory; that is an explicit discovery limitation, not deletion. If full discovery is needed, a safe separately approved solution is a reporter-scoped lookup within an existing monitoring surface, or an administrator-provided export of authorized deep links—not granting access to unvisited outlets or restoring the retired standalone list.

No stock report/item/product/Visit/relationship was deleted or rewritten. Native tests retain exact report/item counts and pass foreign-key checks. Existing stock APIs, optional input, product Combobox, quantity rules, idempotency and Telegram behavior are unchanged.

## 8. Security and realm isolation

Owner/Admin new views cover their authorized realm. Supervisor uses current database assignments for every aggregate, snapshot, schedule, history and trend; shared outlets cannot expose another team's records. No client Supervisor ID grants scope. Sales Force new directory/dashboard reads require an own schedule/Visit/report relationship and only own operational records. Existing lightweight catalog contracts remain compatibility reference APIs and are not used as an authorization shortcut for redirects.

Strict monitoring identity, data and chart reads return generic Outlet-not-found when inaccessible. Generic Visit/report endpoints retain their existing independent operational record authorization. Disabled, anonymous, missing-Demo-binding and invalid-query cases fail closed. All data uses the authenticated resolved D1 database; existing metadata checks and legacy provenance predicates remain. No Demo-to-Real fallback or cross-database aggregation was added.

## 9. Validation

Verification uses Node 24.16.0 / pnpm 10.30.1 in the Linux verification copy. Final command results:

| Command/check                                              | Result                                                             |
| ---------------------------------------------------------- | ------------------------------------------------------------------ |
| `pnpm typecheck`                                           | PASS                                                               |
| `pnpm lint`                                                | PASS with five pre-existing warnings in unchanged files; no errors |
| `pnpm format:check`                                        | PASS                                                               |
| `pnpm -r --workspace-concurrency=1 --if-present test`      | PASS: contracts 33, Web 78, database 27, API 312                   |
| `pnpm test:deployment`                                     | PASS: 234 tests                                                    |
| `git diff --check`                                         | PASS                                                               |
| `pnpm build:web:dev`                                       | PASS                                                               |
| Hono CLI bounded local health/new read authorization smoke | PASS: 5/5                                                          |

**684 distinct automated tests passed**, zero final failures/cancellations/skips/todos. Focused/standalone reruns are not double-counted. No local Wrangler timeout occurred in the final run. The lint warnings concern `schedule-monitoring.tsx`, `supervisor-outlets.test.mjs` and `outlet-management.test.mjs`; their tracked content is unchanged by this request.

Commands were inspected: Node suites use disposable migrated D1/SQLite databases; Wrangler rehearsals are local, injected fakes or synthetic loopback APIs, not remote infrastructure operations.

Native D1 coverage includes 63 directory outlets, >25 rows, all seven sorts in both directions across pages, exact totals, leading identifiers, missing metadata, monthly/WIB boundaries, null/zero/average behavior, unsafe aggregates, duplicate schedule completions, unavailable associated Visits, lazy report summaries, current assignment changes, all roles, disabled/anonymous actors, Real/Demo collisions, missing Demo binding and intact historical rows. Frontend tests cover four tabs, active-only requests, independent URL state, saved returns, scoped stale/cancelled bodies, hidden internal IDs, no directory metrics and lazy zero-quantity expansion. Old page-only expectations were updated while shared reporting and atomic submission regressions remain enabled.

Browser evidence: fictional APIs are intercepted; every POST and unknown external request is blocked. Actual SQL authorization is established separately on native D1. Three-engine tests exercise all roles, real/read-only Demo, desktop/tablet/mobile viewports, light/dark, directory controls/sorting/paging, saved navigation/back-forward, all tabs, period selection, fractional averages, chart, schedule/Visit pages, stock expansion, old URLs, report-only fallback, sidebar cleanup, focus/arrow/wheel scrolling, Chromium emulated touch, and no page-level horizontal overflow. **30/30 built-app journeys passed**: ten role/viewport cases each in Chromium/Edge `158.0.4370.61`, Firefox `159.0` and WebKit `27.2`; 1366×900 and 390×900 for every role, plus 768×900 Admin/Sales Force cases. Mobile cases use read-only Demo/dark mode; desktop/tablet cases use real/light mode. Screenshots were reviewed. This includes search-empty state and a recoverable fixture 503/retry, with no timeout increases.

An earlier complete run passed, but two subsequent full runs exposed a pre-existing race in the unchanged Sales Force master test: after two authorized admins raced, it queried the operation receipt as the first admin even when the second won. The isolated unchanged file passed, confirming order sensitivity; receipt code explicitly scopes outcomes to the committing actor. The final test now derives the winner from the existing `[201,409]` responses, keeps exactly one audit, verifies only the winning target exists, requires a committed receipt for the winner and 403 for the loser. No production authorization, timeout, concurrency or test-selection setting changed. The failing full logs and unchanged isolated replay are retained as `outlet-dashboard-workspace-race.log` and `outlet-dashboard-master-replay.log`.

The initial additional average-format test assumed a mandatory trailing zero; it was corrected to assert the exact intended localized value with up to two decimals. The browser harness was corrected to test scrolling only when overflow exists and to wait for committed loader data, not just an updated URL. No production assertion/timeout was weakened or test disabled to achieve passing results.

Logs: `$HOME/.cache/sales-refactor/outlet-dashboard-*.log`; external browser harness/results/screenshots: `E:/tmp/sales-visit-ui-browser/outlet-dashboard-*` and `outlet-overview-*`.

## 10. Remaining limitations and release

- No physical iOS/Android, physical trackpad or branded Google Chrome run is claimed. Chromium/Edge, Firefox and WebKit are real engine checks; mobile viewport/touch emulation is not physical-device acceptance.
- SQLite NOCASE is not ICU/accent-insensitive; identifier natural ordering covers prefix/trailing digits, not arbitrary multi-run collation. These match established table conventions.
- Authorized member suggestions are capped at 100; another authorized ID can be entered. Page bounds and 24-month chart rendering are explicit limits, not totals derived from loaded pages.
- Previously delivered data is a snapshot until existing navigation/mutation/lifecycle invalidation; no new polling/push was introduced. Separate HTTP reads are not a cross-request snapshot transaction.
- Existing lint warnings in unchanged files and nonblocking bundle/toolchain advisories are documented, not suppressed or cleaned up outside scope.

**Database migration: not required.** No schema, historical migration, index, binding, secret, realm metadata or operational assignment change is needed. No Bot deployment is required.

Under separate authorization, deploy the backward-compatible API Worker first. Verify strict new views, legacy lightweight reads, scope/filter totals and preserved reporting in both intended realms. Then deploy matching Web assets and check four tabs, history access, safe old URLs and stock-entry preservation. Older Web continues using unchanged lightweight APIs; new Web requires the API supporting these opt-in views, so API-first is necessary. Roll back Web before removing API view support.

No commit, push, deployment, remote migration or remote database operation was performed.
