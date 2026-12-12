# Sales Force console and grouped outlet assignments

## Starting state and scope

Started with a clean local `main` at `3f83a74` (after committed schedule/product management). No existing modifications were overwritten. This delivery extends that infrastructure rather than replacing it. No remote query/migration, deployment, commit/push, secret/binding/environment change, Telegram webhook change, seed/reset or historical-data cleanup was performed.

## Delivered behavior

| Before                                                           | After                                                                                 | Reason                                                                              |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Duplicate Daftar Sales Force and Kelola Sales Force destinations | One administrative Kelola Sales Force destination                                     | Eliminate overlapping navigation without deleting shared product functionality      |
| Basic cursor master list                                         | Server-paged six-column console, four global cards, account/Supervisor/outlet filters | Real counts across the authorized catalog, not counts from the current browser page |
| Separate planning context needed for every assignment            | Dedicated detail page with Informasi, Penugasan Outlet, Pengaturan                    | One member context, no nested business dialogs                                      |
| Individual weekday rows obscure an outlet relationship           | One paginated row per Sales Force/outlet with all current weekdays                    | Understand and edit the complete recurring assignment safely                        |
| Potentially unsafe sequential weekday requests                   | One guarded, audited D1 batch for a grouped change                                    | Atomic replace, remove or transfer with stale-set detection                         |

### Navigation and access

- Removed **Daftar Sales Force** from the sidebar for every role. **Kelola Sales Force** is Owner/Admin-only; **Penugasan Supervisor** remains present and functional. Daftar Produk remains at its existing directory route.
- `/directory?kind=sales-force` (including the old default directory kind) redirects Owner/Admin to `/master/sales-force`, preserving search. Other roles go to their safe existing dashboard/workspace destination before a Sales Force directory/admin loader runs. The shared directory loader also rejects retired SF use before issuing an HTTP request.
- Deleted the redundant SF branches from the shared directory component, not the product directory or lightweight `/sales-force` API. That API still has non-directory consumers: schedule/reference selectors, account management and Telegram workflows.
- Details use **`/master/sales-force/detail?id=<exact stored code>`**, rather than placing operational codes in path segments. Slashes, dot segments and legacy identifiers remain query values; immutable codes are not normalized or rewritten. Native and browser tests cover this.
- Both master/detail routes are account-keyed, abortable, non-preloaded and zero-retention; render guards suppress data from a previous account. Backend admin authorization remains independently authoritative.

### Console and details

The header uses the requested Indonesian title/description and primary Tambah Sales Force action. Four SQL-derived, unfiltered authorized cards show total master records, records with an associated active account, records without a Supervisor relation, and records without a current realm-valid schedule. Association counts are not account activation or permission grants. A relation to an inactive/non-Supervisor account is shown as unavailable for monitoring, not silently counted as “unassigned.”

The table displays Sales Force name/code, account badges, actual Supervisor name/status, distinct scheduled outlet count, weekly schedule-entry count, and a detail action. Search and all three filters run on the server. Numbered pages contain 25 rows and clamp authoritatively after deletion/filter changes; global cards do not change with table filters/pages.

Detail tabs load outlet rows only when needed:

- **Informasi:** immutable code, name, associated account status, Supervisor/status, WIB creation date and current outlet/schedule counts. Atur Supervisor uses the existing active-Supervisor catalog and PUT protocol, including explicit confirmation of immediate historical monitoring-scope changes. Unknown outcomes require rechecking current assignment before another save. The separate assignment-page link remains available.
- **Penugasan Outlet:** grouped rows with name, business ID (leading zeros retained), No. RS, weekdays and weekly count; search and whole-group pagination. Tugaskan Outlet reuses the existing bounded selector, weekday contract, preview and bulk operation with a fixed member. Edit/remove/transfer each uses one independent accessible dialog. A transfer shows the original assignment, destination and consequences and requires confirmation. Removal is explicitly confirmed and retains master outlets and historical reports.
- **Pengaturan:** the existing create/rename/delete capabilities, reference checks, audit/outcome receipts and uncertain-operation recovery remain authoritative. Codes cannot be renamed. A safe successful deletion returns to the list; referenced records explain why deletion is unavailable.

Controls disable during mutations. Success/error messages, empty/pending states, keyboard-capable tables, semantic status badges, existing themes, Base UI dialogs/tabs/selects and responsive native table overflow are reused. No dependencies, custom animation system or new product navigation were added.

## Assignment architecture and safety

