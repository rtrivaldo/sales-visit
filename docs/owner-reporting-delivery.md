# Owner and combined reporting — delivery report

## Status by phase

Based on clean `main`/`origin/main` `a947aae`; latest main was fetched again and
remained unchanged. Changes are uncommitted and ready for review. Remote rollout
is not authorized or claimed. Current procedure: [feature/operator runbook](owner-reporting.md).
Persistent results: [implementation checkpoint](owner-reporting-progress.md).

| Phase                        | Local delivery                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------ |
| 1 Inspection                 | Complete; original schema/configuration/history and related paths audited      |
| 2 Combined reporting         | Shared atomic operation, optional Web stock and durable Bot flow               |
| 3 Visit detail               | Redundant card removed; missing-value explanation once; complete stock/history |
| 4 Standalone stock pages     | Components/navigation removed; authorized legacy redirects retained            |
| 5 Debounce                   | Shared 300ms search, immediate text, cancellation/race/reset protection        |
| 6 Owner authorization        | Shared capabilities, protected accounts and serialized per-realm invariant     |
| 7 Schema                     | New 0022; populated-data/FK/index/view preservation and rollback tested        |
| 8 Bootstrap                  | Fresh Owner and strictly evidenced original Admin upgrade; Demo Owner          |
| 9 Role UI/Bot                | Owner choices/filters/labels/help/commands and sandbox notification isolation  |
| 10 Expired demo              | Explicit expired/legacy/unavailable/active messages without real fallback      |
| 11 Realm/channel consistency | Same persisted IDs/values per realm; separate DBs/catalogs/credentials         |
| 12 Maintenance               | Owner-compatible migrations/fixtures/reset/transfer/cleanup/config guards      |
| 13 Automated coverage        | Contract, UI, native D1, Bot, populated SQLite and actual local Wrangler       |
| 14 Final checks              | All seven pass; 547 tests, zero failures/skips; Hono smoke 3/3                 |
| 15 Delivery                  | README/domain/auth/database/deployment docs, runbook, matrix and inventory     |

## Migration and initialization

`0022_owner_role.sql` extends users/demo audit CHECKs and both draft step CHECKs,
adds `first_owner_bootstrap`, last-active-Owner triggers and a guarded demo-only
maintenance state. The affected users dependency graph is copied/restored in
FK order without disabling enforcement. Official rows/indexes/views/receipts and
history remain; shadow tables do not remain. Drizzle declarations/current snapshot
and missing manual journal entries are synchronized. Applied SQL 0000–0021 is not
rewritten. Repeated actual local Wrangler migration commands do not replay 0022.

