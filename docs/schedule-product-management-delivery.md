# Delegated schedule and product management

## Scope and repository state

Implemented on local `main` at `e9e54218314a4a94b8f84cc549aea66f12f133ff` (also the inspected local main/reference). The initial worktree was clean. Changes remain uncommitted. No fetch, commit, push, remote query/migration, deployment, database provisioning, binding change, secret change or Owner recovery was performed. The later interrupted session was inspected: no test/migration process remained running.

This delivery supersedes the earlier “Telegram-only schedule management” limitation. It does not supersede Supervisor Outlet Directory restrictions or restore the retired standalone Stock Reports list.

## Delivered UI

- **Jadwal Kunjungan** remains the single schedule/outlet-assignment destination. Owner/Admin manage realm-authorized schedules; Supervisors manage their currently assigned Sales Force; Sales Force retain their personal read/report workflow.
- **Atur Jadwal** selects one Sales Force, up to 25 individually chosen outlets and ISO weekdays 1–7. Searchable, cursor-paged selectors do not preload the full catalog/team. Current-page selection is explicitly limited to that page; choices persist across searches/pages. Existing weekdays are visible for the selected member.
- Advisory preview distinguishes new assignments from existing combinations. Save revalidates everything, reports actual created/existing counts and prevents concurrent UI submissions. Maximum **100 outlet × weekday combinations per transaction**. Larger work must be deliberately split; independent requests are **not** one atomic operation.
- Compact row menus provide edit and confirmed single-row deletion. Moving to another Sales Force requires explicit UI confirmation; backend source/destination authorization does not depend on that checkbox. Deletion states that historical Visits/Stock Reports are retained. Bulk deletion is deliberately not offered.
- **Distribusi Beban Mingguan** provides a paginated Monday–Sunday matrix, zero-schedule members, per-member weekly totals and weekday totals across all matching authorized members/pages. Search is by member name/ID. Cells drill into the exact member/day in the existing list. Counts are recurring targets, not completed Visits, lateness, productivity or a fabricated overload KPI. Global monitoring cards retain their existing unfiltered authorized semantics.
- **Daftar Produk** reuses `/directory?kind=products` and its existing sidebar entry. Owner/Admin get search, status filtering, stable sorting, numbered 25-row pages, create, rename and confirmed deactivate/reactivate. Other roles retain the lightweight active-product reference view. No second product menu or invented business-code/price/category/unit fields.
- Read-only Demo hides mutation controls and rejects writes server-side. Account-tagged loaders, cancellation, pending rendering and submission guards suppress cached data under another account/realm.
- Existing semantic themes, shared native horizontally scrollable tables/hidden horizontal scrollbar utility, focus access, responsive dialogs and Base UI/Phosphor components are reused. No dependencies were added. Rupiah and combined reporting validation were not relaxed.

## HTTP contracts

All new routes require a live Bearer Web session. They resolve the business D1 from the authenticated realm, never from request JSON. Bodies are strict shared Zod contracts; unknown actor/role/realm/internal product-ID fields are rejected. Request bodies are bounded to 32 KiB. Unknown/duplicate query keys and unapproved sort values are rejected.