An assigned outlet remains **at least one row in `visit_schedules` for that Sales Force/outlet**. It is neither exclusive outlet ownership nor a new authorization table. The existing unique `(sales_force_id,outlet_id,weekday)` index, ISO weekdays 1–7, WIB monitoring dates and report ownership remain unchanged.

- Assign: reuse `/schedule-management/preview` and `/schedule-management/bulk`; up to 25 outlets and 100 outlet×weekday combinations, with truthful existing/new counts. Independent batches are not one transaction.
- Edit weekdays: submit the complete expected set of schedule IDs/weekday/update timestamps and desired weekdays. Retained days keep IDs and timestamps. Only dropped days are deleted and missing days inserted; other outlets and members are untouched.
- Unassign: desired weekdays is empty, with the same full expected-set check. Delete only this member/outlet's rows. No outlet/Visit/Stock Report/item deletion.
- Transfer: validate source **and** destination live scope. Retained source rows move with their IDs preserved and monotonic update timestamps; requested new days are inserted. Any destination conflict on a requested weekday rejects the entire change. Destination days outside the requested set remain untouched. This is not an implicit merge or an overwrite of another member's schedules.
- Stale-set detection checks actual group cardinality plus every expected ID/day/timestamp. Missing, added or changed schedules invalidate the command. Concurrent changed-set submissions cannot partially win.

### Atomic protocol without a migration

The new grouped mutation extends the existing management service's guarded receipt/batch helper. Existing receipt `kind` is unrestricted text; `schedule.outlet` intentionally has no mutation action in the already-applied 0024 receipt trigger. Its grouped effects run in the **same serialized D1 batch**, not in later HTTP requests or an interactive transaction.

The decisive receipt INSERT rechecks the live session, active account/current role, current source/destination team assignment, realm/marker/read-only state, outlet eligibility, exact source snapshot and destination conflicts. A fresh server-generated attempt marker in the receipt gates a temporary write context for this attempt only, additionally pinned to actor/realm/kind/live guard. This avoids relying on connection-local `changes()` and prevents an old receipt from rerunning effects. Existing row-level audit triggers capture each real change. Context, receipt, effects, audits and epoch changes roll back together on failure; the context is empty at rest. Actor/realm-bound canonical retries return the original result, while nonce reuse with different content conflicts. Existing bulk, single-schedule and product mutations retain their contracts.

The UI is administrative, but the grouped scheduling endpoint retains the existing delegated policy: a Supervisor may mutate only currently assigned source/destination members, never another team's group. Admin-only enriched reads do not become available to Supervisors. Identical IDs in separate Real/Demo D1s remain isolated; there is no fallback to Real.

### Reporting and visibility policy

No reporting authorization predicate was changed. The repository already explicitly requires a current recurring assignment for guarded Visit entry (`apps/api/src/visit-outlet-scope.ts` and its regression tests). That existing stricter policy is retained, rather than inventing broad unscheduled-catalog Visit permission or exclusive ownership. Other existing catalog/report behavior is unchanged.

Historical Visits and Stock Reports remain attributed to their original Sales Force after transfer/unassignment. Supervisor directory visibility still requires actual Visits by a currently assigned subordinate, not a schedule or another team's activity at the same outlet. Native tests transfer a schedule and confirm the destination team's monitoring detail remains 404 without its own Visit, while the original reporting team's authorized historical detail remains available.

Reads in schedules, dashboard, Bot retrieval and outlet monitoring continue to query the same `visit_schedules`. Successful local mutations call Router invalidation, so relevant loaders become stale/refetch without a logout or full-page reload. Another open browser session sees current data on its next normal refresh/navigation; this is not a new push/realtime channel.

## API contracts

| Endpoint                                                                | Behavior                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing `GET /admin/sales-force`                                       | Legacy cursor/id/limit response preserved for remaining consumers                                                                                                                                                               |
| Opt-in `GET /admin/sales-force?view=management`                         | New `q`, `account=all                                                                                                                                                                                                           | active | pending | disabled | rejected | unlinked`, `supervisor=all | assigned | unassigned`, `outlet=all | assigned | unassigned`, numbered `page`, optional exact `id`/legacy `after`; items, total, clamped page and global summary |
| New `GET /admin/sales-force/outlet-assignments?id=&q=&page=`            | Owner/Admin-only, realm-scoped grouped outlet page; complete schedule snapshots for each outlet (maximum seven), not partial weekday pages                                                                                      |
| Existing `POST /schedule-management/preview`, `/bulk`                   | Reused unchanged for new assignments                                                                                                                                                                                            |
| New `POST /schedule-management/outlet`                                  | `{requestId,salesForceId,outletId,targetSalesForceId,weekdays,expected:[{id,weekday,updatedAt}]}`; strict shared schema, complete CAS snapshot, maximum seven weekdays; standard `{requestId,changed,existing,replayed}` result |
| Existing `GET /supervisors`, `PUT /supervisor-assignments`              | Reused; no duplicate Supervisor mutation logic or new authorization                                                                                                                                                             |
| Existing master operation ticket/outcome/create/rename/delete endpoints | Reused unchanged                                                                                                                                                                                                                |

