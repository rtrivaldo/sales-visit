# Owner and combined reporting implementation

## Baseline / boundaries

Started from clean `main` = fetched `origin/main`, `a947aae`. Fetched again while
implementing; no newer revision. No unrelated starting changes. Prior latest
migration: 0021. Applied SQL migrations 0000–0021 have not been rewritten.

- Real DB: `sales-visit-dev`, `66aadb98-21f9-413e-8646-7347555b2268`.
- DEMO_DB: `sales-visit-demo`, `d313490f-a701-4a14-bf4a-397d1ab00de5`.
  Latest main already supplies this UUID; earlier delivery documents claiming
  it is missing are obsolete. No resource identity has been inspected remotely.
- Reserved `sales-visit` DB/configuration, Worker names, URLs and webhook unchanged.
- No remote database/maintenance/deployment/webhook operations, commits or pushes.
  Local tests use disposable native D1/SQLite and explicit `--local` Wrangler.

## Phase checklist

- [x] 1 Repository/schema/history/reporting/search/roles/bootstrap/fixtures/
      maintenance/configuration inspection; baseline and constraints recorded.
- [x] 2 Combined Web form and shared atomic operation; Telegram stock choice,
      quantities, product references, confirmation, drafts/revisions/cancellation,
      old-draft recovery, writable demo and read-only simulation.
- [x] 3 Detail card consolidation, one historical-value explanation, complete
      linked stock with accessible load-more and authorized unlinked history.
- [x] 4 Standalone stock creation/detail components removed; listing navigation
      removed; legacy stock/directory routes redirect before rendering.
- [x] 5 Shared 300ms debounce for Users, SF, Outlets, schedules, history/directory,
      assignment groups and product search; fake timers, clear/back/scope/unmount,
      request cancellation/races and pagination reset. Non-search filters immediate.
- [x] 6 Central administrative/assignment capabilities, Owner inheritance,
      protected accounts, transactional last-active-Owner checks and DB triggers.
- [x] 7 Migration 0022 rebuilds the user dependency graph without FK disabling;
      populated real/demo preservation and rollback tests, Drizzle metadata updated.
- [x] 8 Verified first Owner; idempotent original Admin upgrade with immutable
      historical receipt; deterministic `demo-owner-01` with no real identity.
- [x] 9 Web/Bot role selection, filters, menus/help, Owner labels and administration;
      sandbox notifications remain isolated from real Telegram recipients.
- [x] 10 Explicit expired/legacy/unavailable/active-demo registration messages in
      `/me`, `/register`, `/start`, `/help` and identity command flows; no fallback.
- [x] 11 Shared persisted Web/Bot reporting with identical IDs/quantities per realm,
      independent catalogs/credentials, simulated demo and stale-context guards.
- [x] 12 Migrations, reset, seed/refresh, transfer/cleanup and deployment guards
      compatible with Owner; backup/freeze/resource protections retained.
- [x] 13 Contract/API/Web/Bot/schema/maintenance regressions implemented. Native
      focused suites and populated-schema/local-Wrangler rehearsals pass.
- [x] 14 Final full supported Linux verification: all seven required commands pass;
      547 tests, no failures/skips; Hono CLI smoke 3/3.
- [x] 15 Final documentation, exact file inventory, permission matrix and owner-
      controlled migration/deployment/recovery instructions delivered.

## Decisions / implementation notes

- `createVisit` already supported optional stock and atomic D1 batches. Reused it,
  removing only the Telegram-specific prohibition; never two client writes.
- Wizard text steps `stockChoice`/`stockItems` are shared across adapters. Product
  quantities use existing contracts/parser, catalog is read from selected D1,
  and every persisted step retains revision/message/generation fences. Existing
  review/submitting/submitted drafts remain readable; no historical values invented.
- `/visits/:id` no longer silently truncates. Web explicitly requests the first
  stock page and loads further authorized pages via `visitId`; `unlinked=true`
  powers the historical section within Visits. Both data/count predicates enforce
  current reporter scope, and linked queries also require current Visit scope.
- One schema and services across both D1s. Roles are never selected by realm
  fields, fixture prefixes or mutable global state. Existing first-Admin receipt
  remains historical evidence; new `first_owner_bootstrap` closes initialization.
- Real last-Owner counting requires a verified real identity; legacy unlinked demo
  users cannot satisfy it. Dedicated demo counts its own active sandbox Owners.
  Demo reset uses a guarded maintenance state; real metadata cannot enable it.