Use `ID_TELEGRAM_OWNER_PERTAMA=871331604`. Fresh verified initialization creates
Owner/user/identity/receipt/audit atomically. Original Admin upgrade requires all
four matching trusted inputs: configured ID, old receipt, verified identity and
same active Admin. It preserves original IDs/links/history/receipt, appends one
promotion audit and new receipt, then permanently closes bootstrap. No login/env
change re-promotes a demoted/disabled account or appoints another Owner. Unsafe
or missing evidence requires [audited operator recovery](owner-reporting.md#audited-operator-recovery-unsafe-evidence).

## Reporting behavior

One form submits Visit with optional existing StockReport payload. Selected Outlet
and authenticated reporter/SF are reused; no duplicated selectors or visit metrics.
Unchecked creates only Visit; checked requires valid nonempty unique product rows,
including valid zero quantities. One selected-D1 batch persists Visit/report/items/
audits, with deterministic server IDs and canonical idempotency recovery. Late
stock failures roll back the Visit too. Success opens the persisted Visit detail.

The same operation serves Telegram after **Ya / Lewati**. Drafts/revisions/TTL/
callbacks/cancellation and old receipt recovery remain; simulation never writes
business records. Full product quantities and IDs appear in confirmation/detail.
Web and Bot read the same stored reports, never copies into both databases.

Notes/follow-up moved into remaining information. Missing historical values stay
missing, distinct from zero/false. Web uses bounded stock pages with accessible
load-more; historical unlinked reports stay inside Visits without fabricated links.

## Role matrix / Demo Owner

| Capability                        | Owner                           | Admin    | Supervisor          | SF                          |
| --------------------------------- | ------------------------------- | -------- | ------------------- | --------------------------- |
| Administrative resources          | All existing Admin capabilities | Retained | Existing team reads | Existing own/assigned reads |
| Approve/import normal roles       | Yes                             | Yes      | No                  | No                          |
| Assign Owner                      | Yes                             | No       | No                  | No                          |
| Reduce protected Admin            | Yes                             | No       | No                  | No                          |
| Control another Owner             | Yes, last-active invariant      | No       | No                  | No                          |
| Visit + optional stock submission | SF attribution remains required | No       | No                  | Assigned Outlet/own SF      |

Inactive accounts have no permissions. Final role/status/ownership/association and
last-Owner decisions execute in the same serialized D1 transaction; triggers also
prevent bulk removal of all active Owners. Counts are independent per realm and
legacy unlinked demo users cannot satisfy real ownership. Imports/sandbox creation
and stale middleware cannot elevate Admin to Owner. No new deletion endpoint.

Fixture **demo-owner-01 / Pemilik Demo**, active Owner, has no real Telegram
association or SF link and never uses the real bootstrap Telegram ID. Web/Bot
pickers expose it. Existing 20 personas remain (21 total). Reconciliation retains
modified/conflicting data; reset restores the Owner, invalidates demo credentials
and retains audit archives. No real reset is introduced.

## Searches and routes

Shared debounce hooks/component cover Users (visible names/IDs/Telegram/sandbox),
SF master/directory, Outlets, schedules, Visit history, product directory/selection
and Supervisor assignment search. Inputs are immediate, effective work 300ms,
pagination resets and timers clean up. Explicit reset/entity/scope changes cancel
pending text; non-search controls remain immediate. Product requests ignore late
responses. The real API helper now composes caller cancellation with its timeout
and rejects data after role/write-permission changes even with the same token.

Removed stock creation/detail components and stock sidebar/mobile entries. Legacy
`/stock-reports/new` → `/visits/new`; stock listing/directory aliases → Visits
historical section; authorized stock details → linked Visit or historical section.
Legacy bookmarks survive login safely. Stock APIs/tables/metrics remain.

## Automated verification

Final supported Linux results are recorded in
[the checkpoint](owner-reporting-progress.md). The required command set is
`pnpm typecheck`, `pnpm lint`, `pnpm format:check`,
`pnpm -r --if-present test`, `pnpm test:deployment`, `pnpm build:web:dev`,
`git diff --check`. Full tests currently cover 547 cases (26 contracts, 24 DB,
28 Web, 256 API, 213 deployment), with no skipped assertions. Hono CLI additionally
verifies health, protected catalog and demo-disabled behavior (3/3).

Tests preserve old meaningful security/data assertions. Changes in old fixtures
are explicit Lewati steps, the additional deterministic Owner count, historical
pre-Owner fixtures and current known UUID versus deliberately injected placeholder.
Trigger-aware migration parsing replaces naïve semicolon splitting. The seed's LF
normalization was independently checked: its only semantic change is the Owner row.
No dependency/lockfile change or new framework was needed.

## Remaining owner gates / limitations

- No remote migrations, resets, seed/refresh, transfer/cleanup, deployment, webhook
  changes, commits or pushes were performed. Reserved `sales-visit` is untouched.
- Actual active resource metadata, live traffic, OIDC popup and Telegram end-to-end
  acceptance remain owner-controlled/unverified. UUIDs exist in configuration;
  there is no longer a missing-UUID implementation blocker.
- Follow the [exact owner commands/order](owner-reporting.md#owner-controlled-activation--not-executed):
  backups/restore/capacity and enforced ingress freeze, validate, migrate both DBs,
  inspect/reconcile Demo Owner, deploy existing API/Bot/Web, verified original-owner
  login/upgrade, acceptance, then reopen writers. Optional legacy cleanup remains
  separately gated; do not run it merely to upgrade roles.
- Unsafe bootstrap evidence intentionally fails closed. No guessed receipt,
  arbitrary env-ID promotion or public recovery bypass exists.
- Legacy historical deep links may require paging after redirect. Unpaged API
  consumers should use explicit stock paging for large records. Existing D1/API
  limits and migration temporary-capacity requirements remain, not an unlimited-
  dataset guarantee. No strict real-time push or automatic unsafe rollback.
- The existing Web large-chunk build warning remains non-blocking. Do not roll
  back unaware binaries after Owner/new draft data without the reviewed plan.

## Added files

```text
apps/api/tests/owner-reporting.test.mjs
apps/web/src/components/debounced-search-input.tsx
apps/web/src/components/ui/checkbox.tsx
apps/web/src/features/stock-reports/components/report-history.tsx
apps/web/src/features/stock-reports/components/visit-stock-fields.tsx
apps/web/src/hooks/use-debounce.ts
apps/web/tests/search-debounce.test.mjs
docs/adr/0008-owner-and-coordinated-stock-entry.md
docs/owner-reporting-delivery.md
docs/owner-reporting-progress.md
docs/owner-reporting.md
packages/contracts/tests/owner-permissions.test.mjs
packages/db/migrations/0022_owner_role.sql
packages/db/migrations/meta/0022_snapshot.json
packages/db/tests/owner-migration.test.mjs
packages/db/tests/owner-wrangler.test.mjs
```

## Modified files

```text
CONTEXT.md
README.md
apps/api/.dev.vars.example
apps/api/README.md
apps/api/seeds/demo.sql
apps/api/src/admin-sandbox.ts
apps/api/src/admin-users.ts
apps/api/src/bot-service.ts
apps/api/src/database-context.ts
apps/api/src/demo-auth.ts
apps/api/src/identity.ts
apps/api/src/index.ts
apps/api/src/operations.ts
apps/api/src/outlet-management.ts
apps/api/src/planning-access.ts
apps/api/src/read-scope.ts
apps/api/src/sales-force-management.ts
apps/api/src/schedules.ts
apps/api/src/summary.ts
apps/api/src/supervisor-assignments.ts
apps/api/src/telegram-demo.ts
apps/api/src/user-import.ts
apps/api/src/visit-reads.ts
apps/api/src/visits/demo-store.ts
apps/api/src/visits/wizard.ts
apps/api/src/web-auth.ts
apps/api/tests/admin-operation.test.mjs
apps/api/tests/admin-sandbox-export.test.mjs
apps/api/tests/admin-users.test.mjs
apps/api/tests/api.test.mjs
apps/api/tests/bot-callback-webhook.test.mjs
apps/api/tests/bot-planning.test.mjs
apps/api/tests/bot-sandbox-admin.test.mjs
apps/api/tests/bot-visits.test.mjs
apps/api/tests/database-realms.test.mjs
apps/api/tests/demo-auth.test.mjs
apps/api/tests/demo-data-sync.test.mjs
apps/api/tests/demo-maintenance.test.mjs
apps/api/tests/demo-visit-simulation.test.mjs
apps/api/tests/demo-writable.test.mjs
apps/api/tests/feature-updates.test.mjs
apps/api/tests/first-admin-bootstrap.test.mjs
apps/api/tests/helpers/dual-d1.mjs
apps/api/tests/identity.test.mjs
apps/api/tests/outlet-management.test.mjs
apps/api/tests/planning.test.mjs
apps/api/tests/sales-force-management.test.mjs
apps/api/tests/sales-summary.test.mjs
apps/api/tests/supervisor-assignments.test.mjs
apps/api/tests/telegram-demo.test.mjs
apps/api/tests/visit-outlet-scope.test.mjs
apps/api/tests/web-auth.test.mjs
apps/api/wrangler.dev.jsonc
apps/api/wrangler.local.jsonc
apps/bot/README.md
apps/bot/src/business/commands.ts
apps/bot/src/demo/commands.ts
apps/bot/src/registration/commands.ts
apps/bot/src/registration/help.ts
apps/bot/src/visits/commands.ts
apps/web/README.md
apps/web/src/app/components/breadcrumb-config.ts
apps/web/src/app/components/navigation.ts
apps/web/src/features/auth/components/demo-login.tsx
apps/web/src/features/auth/pages/workspace-page.tsx
apps/web/src/features/auth/session.ts
apps/web/src/features/directory/pages/directory-page.tsx
apps/web/src/features/outlets/lib/outlet-data.ts
apps/web/src/features/outlets/pages/outlet-detail-page.tsx
apps/web/src/features/outlets/pages/outlets-page.tsx
apps/web/src/features/overview/components/admin-getting-started.tsx
apps/web/src/features/overview/pages/overview-page.tsx
apps/web/src/features/sales-force-management/page.tsx
apps/web/src/features/stock-reports/components/stock-report-card.tsx
apps/web/src/features/stock-reports/components/stock-report-fields.tsx
apps/web/src/features/supervisor-assignments/pages/assignments-page.tsx
apps/web/src/features/user-management/action-dialog.tsx
apps/web/src/features/user-management/data.ts
apps/web/src/features/user-management/demo-dialog.tsx
apps/web/src/features/user-management/import-dialog.tsx
apps/web/src/features/user-management/page.tsx
apps/web/src/features/visits/lib/visit-reads.ts
apps/web/src/features/visits/pages/new-visit-page.tsx
apps/web/src/features/visits/pages/schedules-page.tsx
apps/web/src/features/visits/pages/visit-detail-page.tsx
apps/web/src/features/visits/pages/visits-page.tsx
apps/web/src/router.tsx
apps/web/tests/feature-updates.test.mjs
apps/web/tests/realm-freshness.test.mjs
apps/web/tests/sales-workflow.test.mjs
docs/demo-database-delivery.md
docs/demo-database-refactor-progress.md
docs/demo-database.md
docs/demo-environment.md
docs/deployment.md
docs/first-admin-and-login-delivery.md
docs/sales-workspace.md
docs/web-auth.md
packages/contracts/src/identity.ts
packages/contracts/src/summary.ts
packages/contracts/src/visit-wizard.ts
packages/db/IDENTITY.md
packages/db/README.md
packages/db/migrations/meta/_journal.json
packages/db/src/schema.ts
scripts/database-migrate.mjs
scripts/demo-database.test.mjs
scripts/demo-refresh-preflight.mjs
scripts/demo-refresh-reconciliation.test.mjs
scripts/demo-reset.mjs
scripts/dev-sandbox-config.mjs
scripts/dev-sandbox-config.test.mjs
scripts/verify-d1.test.mjs
```

## Removed components

```text
apps/web/src/features/stock-reports/pages/stock-detail-page.tsx
apps/web/src/features/stock-reports/pages/stock-entry-page.tsx
```