Filters, limits and duplicate/unknown management query keys are validated server-side. SQL values are parameterized. Empty source groups, duplicate expected IDs/days, invalid weekdays, oversized/unknown body fields and unauthorized destinations cannot become writes. No entire team/outlet catalog is downloaded automatically; explicit cursor loading is retained for selectors. The dedicated grouped read is justified because existing flat schedule pages cannot page whole outlet groups while returning complete CAS snapshots and distinct-outlet totals efficiently.

## Database and deployment

**No migration or schema change in this task.** No primary keys, historical migration files, unique indexes, foreign keys, schemas, fixture data, bindings or secrets were modified. Existing migration **0024** from the committed baseline must already be present before running the compatible management API; do not rewrite/reapply it ad hoc. Recovery policy and its schema fence remain unchanged.

Separately authorized release only: validate the reviewed revision, target UUIDs and existing schema; deploy the compatible **API first, then Web**. No Bot code/contract deployment is required: existing schedule retrieval reads changed D1 rows immediately on the next request. Preserve `DB` → `sales-visit-dev` (`66aadb98-21f9-413e-8646-7347555b2268`) and `DEMO_DB` → `sales-visit-demo` (`d313490f-a701-4a14-bf4a-397d1ab00de5`); leave the reserved `sales-visit` target untouched. Existing approved target-verifying runbooks remain authoritative. No deploy command was executed here.

## File inventory

Added:

- `packages/contracts/src/sales-force-console.ts`
- `packages/contracts/tests/sales-force-console.test.mjs`
- `apps/api/src/sales-force-console.ts`
- `apps/api/tests/sales-force-console.test.mjs`
- `apps/web/src/features/sales-force-management/detail-page.tsx`
- `apps/web/src/features/sales-force-management/outlet-assignment-editor.tsx`
- `apps/web/src/features/sales-force-management/supervisor-control.tsx`
- `apps/web/tests/sales-force-console.test.mjs`
- This delivery document.

Modified:

- `packages/contracts/src/index.ts`
- `apps/api/src/sales-force-management.ts`
- `apps/api/src/operational-management.ts`
- `apps/web/src/app/components/navigation.ts`
- `apps/web/src/app/components/breadcrumb-config.ts`
- `apps/web/src/router.tsx`
- `apps/web/src/features/directory/directory-data.ts`
- `apps/web/src/features/directory/pages/directory-page.tsx`
- `apps/web/src/features/sales-force-management/data.ts`
- `apps/web/src/features/sales-force-management/page.tsx`
- `apps/web/src/features/sales-force-management/editor.tsx`
- `apps/web/src/features/sales-force-management/delete-dialog.tsx`
- `apps/web/src/features/visits/components/schedule-management.tsx`
- `README.md`.

Deleted files: none; only the redundant navigation entry and SF-specific directory rendering/loading branches were removed. The sidebar renderer itself required no change because it consumes the shared navigation definition. Existing Supervisor assignment UI, reporting predicates, product UI/APIs, master audits and Telegram command implementations remain intact.

## Verification and honest limitations

**Closing verification: 721 tests pass, zero failures or skips** — contracts 37, Web 88, database 30, API 331, deployment/tooling 235.

| Required / additional check                                      | Result                                                   |
| ---------------------------------------------------------------- | -------------------------------------------------------- |
| `pnpm typecheck`                                                 | PASS                                                     |
| `pnpm check`                                                     | PASS; only the existing five warnings in unchanged files |
| `pnpm -r --if-present test`                                      | PASS; 486 tests                                          |
| `pnpm build:web`                                                 | PASS; existing large-bundle warning remains              |
| `pnpm test:deployment`                                           | PASS; 235 tests                                          |
| `git diff --check`                                               | PASS                                                     |
| Hono CLI route inspection / local health and authorization batch | PASS; 6/6                                                |

