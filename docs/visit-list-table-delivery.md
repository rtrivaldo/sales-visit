# Visit List table and sorting delivery

## 1. Initial findings

Verified clean `main` at `5756f067e90627cf75587f9a1c9f32251882b5b6`, matching the supplied reference. No pre-existing worktree changes were overwritten.

The Visit List used a desktop table, separate mobile cards, 25-row offset paging, a hardcoded newest-first caption, filter-only URL state, and a complete filtered Excel export. Schedule already had table scrolling, accessible sortable headers, and numbered pages. The existing Visit query already selected an authorization-scoped stock-report count; that scope must also govern sorting.

Two stale Schedule test assertions were reproduced on an untouched archive of this commit: they expected day-button count text that main no longer renders. Their exact expected counts (2 and 125) are now checked in the existing summary cards instead. Neither test was skipped, nor was its numerical correctness assertion removed; Schedule page rendering was not changed.

## 2. Completed UI improvements

Use one Visit table across desktop/tablet/mobile. Match Schedule's rounded border, header controls, contained native horizontal scrolling, spacing, theme tokens, empty states, and numbered controls. Search, filters, export, historical stock access, and pagination remain outside the scrolling wrapper. Currency/count cells have numeric alignment. A loading row replaces stale records while navigation is pending, with accessible busy/status information.

The outer page/card/scroll wrapper can shrink without causing page-level horizontal overflow. No touch-action workaround or extra UI dependency was introduced.

## 3. Shared components

- `data-table-controls.tsx`: `ResponsiveTable`, `SortableTableHead`, and configurable `NumberedPagination` (page, size, total, result count, record/navigation labels, callback, optional existing API boundary).
- `lib/page-numbers.ts`: move the existing compact page-window algorithm without changing it. `schedule-data.ts` re-exports it for existing consumers/tests.
- Schedule uses these extracted controls, retaining its columns, actions, labels, dimensions, and behavior. Visit-specific cells remain in `VisitTable`, not a generic business-data table.
- Existing `ReadPagination` and unrelated consumers are unchanged.

## 4. Preserved table structure

Column order remains exactly:

1. Outlet — name/detail link and internal outlet ID.
2. Sales Force — existing name/fallback, including personal view.
3. Waktu kunjungan — existing WIB formatter.
4. Saldo Digipos — existing Rupiah formatter/`—`.
5. Periode — numeric reporting week/month/year presentation.
6. Total Belanja — existing Rupiah formatter/`—`.
7. Kanal pelaporan — existing channel badge.
8. Laporan stok — existing count badge/`Tidak ada`.
9. Detail — existing authorized detail link, **not sortable**.

No column was removed, renamed, reordered, split, or added. Incomplete legacy periods display `—`, consistent with missing-data handling, rather than leaking the former desktop `undefined` text. No missing currency is fabricated as zero.

## 5. Sorting semantics

Shared allowlist: `outletName`, `salesForceName`, `visitedAt`, `digiposBalance`, `reportingPeriod`, `totalPurchase`, `submissionChannel`, `stockReportCount`; directions `asc|desc`.

Default/reset is **visitedAt descending**, preserving newest-first behavior. New columns start ascending; active columns toggle. Functional URL updates preserve other pending filters and reset offset. Headers use neutral/up/down Phosphor icons, real buttons, focus indicators, next-action labels, and `aria-sort`; Detail has no sort control.

- Names: SQL `NOCASE` alphabetical order.
- Timestamp: underlying timestamp order.
- Money: underlying numeric values, never formatted Rupiah strings.
- Period: numeric year, then month, then week.
- Channel: ordering by displayed labels (`Dashboard Web`, `Telegram Bot`).
- Stock count: numeric ordering of the already selected **scoped aggregate alias**, without separate count requests or an unscoped alternative.
- Missing values: last in both directions; any missing period component marks the period incomplete. Equal values use unique Visit ID ascending.

All ordering occurs in SQL over the complete authorized filtered dataset before limit/offset. The browser never downloads all Visit records to sort them.

## 6. API and contract changes

Add optional validated `sort` and `direction` to Visit reads only, for example:

```text
GET /visits?view=page&limit=25&offset=0&sort=totalPurchase&direction=desc
```

Use predefined Drizzle SQL expressions and enum-selected `asc`/`desc` functions; arbitrary expressions never enter SQL. Keep parameterized filters, existing `visitQueryScope`, reporter authorization, realm boundaries, row/count D1 batching, response shapes, and default legacy array reads. No schema/migration change.

Sort parameters are **not accepted by Excel export** or unrelated endpoints. The filter-query builder remains filter-only. The page loader explicitly adds list-only sorting/paging and passes cancellation to all requests.

## 7. Numbered pagination