| Method/path                                                | Contract / result                                                                                                                                                                                            |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /schedule-management/sales-force?q=&after=`           | Cursor page, 25 members plus `next`; minimal ID/name/current supervisor name within live scope.                                                                                                              |
| `GET /schedule-management/outlets?q=&after=&salesForceId=` | Cursor page, 25 realm master outlets; internal selector value, name, business ID, No. RS and existing weekdays for the authorized selected member only. No visit/stock/balance/performance information.      |
| `GET /schedule-management/workload?q=&page=`               | 25 member rows, seven counts and weekly total per row; full matching authorized weekday/weekly totals; authoritative page clamp.                                                                             |
| `POST /schedule-management/preview`                        | `{requestId,salesForceId,outletIds,weekdays}` → `{requested,existing,created}`. Advisory, not a reservation or transaction with Save.                                                                        |
| `POST /schedule-management/bulk`                           | Same bounded input; duplicate combinations are preserved/skipped, not duplicated.                                                                                                                            |
| `PATCH /schedule-management/:id`                           | `{requestId,expected:{salesForceId,outletId,weekday,updatedAt},salesForceId,outletId,weekday}`. Original and destination scope plus exact stored snapshot checked atomically. Internal schedule ID retained. |
| `DELETE /schedule-management/:id`                          | `{requestId,expected:{salesForceId,outletId,weekday,updatedAt}}`; original scope and snapshot required.                                                                                                      |
| `GET /admin/products?q=&status=all                         | active                                                                                                                                                                                                       | inactive&sort=name | active | updatedAt&direction=asc | desc&page=` | Owner/Admin-only management page; ID/name/active/nullable update time/revision, total and clamped page. |
| `POST /admin/products`                                     | `{requestId,name}`; server constructs a new internal `product:<request UUID>` identifier. It is not a user-editable business code.                                                                           |
| `PATCH /admin/products/:id`                                | `{requestId,name,expectedRevision}`; ID and historical foreign keys retained.                                                                                                                                |
| `PATCH /admin/products/:id/status`                         | `{requestId,active,expectedRevision}`; no destructive product-delete endpoint.                                                                                                                               |

`requestId` is a UUID operation nonce, not a credential. Mutation responses are `{requestId,changed,existing,replayed}`. Identical actor/realm/payload retries return the original audited result; reusing a nonce for another payload yields a conflict. Replays still require current session, role and applicable team scope. Edits use monotonically increasing schedule `updatedAt`; product edits/status use integer revisions. Stale snapshots/duplicates/unavailable selections return a generic conflict; revoked authority returns forbidden, initial missing/expired authentication unauthorized, invalid input bad request, oversized bodies payload-too-large. Unknown database/audit failure remains the existing sanitized service-unavailable response.

`GET /products` and `GET /products?view=page` retain their lightweight response shapes but now select **active products only**. Historical report joins do not filter by active status. Legacy schedule/list/Bot response shapes remain intact. PATCH preflights are enabled only on the two management route families, DELETE only on schedules; legacy `/visits` method denials remain intact.

## Security, persistence and audits

`apps/api/src/operational-management.ts` uses parameterized SQLite compilation and the existing live operational/realm predicates. Supervisor scope is the current `sales_force_supervisors` relation, including submission-time reassignment changes. Catalog membership does not grant reporting identity or activate a disabled account.

The decisive write is a **guarded receipt INSERT** in a serialized D1 batch. Its SQL rechecks the current session hash/user/expiry/revocation/demo mode, active account, actual current role, Real Telegram proof or eligible Demo persona, current database marker/read-only configuration, current member scope and all selected outlet references. Source and destination checks plus compare-and-set are in that statement, not merely in the browser or an earlier preview.

The receipt's SQLite trigger sets a transaction-local write context, applies the bounded mutation and creates immutable snapshots through entity triggers, then clears the context. A constraint or audit error rolls back receipt, context, every affected assignment/product and every audit. Native tests deliberately fail a later outlet's audit after earlier candidates could have been inserted. No standalone second-transaction “audit afterwards” guarantee is claimed. A later read used to classify a denied response is not the authorization boundary.

The existing unique `(sales_force_id,outlet_id,weekday)` index remains authoritative. Canonicalized arrays, durable actor/realm-bound receipts and uniqueness prevent duplicate retries and overlapping concurrent batches. Genuine no-op/existing combinations do not fabricate change audits. Schedule IDs and historical Visit/report IDs/items/quantities are not rewritten.

`visit_schedule_audit` and `product_master_audit` retain actor ID/current role, action, immutable before/after JSON, target IDs, server timestamp and correlation batch ID. Schedule snapshots include both relationship IDs, weekday, timestamps and realm flag; product snapshots include name/status/revision/timestamps. Product status actions distinguish deactivate/reactivate. No credentials, session hashes or raw Telegram tokens enter these audits. They remain after ordinary schedule deletion and do not cascade with business records. Audit viewing is database/operator tooling, not a new broad UI endpoint.

Existing Telegram schedule creation is instrumented with the same atomic write context/snapshot mechanism while retaining its existing Admin/Owner authorization and duplicate response behavior. Seed/controlled maintenance is not fabricated as historical user activity.

### Directory versus assignment selection

The scheduling outlet selector is a separate, minimal realm-catalog capability, explicitly permitted for planning never-visited outlets. It does not reuse or weaken the visit-based Supervisor directory policy. Native tests create a schedule for a never-visited master outlet and still receive an empty Supervisor directory and generic monitoring-detail 404. Operational histories remain separately scoped. No new unscoped statistics or history selector was introduced.

### Active products and dormant drafts

- Web reference/combobox reads and Bot product selection use active-only queries. Name edits/new records become available through normal runtime reads, without reseeding or redeployment.
- Bot selection is now cursor-paged (25, not a hidden first-100 ceiling). During stock entry, `/cariproduk NAMA` searches the full active catalog and `/produklanjut` advances. Existing `ID JUMLAH`, `Selesai`, confirmation and cancellation semantics remain available. Search/pages preserve selected quantities.
- Shared Visit/Stock operations check active products before submission **and inside every guarded atomic persistence statement**. A product deactivated between validation and the batch prevents both Visit and optional Stock persistence. An already committed idempotent retry remains a truthful replay even if a product was later deactivated.
- A database BEFORE INSERT guard also blocks inactive products in new stock items, including old-compatible writers during rollout. Existing items are untouched. Controlled maintenance can restore historical inactive rows.
- Web rejection clears only the frozen submission nonce, preserves answers/product quantities and gives specific replacement guidance; active selector reads refresh. Bot recoveries are pinned to draft/session/revision and require **no committed Visit** before returning to stock entry. Only inactive choices are removed; active quantities and unrelated Visit answers remain. The same behavior is tested for Real, writable Demo and read-only simulation. A concurrently committed Visit is never reset or resubmitted with changed payload.

## Migration and maintenance compatibility

**New forward-only migration:** `packages/db/migrations/0024_delegated_planning_products.sql`, matching `meta/0024_snapshot.json`, journal and Drizzle schema. No historical migration changed.

- Add `products.active` (default 1), nullable `updated_at` (no invented historical edit time), `revision` (default 0), with status/revision checks. Additive ALTERs, not product-table reconstruction or primary-key replacement.
- Add `operational_mutation_receipts`, `operational_write_context`, `visit_schedule_audit`, `product_master_audit`, batch indexes and atomic/immutable/active-product triggers.
- Extend only exact legacy three-field product fixture evidence with deterministic new defaults; unknown evidence shapes remain untrusted/unchanged. No mutation-audit history is backfilled.
- Demo transfer/reset audit registry includes the two new audits and receipts, preserving actor-based realm selection and archive-before-clear behavior. Normal immutable deletes are forbidden; explicit Demo maintenance may archive/reset them. Restoring receipts during maintenance does not replay operational writes. The context is empty at rest and is not transferred as historical business data. Seed/fixture materialization reads current migration-derived defaults.
- Extend the existing signed-window recovery epoch with all three events on each new table. Normal traffic and post-Owner-receipt behavior are unchanged. Review fence now names exactly 0024; future schemas still fail closed. The full schema JSON now exceeds 100 KiB, so the atomic recovery guard losslessly reconstructs the **same exact JSON** with a bounded SQLite dictionary expression. It does not replace exact schema validation with object counts, whitespace removal or a weaker partial comparison. Tests verify byte equality and reject tampered trigger semantics at identical object counts. Recovery policy stays disabled; no keys, approvals, promotion, or recovery operation were created.

Upgrade tests start at populated 0023 and verify primary keys, original schedule rows, quantities, historical product joins, foreign-key integrity, fixture evidence and no invented audits. Separate tests cover transaction rollback, immutable history, Demo maintenance restore and signed-window epoch coverage.

## Source inventory

- **Contracts:** new `packages/contracts/src/operational-management.ts`, barrel export, additive Bot draft catalog cursor/query/notice fields in `visit-wizard.ts`.
- **API:** new `operational-management.ts`, route registration/scoped CORS in `index.ts`; active catalog reads; shared operation eligibility; existing Bot schedule auditing; Wizard and Demo adapter inactive-stock recovery/search/paging; shared `visits/inactive-stock-recovery.ts`.
- **Web:** existing schedules page/data/table; new member picker, assignment/edit/delete UI, weekly workload matrix; existing directory loader/router/page plus new product loader/management page; shared management-error messages; product combobox refresh event; preserved Visit-entry draft error recovery.
- **Bot:** existing Visit command renderer/handlers gain product lookup/paging and an actionable inactive-product notice; no new product administration authority.
- **DB/tooling:** schema, 0024 SQL/snapshot/journal, Demo audit registry, recovery schema fence/lossless exact guard.
- **Tests:** dedicated contract, migration, native API, React/Happy DOM management suites and recovery-schema guard regression. Existing directory fixture now represents the actual account-tagged management DTO, retaining its navigation assertions. Existing Supervisor migration-preservation test retains its original byte-for-byte assertion before applying dependent 0024. No assertion was weakened and no test timeout/skip was added.

## Verification receipts

Closing validation: **709 tests pass, zero failures/skips** — contracts 36, Web 83, database 30, API 325, deployment/tooling 235.

| Check                                                                  | Result                                                                     |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `pnpm typecheck`                                                       | PASS                                                                       |
| `pnpm lint`                                                            | PASS; five pre-existing warnings in unchanged code, no new warnings/errors |
| `pnpm format:check`                                                    | PASS                                                                       |
| `pnpm -r --workspace-concurrency=1 --if-present test`                  | PASS; 474 tests                                                            |
| `pnpm test:deployment`                                                 | PASS; 235 tests                                                            |
| `git diff --check`                                                     | PASS                                                                       |
| `pnpm build:web:dev`                                                   | PASS; existing bundle-size warning retained                                |
| Hono CLI route inspection and bounded local health/authorization batch | PASS; 10/10                                                                |

Complete command receipts: `planning-{typecheck,lint,format,deployment,build}-final.log`, `planning-workspace-final-2.log`, `planning-hono.log` and `planning-hono-routes.log`. A final recovery-only native regression and deployment/tooling rerun cover the lint-only accumulator rename; no validation assertion or timeout changed.

Local-only evidence uses Node 24.16.0 / pnpm 10.30.1 in the disposable Linux verification mirror, native Workerd dual-D1 tests and rebuilt browser assets. Browser tests intercept fictional APIs and block unknown external requests; they prove rendering/interaction, not live database authorization. Native SQL tests independently establish authorization/atomicity.

**Browser engine evidence: 24 passing journeys**, 12 each on Edge 158.0.4370.61 and Firefox 159.0. All four roles at 1366/390 px, plus read-only Demo Owner, writable Demo Supervisor, writable Demo Owner at 768 px, and read-only Demo Sales Force at 768 px; light/dark themes, list/matrix/drilldown, native keyboard table scrolling, bounded preview/save, edit conflict, delete confirmation, product CRUD/status/filter/page flows and dialog focus. Read-only/Sales Force cases sent no mutation requests; Supervisor cases sent no product-admin mutations. Actual versions and per-case receipts are retained externally under `E:/tmp/sales-visit-ui-browser/management-{edge,firefox}.log`, with screenshots and `management-smoke.mjs`.

WebKit currently exits **before browser launch** (`Target page/context/browser closed`, exit 3236495362); its attempted log is `management-webkit.log`. Previous task WebKit success is not evidence for this delivery. No Safari/WebKit pass, physical iPhone/iPad Safari, Android hardware, physical trackpad, or physical touch acceptance is claimed. Viewport/touch-capability emulation is not physical-device validation.

Initial failures were investigated, not hidden: an emulated DOM checkbox driver needed backing-input activation; old fixture-mode omission caused an initial view callback to reset search (fixed with an explicit mode default); an actual browser caught a second trigger inside the member combobox popup that destabilized anchoring (fixed, no force-click/timeout increase). Full regression found legacy CORS DELETE broadening, out-of-order deferred test migration and D1's oversized recovery SQL guard; all were corrected with focused regressions. One earlier combined validation command was interrupted by the harness's overall execution cutoff; it is not counted as a pass. No application/test timeout was increased.

Logs remain under `$HOME/.cache/sales-refactor/planning-*.log`. Existing five lint warnings in unchanged files and the existing large Web bundle warning must be distinguished from errors. No production performance, deployment, real Telegram delivery or physical-device acceptance is inferred from these local checks.

## Separately authorized release sequence — NOT EXECUTED

Do not treat this document as authorization. Obtain owner approval for the exact reviewed revision, migration window, backups/recovery checkpoints and each target. Stop/hold Web and Bot writers through the owner's existing approved operational controls; do **not** set Real `database_metadata.maintenance=1` (its CHECK deliberately forbids it). Confirm safe rollback/restore evidence and inventory both D1s before writes.

Unchanged destinations:

| Realm | Binding   | Database           | UUID                                   |
| ----- | --------- | ------------------ | -------------------------------------- |
| Real  | `DB`      | `sales-visit-dev`  | `66aadb98-21f9-413e-8646-7347555b2268` |
| Demo  | `DEMO_DB` | `sales-visit-demo` | `d313490f-a701-4a14-bf4a-397d1ab00de5` |

The reserved `sales-visit` database/production release path remains untouched. Do not use `all`, environment/name overrides, cleanup/reset/seed commands or ad-hoc role SQL.

After separately approved preflight/backup and clean release preparation, run from repository root, **in order**, stopping on any failure:

```sh
# Remote actions below are recommendations ONLY; none were run by the agent.
pnpm db:migrate:dev          # Real DB, guarded fixed target; forward pending migrations
pnpm db:migrate:demo:dev     # Demo DB, guarded fixed target; verify Demo marker
# Owner-approved read-only verification of BOTH DBs must pass here.
pnpm deploy:api:dev          # active sales-visit-api-dev, same DB/DEMO_DB bindings
# Verify live authority, active-product guard and SQL health before continuing.
pnpm deploy:bot:dev          # active sales-visit-bot-dev, same API Service Binding
# Verify existing commands, lookup/paging, inactive draft correction and replay.
pnpm deploy:web:dev          # active sales-visit-web-dev; verify paired API origin
```

Both migrations must succeed and be verified **before any new API/Bot/Web Worker release**. They add new schema dependencies; old “no migration / no Bot deployment” recommendations from prior UI deliveries do not apply. Verify migration receipts, product defaults, foreign keys, existing relationship/report IDs and quantities, empty write context, retained audits, Real/Demo marker separation and unchanged resource UUIDs before releasing writers. Smoke all role denials, Supervisor reassignment revocation/source-and-destination moves, never-visited Directory denial, duplicate/concurrent retries, inactive report rejection, historical reads and read-only Demo. Health alone is not D1/RPC/authorization proof. Reopen traffic only after owner acceptance.

**Authentication distinction:** guarded remote D1 tooling first attests the account/database via the Cloudflare REST API and requires owner-provided `CLOUDFLARE_ACCOUNT_ID` and a properly scoped `CLOUDFLARE_API_TOKEN`. A successful `wrangler login` OAuth session alone does **not** satisfy that REST preflight. Wrangler Worker deployment can use a suitable API token or its supported OAuth authentication, but that is a separate authentication/capability check; do not silently bypass the guarded D1 scripts or infer deployment permission from D1 read permission. Never print credentials. Missing credentials/attestation are stop conditions, not reasons to switch account, create another DB or change bindings.

Migration rollback is not Worker rollback. Do not drop status/audit tables, resurrect a pre-0024 API as an unrestricted writer, remove inactive eligibility or erase audits to recover a release. Hold writes, inspect canonical receipts/state, and use an approved forward-compatible fix or separately authorized database recovery. Product deactivation semantics require the compatible API even if an older UI is temporarily restored.