- Migration 0022 shadows/copies the complete dependent graph, drops children first,
  restores parents first and recreates official indexes/views. FK enforcement is
  never disabled. Trigger-aware SQL splitting replaced unsafe test migration
  readers. Drizzle journal registers prior manual 0015–0021 plus 0022; snapshot
  0022 reflects the complete current schema. Older SQL/snapshots are unchanged.
- ADR-0003 remains valid: coordinated input does not merge storage concepts or
  fabricate links. ADR-0007 isolation remains; Owner supersedes bootstrap naming.
- User requests Web tests explicitly, superseding prototype no-test guidance.
  No test framework/dependency or infrastructure was added. Checkbox uses the
  existing Base UI dependency/theme; generated registry alias was corrected.

## Regression findings

Old fixtures expected 20 demo users / 829 receipts; deterministic Owner adds one.
Updated exact expected counts, not eligibility/auth assertions. Historical-schema
fixtures intentionally omit the new role until 0022. Old wizard helpers now
explicitly choose Lewati; prior cancellation/expiry/receipt checks remain.

Latest main already replaced the demo UUID placeholder, while a few existing
configuration tests still assumed it was absent. They now explicitly inject the
placeholder to test refusal, additionally accept current approved configuration,
and verify CLI refusal at credentials validation with an empty environment.
Real/reserved/identical/malformed UUID rejection remains tested.

## Final verification / owner next step

Linux Node 24.16.0 / pnpm 10.30.1 and dependencies are under
`~/.cache/sales-refactor/`; source snapshot: `verify/`. Authoritative edits remain
in the Windows worktree. Rsync with `--delete`, excluding `.git`, `node_modules`,
`.wrangler`, `dist`, `.dev.vars`, `.env`, `.env.*`; no private credentials copied.

Recent focused logs in that directory:

- `owner-feature.log`: 3 new native Owner/reporting scenarios passed, including
  concurrent lifecycle changes, imports, stale Owner middleware and isolation.
- `owner-focus3.log`: 19 focused identity/bootstrap/demo/Bot scenarios passed.
- `owner-web-tests.log`: 28 Web tests passed, including debounce/races, combined
  form, Owner management visibility and more than 100 linked stock records.
- `owner-wrangler.log`: real local Wrangler upgrades both populated 0021 DBs,
  reapplies migration commands without replaying 0022, verifies rows/FKs/history.
- `owner-db-tests.log`: populated-schema preservation/rollback tests passed.
  Final full command logs in `~/.cache/sales-refactor/`:

| Required command            | Result                                  | Log                          |
| --------------------------- | --------------------------------------- | ---------------------------- |
| `pnpm typecheck`            | PASS, all workspaces                    | `owner-typecheck-final.log`  |
| `pnpm lint`                 | PASS                                    | `owner-lint-final.log`       |
| `pnpm format:check`         | PASS                                    | `owner-format-final.log`     |
| `pnpm -r --if-present test` | PASS, 334 tests                         | `owner-tests-final.log`      |
| `pnpm test:deployment`      | PASS, 213 tests                         | `owner-deployment-final.log` |
| `pnpm build:web:dev`        | PASS; existing large-chunk warning only | `owner-build-final.log`      |
| `git diff --check`          | PASS                                    | `owner-diff-final.log`       |

Workspace breakdown: contracts 26, database 24, Web 28, API 256. Total **547 tests,
zero failures/cancellations/skips/todos**. Actual populated local Wrangler upgrade/
non-replay is included in the DB count. Hono CLI batch independently passed
`/health` 200, `/products` 401 and demo-disabled `/auth/demo/accounts` 404 (3/3,
`owner-hono.log`). No remote credentials or services used.

Final additions cover same-token role/writability changes, caller abort composition,
legacy bookmarks across login, explicit reset with unchanged blank URL, safe
self-demotion with a second Owner, and bulk last-Owner rollback. The only final
whitespace diagnostic was CRLF on the new seed row; normalized the fixture to LF
and independently asserted its sole semantic change from main is that Owner row.
Applied migrations remain byte-unchanged. Delivery inventory was checked against
all changed paths. Final doc-only fixes removed obsolete Bot manual first-Admin
setup/0018 rollout guidance and updated Web/demo counts and writable semantics.

See [delivery report and exact file inventory](owner-reporting-delivery.md) and
[current feature/permission/activation runbook](owner-reporting.md). Local
implementation is complete; there is no missing-UUID implementation blocker.
Do not execute remote activation or commit/push. Remaining owner gates are actual
resource attestation, independently verified backups/restore/capacity, enforced
writer freeze, approved migrations/deployments and live browser/Telegram
acceptance. Unsafe bootstrap evidence deliberately requires audited operator
recovery. No agent-issued production approval or automatic rollback is implied.