Preserve 25 rows, offset API/URL state, and actual filtered totals. Number selection maps to `(page - 1) * 25`. Show active page, previous/next arrows, compact ellipsis, and exact ranges such as `Menampilkan 26–50 dari 125 kunjungan`; empty results show `0–0`.

Normalize nonaligned offsets down to a page boundary. Accept safe integer offsets from the router's numeric parsing as well as existing strings; invalid/negative/fractional/over-limit offsets are rejected to the default. Preserve the existing 100,000 API offset ceiling, bound accessible page buttons accordingly, and explain that exceptionally large results need narrower filters.

If deletion leaves the requested offset beyond the total, recover the last valid offset with a bounded corrective read. Suggestions are not fetched again during correction. An empty total needs no second Visit request. Metadata supplies the actual rendered offset; detail links use that offset so returning does not repeat recovery unnecessarily. Rapid repeated deletion fails to retry rather than looping indefinitely. Normal navigation makes one Visit-page read, plus the existing bounded suggestion reads.

## 8. Search/filter compatibility

Retain debounced search, member/outlet suggestions and exact filters, channel, stock presence, reporting week/month/year, date range, specific date, and reset. Personal view still hides only the member filter, not the Sales Force table column. No stock-history functionality was removed.

Search/filter changes reset offset; page changes preserve filters/order. Remove the hardcoded `Terbaru dahulu` caption in favor of the exact range and active header indication. Reset restores newest-first sorting.

Committed filters describe loaded records/detail links. Requested URL values feed controls so newer drafts survive slow loaders. Loading hides stale rows rather than presenting them under a new requested filter.

## 9. Excel export compatibility

Preserve complete authorized filtered export, 2,000-row limit, all 24 columns/workbook presentation, newest-first export order, text identifiers, download validation, filename/revocation handling, concurrency prevention, and success/error/empty feedback.

Neither offset/limit/view nor list sorting reaches `/visits/export.xlsx`. Export is temporarily disabled while list navigation is pending to prevent exporting a different committed filter than the visible pending controls. Matching active table ordering in Excel is deliberately **not** implemented; it is a separate optional enhancement.

Native D1 tests parse the real workbook, verify unchanged headers, all filtered rows (not the page), and original newest-first ordering. Existing export/format/limit/authorization tests remain intact.

## 10. Authorization, navigation, and realms

Use existing role/realm query restrictions before sorting/paging/counts. Supervisor stays team-scoped; Sales Force stays own-record scoped; stock counts exclude unauthorized reporters. Demo reads/exports and read-only behavior remain unchanged. No authentication, Owner recovery, Bot, reporting eligibility, atomic Visit/Stock, idempotency, or database rule changed.

Pass route abort signals, reject aborted or changed-scope loader completions, include account scope in loader dependencies, and suppress cached rows when their scope differs from the current account/realm/role/writability. Detail API requests still receive only detail parameters, not list sorts. List/detail/back/breadcrumb URLs preserve sorting and all existing filters; breadcrumb validation also handles numeric router offsets correctly.

## 11. Modified files

| File                                                         | Purpose                                                                          |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| `packages/contracts/src/visit-list.ts`                       | Sort schema/types, existing page/offset constants                                |
| `packages/contracts/src/index.ts`                            | Additive exports                                                                 |
| `packages/contracts/tests/visit-list.test.mjs`               | Allowlist/default/validation regressions                                         |
| `apps/api/src/visit-reads.ts`                                | Visit-only validation and server order expressions                               |
| `apps/api/tests/visit-list-sort.test.mjs`                    | Native D1 global sorting/scoping/filter/export tests                             |
| `apps/web/src/components/data-table-controls.tsx`            | Shared responsive/header/pagination controls                                     |
| `apps/web/src/lib/page-numbers.ts`                           | Shared unchanged page-window utility                                             |
| `apps/web/src/features/visits/components/schedule-table.tsx` | Consume extracted controls without changing business cells/actions               |
| `apps/web/src/features/visits/lib/schedule-data.ts`          | Preserve page-number export compatibility                                        |
| `apps/web/src/features/visits/components/visit-table.tsx`    | Preserved nine-column responsive Visit table                                     |
| `apps/web/src/features/visits/lib/filter-visits.ts`          | Sorting URL defaults/validation and safe numeric offset handling                 |
| `apps/web/src/features/visits/lib/visit-reads.ts`            | Filter-only export separation, sorted/cancellable/scoped reads, offset recovery  |
| `apps/web/src/features/visits/pages/visits-page.tsx`         | Compose table/controls while retaining filters/export/history                    |
| `apps/web/src/router.tsx`                                    | Visit loader cancellation/account key                                            |
| `apps/web/src/app/components/dashboard-breadcrumbs.tsx`      | Preserve validated Visit return state                                            |
| `apps/web/tests/operational-ui.test.mjs`                     | List UI/state/loading/loader tests and exact current Schedule summary assertions |
| `apps/web/tests/sales-workflow.test.mjs`                     | Pagination fixtures and strengthened export-sort exclusion checks                |
| `docs/visit-list-table-delivery.md`                          | This report                                                                      |