Receipts: `$HOME/.cache/sales-refactor/sf-console-{typecheck,check,workspace,build,deployment}-final.log` and `sf-console-hono.log`. Local execution uses Node 24.16.0 / pnpm 10.30.1 in the disposable Linux mirror. No remote bindings or production data were used.

Focused native D1 tests cover global summaries/filters/paging, whole-group paging beyond 100 schedules, one-day removal, retained IDs, conflict/stale/concurrent handling, full unassign, transfer, audit-failure rollback, transaction-boundary reassignment, Real/Demo isolation, read-only rejection, master lifecycle/reference denials and Supervisor synchronization. React/Happy DOM tests cover navigation removal/product preservation, no retired-loader HTTP request, six-column server-backed console, opaque-code links, read-only/account-switch suppression, fixed-member preview/save, grouped edit/remove confirmation and active-tab/abort-safe loaders. Shared contract tests exercise strict grouped snapshots and filters.

Rebuilt browser journeys: **18 passing**, nine each in Edge and Firefox. Owner/Admin master create/rename/delete, global summary versus pagination, legacy redirect, opaque-code detail URL, Supervisor selection/confirmation, tabs, grouped paging, fixed-member multi-day preview/save, weekday edit, transfer, unassign, preserved product directory, mobile widths/themes and native keyboard table scrolling. Supervisor/Sales Force compatibility redirects are checked for zero SF admin/reference requests (unrelated landing API failures in the synthetic fixture are intentional, not dashboard acceptance). Read-only Demo at 768 px sends no mutation requests. Other viewports: 1366 and 390 px. Per-case logs/screenshots and `sf-console-smoke.mjs` are retained externally in `E:/tmp/sales-visit-ui-browser/`.

Final code review also found and fixed missing-detail-code handling: an empty detail ID is rejected before any request rather than being interpreted as an unfiltered master list/first member. Its loader regression asserts both bad-request status and zero HTTP calls.

The browser run found an actual grouped-dialog accessibility role omission caused by passing `undefined`; it is fixed with an explicit dialog/alertdialog role and a React regression assertion. Browser-driver label matching and main-dialog locators were corrected to account for required-field indicators and transient Base UI search popups, without force-clicking or extending timeouts. A final Firefox rerun also exposed a driver predicate dereferencing a row during the intentional loading skeleton; its null guard was corrected (failure receipt retained as `sf-console-firefox-loading-predicate-failure.log`), and all nine final Firefox journeys passed.

No Safari/WebKit, physical phone/tablet, physical touch gesture/trackpad, screen-reader or full WCAG certification is claimed. Synthetic browser APIs establish UI interaction, not live Cloudflare authorization; native isolated dual-D1 tests establish SQL/permission behavior. No production, deployment or real Telegram-delivery acceptance is inferred. Existing lint and bundle-size warnings are reported separately from errors. No assertions were weakened, tests skipped or timeouts increased.

### Manual acceptance

1. Owner/Admin: open the legacy SF directory URL; verify redirect, one sidebar SF destination, actual global cards, all filters and numbered pages.
2. Create a temporary local SF code; rename without changing code; delete only while unreferenced. Verify a referenced member explains the deletion block. Test a legacy code containing slash/dot segments in the query-based detail URL.
3. Open Informasi; change/remove Supervisor with confirmation. Refresh the separate Penugasan Supervisor page and confirm the same relation, then change there and refresh the detail.
4. In Penugasan Outlet, select one/multiple master outlets and weekdays; preview/save; repeat duplicates; verify one grouped row with all weekdays and correct counts. Test over-limit input remains blocked by the existing bulk contract.
5. Edit one day and ensure retained IDs/days/other outlets are unchanged. Transfer to a member with a conflicting day and confirm no partial write, then remove that conflict and transfer successfully. Confirm full unassign retains outlet/history and another member's schedules.
6. Refresh schedules, current Sales Force dashboard/Bot schedule retrieval and outlet schedule views without re-login. Verify original historical report attribution and unchanged Supervisor visit-based directory visibility.
7. Repeat with writable Demo, read-only Demo, disabled/revoked accounts and a Supervisor whose member is reassigned between preview and save. Confirm no Real data changes.
8. Keyboard: use native table scrolling, tab navigation and dialogs; check focus after save/removal and Escape behavior. Test long names/codes, narrow screens, both themes and unknown/stale/conflicting/network-error feedback. Physical-device and assistive-technology acceptance remains an operator step.
