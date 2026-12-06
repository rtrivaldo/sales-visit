# Stock selection, operational schedules, and Dashboard navigation

Baseline: `aa523d1` on `main`. Frontend-only changes; no commit, push, deployment, remote maintenance, new migration, credential, webhook, or authentication change.

## A. Summary

- Replace the separate stock catalog search/dropdown with an independent searchable combobox in every product row.
- Replace the schedule list-only presentation with a role-aware operational page: personal agenda for Sales Force; responsive monitoring list/table for Owner, Admin, and Supervisor.
- Make the single authorized Dashboard the first actual sidebar item, including grouped/mobile navigation and Demo Mode.
- Preserve the committed Rupiah input/caret fixes and atomic optional Visit/Stock Report submission.

## B. Findings and existing capabilities

1. `VisitStockFields` previously fetched at most 100 products into one shared catalog, then displayed a separate search below every row. Changing that search changed every row's choices. The existing product read supports `q`, `offset`, `limit`, and `total`; product references provide **name and internal ID**, not a separate business product code.
2. Schedules are **recurring weekday assignments**, not arbitrary dated appointments. `GET /schedules` attaches the applicable date in the current Jakarta Monday–Sunday week and a completed Visit ID for that Sales Force/outlet/date. Completion must not be inferred from lifetime visits, manual flags, raw report counts, or `completedToday` when viewing another weekday.
3. Schedule reads use cursor pages of 50. Sales Force reads are self-scoped; monitoring reads are server-scoped to Owner/Admin or assigned Supervisor teams. The existing endpoint supports an exact `salesForceId` filter for monitoring and outlet business-ID/name search. It does not expose complete team-wide aggregates or a weekly matrix.
4. Schedule create/delete workflows already exist through Telegram. The current Web HTTP surface exposes schedule reads, not schedule CRUD/import endpoints. This change preserves those existing operations rather than inventing unauthorized Web writes. Owner/Admin retain a related link to existing Sales Force management; Supervisor receives no administrative action.
5. The central navigation array placed the monitoring schedule before `/overview`. Both desktop and mobile consume that source and group items by first group occurrence.
6. Route dependencies can be evaluated before the parent restores a session on a cold load. The loader therefore resolves the role **after** authenticated `beforeLoad`; early dependency normalization is only a caching optimization, never the authority for choosing complete personal reads.

## C. Implementation

### Product selection

- Add the configured shadcn/Base UI combobox using the project's existing dependencies and Phosphor icons. Existing shared inputs, buttons, quantity parsing, and currency components are not replaced.
- Each row has its own popup, query, 300 ms debounce, loading/error/empty feedback, retry, and explicit next-page action. Closed rows do not fetch catalogs. Requests use pages of 25, not a fixed first-100 catalog.
- Abort obsolete reads immediately when input changes, the popup closes, the row disappears, or the account-scoped field subtree remounts. Active-request and account-key checks reject late responses.
- Disable products selected in other rows and guard the change callback as well. No create-master-product action exists.
- Store only optional product display metadata beside each local `StockRow`. Labels survive new queries, pagination, reopening, and toggling the optional section; quantities are not reset by selection changes. Submission still explicitly maps to `{ productId, quantity }`.
- Preserve empty versus zero and strict nonnegative safe-integer validation. Display distinct selected-product count and an exact `BigInt` sum of individually valid, product-associated quantities; the sum is display-only. Explain that incomplete quantities are excluded, not converted to zero.
- Preserve the 100-row ceiling. Restore focus to the adjacent product or add button after removal, and to the new product trigger after addition.
- Use Base UI keyboard/focus/collision behavior and explicit labels/error relationships. Prevent Enter from submitting the Visit form even with no highlighted result. Product labels wrap; stock fieldsets can shrink on narrow screens; popup animation respects reduced motion.

### Operational schedules