## 12. Test results

All required commands passed in the Linux verification copy using Node 24.16.0 / pnpm 10.30.1:

| Command                                               | Final result                                     |
| ----------------------------------------------------- | ------------------------------------------------ |
| `pnpm typecheck`                                      | PASS                                             |
| `pnpm lint`                                           | PASS, no diagnostics                             |
| `pnpm format:check`                                   | PASS                                             |
| `pnpm --filter @sales-visit/web test`                 | PASS, 66 tests                                   |
| `pnpm --filter @sales-visit/api test`                 | PASS, 278 tests                                  |
| `pnpm -r --workspace-concurrency=1 --if-present test` | PASS: contracts 32, Web 66, database 27, API 278 |
| `pnpm test:deployment`                                | PASS, 234 tests                                  |
| `git diff --check`                                    | PASS                                             |
| `pnpm build:web:dev`                                  | PASS                                             |
| Hono CLI local health/auth/export smoke               | PASS, 3/3                                        |

**637 distinct automated tests passed**, zero final failures/cancellations/skips/todos. Explicit Web/API reruns are not counted twice.

**40 final built-app browser scenarios passed:** Visit List and Schedule, each in Edge `158.0.4370.61` and WebKit `27.2`, each across ten role/viewport combinations (1366×900, 390×900, and selected 768×900 tablet cases). Light/dark screenshots were reviewed. Unlike the historical Schedule delivery environment, WebKit is usable in this session; these are real engine checks, not a physical iOS claim.

The first full API attempt had 277/278 passing and a local Miniflare/Workerd `UND_ERR_SOCKET` (`other side closed`) in unchanged `demo-maintenance.test.mjs`, not a sorting assertion or remote failure. The unchanged rehearsal passed alone; the exact full API command and subsequent full workspace command then passed. No assertion, timeout, or test selection in the required suites was weakened. No final local Wrangler timeout occurred. The initial failure log is retained separately.

Logs: `$HOME/.cache/sales-refactor/visit-list-*.log`, including `visit-list-api-first.log` and the isolated baseline reproduction. Browser scripts/results/fictional screenshots: `E:/tmp/sales-visit-ui-browser/visit-list-*`, outside the repository. No dependency manifest or lockfile change.

Native D1 coverage compares globally expected rows against the first two pages for **all eight fields, both directions, all four roles**. It includes missing/numeric/period/count ordering, equal-value stability, authorized/foreign reporter counts, combined filters, literal/invalid sorts, legacy reads, real/demo collisions, and complete unchanged workbook export.

UI regressions cover exact columns/cells across roles/realms, containment, loading/scope suppression, toggles/reset, filters/detail state, numbered ranges/boundaries, slow search, offset recovery, cancellation, and export parameter separation. Existing Schedule, stock combobox, currency, and Dashboard-first checks remain.

Built-app browser checks use fictional intercepted API fixtures, block unknown external requests and every POST, and run outside the repository. SQL/authorization claims come from native D1, not mocked browser responses. Visit List checks cover columns, table scrolling, sorts, pages, global search/reset, detail/back, export parameters/download, slow response cancellation, lifecycle deletion recovery, and error retry. Schedule checks also exercise existing stock and both currency inputs, including million formatting and middle-caret insertion. No real account, production report, or remote database is used.

## 13. Limitations

- Physical iPhone/iPad Safari remains unavailable. Desktop WebKit/mobile emulation is not physical virtual-keyboard or iOS touch/momentum verification.
- SQLite retains existing ASCII `NOCASE` semantics, not ICU/accent folding.
- Existing 100,000-offset and 2,000-export limits remain. Deletion correction can need a second bounded read; no cross-request snapshot is promised across page changes.
- Export intentionally retains its own newest-first order, not the active table sort.
- Initial WebKit probing used an insufficient 30-second harness deadline and stopped after six completed scenarios; the full rerun uses an adequate deadline with unchanged assertions. Report only complete runs as passed.
- Existing nonblocking build chunk-size and Wrangler Node-types advisories are not dependency/configuration changes. Any final local Wrangler timeout must be reported rather than hidden or bypassed.

## 14. Recommended deployment

Requires **both API and Web Worker releases**, not Web-only: release backward-compatible API sorting first, then matching Web assets after separate authorization. No migration, binding/resource update, authentication/Owner recovery action, Bot release, credential rotation, or remote maintenance is required.

Verify role/realm scopes, all filters/sorts, numbered pages, detail/back, export, and shared Schedule controls in the intended environment. Complete physical Safari acceptance before production sign-off. Roll back Web assets before rolling back the API if necessary. No deployment, commit, push, or remote modification was executed.