- **Sales Force:** complete only the authenticated person's current recurring-week cursor pages, then derive day/search/status views locally. Do not crawl team-wide schedules, visit histories, or outlet catalogs. Router dependency normalization avoids refetching the same complete week for each personal filter change after initialization.
- Pass route cancellation to every page, check account scope between pages, reject cursor cycles, and reject pages spanning a Jakarta date rollover. Do not display personal counts from a partial page.
- Display seven day buttons with distinct outlet counts, today indication, all-days view, three summary cards, completion progress, search including No. RS, and status filters.
- For one day, count each outlet once. For all days, clearly label the unit **outlet–day targets**: the same outlet on two recurring weekdays is two scheduled targets, not two distinct weekly outlets. Multiple reports cannot inflate completion.
- The status filter controls the list; the visible explanation makes clear that progress compares all targets for the selected day/search. Empty targets produce 0%, not a false 100% completion.
- Pending entries link to the authorized Visit form with the opaque outlet key. Completed entries link to their existing report and allow another report through the same ordinary form. Navigation never creates a report.
- **Monitoring:** retain server search/day/cursor filters and add the existing exact Sales Force ID filter. Show Sales Force name/ID, outlet business ID/No. RS, actual weekday/date, completion, and authorized detail links. Use cards on mobile and a table on desktop.
- Explicitly qualify all monitoring summary figures as **this page**, not whole-team totals. Do not add false global progress or derive a weekly matrix from an incomplete page.
- Keep existing error/retry handling; add schedule-specific skeletons, reset filters, manual refresh, and role/read-only-aware copy/actions.

### Navigation

Move only the schedule entry behind the monitoring Dashboard in the common source. Preserve Dashboard destinations (`/workspace` for Sales Force; `/overview` otherwise), role filtering, item groups, active matching, management permissions, and existing mobile close-on-navigation behavior. No duplicate Dashboard or unauthorized entry is added.

## D. Exact file inventory

| File                                                                     | Purpose                                                                                 |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `apps/web/src/app/components/navigation.ts`                              | Dashboard-first source order                                                            |
| `apps/web/src/components/ui/combobox.tsx`                                | New configured shadcn/Base UI primitive                                                 |
| `apps/web/src/features/stock-reports/components/product-combobox.tsx`    | New per-row asynchronous paginated selector                                             |
| `apps/web/src/features/stock-reports/components/stock-report-fields.tsx` | Combobox rows, summaries, limits, focus, responsive layout                              |
| `apps/web/src/features/stock-reports/components/visit-stock-fields.tsx`  | Remove standalone catalog search; account-keyed field subtree                           |
| `apps/web/src/features/visits/lib/visit-entry.ts`                        | Optional UI-only product label metadata                                                 |
| `apps/web/src/features/visits/lib/schedule-data.ts`                      | New scoped schedule loading/filter/count helpers                                        |
| `apps/web/src/features/visits/pages/schedules-page.tsx`                  | Role-aware agenda/monitoring presentation                                               |
| `apps/web/src/router.tsx`                                                | Schedule-only filters, loader cancellation, account cache key, pending view             |
| `apps/web/tests/operational-ui.test.mjs`                                 | Actual Base UI component, schedule model/UI, navigation regressions                     |
| `apps/web/tests/sales-workflow.test.mjs`                                 | Actual product selection in combined form; strict quantity/payload regressions          |
| `apps/web/tests/search-debounce.test.mjs`                                | Retain common debounce coverage; move obsolete shared-product test to real row coverage |
| `docs/operational-ui-improvements.md`                                    | This report                                                                             |

## E. Business and security preservation

- No API, Bot, shared contract, schema, migration, authentication/session implementation, dependency manifest, lockfile, binding, database configuration, or deployment configuration changes.
- Real `DB`/`sales-visit-dev`, dedicated `DEMO_DB`/`sales-visit-demo`, and reserved resources remain untouched. Test database operations are confined to disposable local fixtures using existing migrations.
- Actor, Sales Force, outlet ownership, realm, writability, and report linking remain server-derived and validated. A Sales Force URL cannot select another Sales Force for schedule reads.
- Visit plus optional Stock Report remains one validated, idempotent request. No separate stock POST, inventory mutation, fabricated link, or changed numeric payload.
- Existing quantity limits, zero/blank distinctions, currency parsing, Safari caret handling, history pagination, legacy redirects, export, and account freshness remain intact.
- Demo read-only browsing/form preview remains available; this change does not enable a save or expose administrative actions to Supervisor/Sales Force.

## F. Testing and review

All final checks passed using Node 24.16.0 / pnpm 10.30.1 in the isolated Linux verification copy of the Windows worktree.

| Command                                               | Final result                                     |
| ----------------------------------------------------- | ------------------------------------------------ |
| `pnpm typecheck`                                      | PASS                                             |
| `pnpm lint`                                           | PASS; no diagnostics                             |
| `pnpm format:check`                                   | PASS                                             |
| `pnpm --filter @sales-visit/web test`                 | PASS; 55 tests                                   |
| `pnpm -r --workspace-concurrency=1 --if-present test` | PASS; contracts 30, Web 55, database 27, API 267 |
| `pnpm test:deployment`                                | PASS; 234 tests                                  |
| `pnpm build:web:dev`                                  | PASS                                             |
| `git diff --check`                                    | PASS                                             |
| Built-app Edge smoke checks                           | PASS; 8 role/viewport scenarios                  |

**613 distinct automated tests passed**, with zero failures, cancellations, skips, or todos. The separately requested Web command reruns the same 55 Web tests; they are not counted twice. Browser checks passed on installed Edge/Chromium `158.0.4370.61` at 1366×900 and 390×900. Screenshots were reviewed for the monitoring table/cards, personal agenda, and long selected product labels. Browser history back after explicit day selection restores the original day/progress.

Reviewed the complete tracked diff and new files against the 13-file inventory. Backend, contracts, database, configuration, dependency, and currency source diffs remain empty. Verification logs are outside the repository at `$HOME/.cache/sales-refactor/ui-*.log`; the temporary browser runner, results, and fictional screenshots are under `E:/tmp/sales-visit-ui-browser/`.

Regression coverage includes actual Base UI behavior (no product-selector stub), search cancellation/out-of-order completion, pagination past product 100, disabled duplicates, selected labels/quantities, retry/empty/error, account/realm changes, unmount/row removal, Enter/Escape/focus, 100-row limit, blank/zero/invalid/overflow quantities, exact large display totals, complete weekly cursor traversal, partial-data suppression, date rollover, cursor cycles, authorization failures, distinct completion, role/read-only actions, filtering/reset/pagination, and grouped navigation.

Browser validation uses the built Web assets, an installed Microsoft Edge runtime, and temporary Playwright tooling **outside the repository**. All API requests are intercepted with local fictional fixtures; unexpected external requests are aborted and any POST fails the check. No real account, credential, API write, or database is used. Eight desktop/mobile-width role scenarios cover Owner/Admin/Supervisor/Sales Force, light/dark presentation, mobile menu selection/closing, Dashboard order/destination, no root overflow, cold-load personal day counts, opaque outlet preselection, product 101, long product labels, quantity preservation, keyboard selection, unhighlighted Enter on a native-valid form, Escape, and trigger focus restoration. Mobile-width emulation is not physical iOS testing.

## G. Limitations and explicit deferrals

- No physical iPhone/iPad Safari or WebKit runtime was available. Edge mobile emulation and Happy DOM are **not** Safari verification. Device acceptance remains necessary for the preserved Rupiah caret behavior, virtual keyboard, popup positioning, touch scrolling, and composition.
- A management-wide weekly matrix, total-team counts, and global progress are deliberately omitted. They require a scoped aggregate/snapshot endpoint; fetching all management data or summarizing a partial page would be unsafe or misleading.
- No new Web schedule CRUD/import flow is claimed. Existing Telegram schedule management and existing Web Sales Force/assignment management remain unchanged.
- Complete personal-week reads trade extra cursor requests for accurate counts. Very large individual assignment sets can take longer; use a permission-scoped aggregate endpoint if scale requires it. Multi-page reads are not a database snapshot; refresh after concurrent schedule changes.
- Browser exploration also reproduced a **pre-existing** narrow-screen Visit-form overflow with an unusually long selected Outlet label in the shared `EntrySelect`/information fieldset. That unrelated control was not modified. Final stock-specific checks use a normal outlet label and explicitly verify long **product** labels without overflow; schedule outlet identities wrap independently. A separate focused Outlet-select layout fix is recommended.
- The existing nonblocking large-bundle warning remains; no unrelated dependency or chunking refactor was introduced. Wrangler type generation also prints its existing `@types/node` advisory; all typechecks exit successfully.

## H. Deployment recommendations

No deployment was performed. Review this diff and release only with separate authorization through the existing Web build/deployment workflow. No schema, migration, bootstrap, role, credential, binding, or database operation is required.

Before release:

1. Check desktop/mobile sidebar order and Dashboard destination for all roles in real, writable demo, and read-only demo contexts.
2. On physical iOS Safari, test both Rupiah fields plus product search, clear/retype, keyboard selection, Escape/external keyboard where available, quantity zero/blank, long product labels, touch scrolling, and caret placement.
3. Exercise both a small and a multi-page personal weekly schedule, zero targets, another weekday, search/status/reset, pending report preselection, completed-report detail/repeat links, and browser back/forward.
4. Confirm Supervisor team scoping, exact Sales Force filtering, monitoring pagination, and denied administrative actions. Treat page summaries as page summaries, not a team dashboard aggregate.
5. Under separate submission-acceptance authorization only, verify one atomic combined Visit/Stock request and idempotent retry in the appropriate isolated realm. Do not submit acceptance data to a production-critical database inadvertently.
