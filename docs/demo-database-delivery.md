# Dedicated demo D1 — delivery report

> Historical refactor checkpoint. Latest main now supplies the demo UUID; the
> current [Owner/reporting release runbook](owner-reporting.md) supersedes missing-
> UUID, first-Admin and standalone stock-page guidance. No remote activation is
> implied by either delivery report.

## Delivery status

Implementation and disposable-local verification are complete; remote activation
is **not** complete or authorized. The owner UUID for `sales-visit-demo` remains
`<DEMO_DATABASE_UUID>`. Active remote deployment/maintenance refuses it.

No remote migration, transfer, cleanup, seed/refresh/reset, resource creation,
deployment, commit or push was performed. The production-critical
`sales-visit-dev` DB and reserved `sales-visit` DB were not changed by these tools.
Worker names, public URLs, service bindings and webhook topology are retained.

Current procedure: [operator runbook](demo-database.md). Persistent verification
checkpoint: [progress](demo-database-refactor-progress.md). Architectural rationale:
[ADR-0007](adr/0007-account-realms-and-dedicated-demo-d1.md).

## What was completed

- One schema/migration history and shared business services, with request-scoped
  real DB / dedicated DEMO_DB selection. Live credentials, role/status, ownership,
  assignments and expiry determine authority; browser realm fields, fixture labels
  and deployment names cannot select a database or grant permissions.
- Web credentials are looked up in one realm only. Telegram sender identity stays
  separate from the effective persona, with fail-closed routing generations,
  tombstones and locally stored sessions/drafts. No cross-DB transaction assumed.
  Real temporary Bot credentials are revoked atomically when installing the demo
  route, and stale real issuance is blocked. Unrelated browser sessions survive.
- Existing Admin/Supervisor/SF business operations work in demo with normal role
  restrictions. Demo Admin sandbox identity lifecycle/import uses the same business
  validators; sandbox references cannot become Telegram recipients or identities.
- Selected-DB routing covers raw reads, writes/batches, catalog, users/SF/outlets,
  assignments, planning, reporting/wizard/stock, summaries, audits, receipts and
  export. Demo queries no longer depend on fixture provenance or `demo_only` tags;
  real legacy compatibility filtering stays until separately verified cleanup.
- Web/Bot read the same persisted records and master data per realm. Native tests
  exercise identical IDs in both databases, independent catalog/idempotency,
  persisted report IDs/details/stock/summary/export, Admin approval/enable/disable/
  role changes and Bot-created/updated Outlets/schedules visible on Web.
- Focus/visibility/reconnect freshness, account/realm/role/link/generation cache
  scoping, stale in-flight rejection and existing mutation invalidation retained.
  No polling, refresh buttons, new layout/theme or strict push-sync claim.
- Guarded shared migrations, immutable resumable transfer, independent canonical
  verification, separate real-source cleanup, demo seed/refresh and audit-retaining
  reset. Native D1 rehearsal includes changed/custom records, retries, retained
  real audits/identities/products/business data and valid FKs. Snapshot counts
  reject truncation; opaque legacy bytes/nullable values are preserved, not fixed.
- Active deployment checks exact independent targets, existing Workers/service
  binding, origins/OIDC/rate limiters/first Admin and flags. Generated active Worker
  types include DEMO_DB. Reserved future validation/configuration is not weakened.
- Verified first-Admin bootstrap and automatic Telegram login remain. No rewrite of
  migration 0020, no public bootstrap/credential endpoint and no permanent
  configured-ID privilege override.

## Verification

The exact final command results and durable Linux log locations are recorded in
[the checkpoint](demo-database-refactor-progress.md). Required checks are:
`pnpm typecheck`, `pnpm lint`, `pnpm format:check`,
`pnpm -r --if-present test`, `pnpm test:deployment`, `pnpm build:web:dev`,
`git diff --check`.

Linux is authoritative for the platform-dependent process/symlink/signal suite.
Untouched baseline passed 207/207 there; the 12 pre-existing Windows-specific
failures were reproduced rather than skipped or weakened. Existing API failures
also reproduced on Linux and were fixed through independent historical-period/
recurring-Outlet fixtures, not relaxed query or security assertions.

Hono CLI smoke tests passed for health, unauthenticated catalog protection, the
demo-disabled gate and public auth configuration. Native Windows focused suites
also passed for first Admin/OIDC sessions, dual-D1 isolation, sandbox Bot identity
administration and D1 maintenance rehearsal. No live OIDC popup or Telegram
acceptance is claimed by those automated checks.

## Remaining gates / limitations

1. Owner supplies the actual independent demo UUID and validates remote resource
   identity. No command creates a resource or accepts an invented UUID.
2. Owner approves backups and restore rehearsal for both DBs, enforces ingress/
   writer freeze, migrates both, reviews/applies/verifies transfer, deploys the
   existing Workers and completes manual acceptance before opening writers.
3. Cleanup is optional and separately confirmed only after transfer/archive
   verification. Legacy demo rows therefore remain in the real remote DB today;
   runtime separation only becomes live after the approved rollout.
4. Actual deployed config/secret provenance, Cloudflare behavior under live
   traffic, browser popup and Telegram end-to-end interactions remain unverified.
   Backup/restore/freeze fields are owner attestations, not proof manufactured by
   the tools. Local test evidence is explicitly synthetic.
5. Archives retain historical real actor references as non-authorizing JSON, not
   forged users or copied identity/session credentials. Archives survive reset;
   any later retention/export/purge requires a separate reviewed policy.
6. Oversized snapshots/fields exceeding D1/API limits fail closed. Do not bypass
   complete-row/count verification with partial exports; review capacity/paginated
   tooling for datasets outside those limits. No unbounded-size guarantee.
7. No automatic full rollback after opening demo writers: reconcile/export newer
   demo writes first. The runbook preserves prior versions and source data and
   avoids an unsafe automatic restore over real records.

No further code phase or remote action is queued automatically. The next action
is owner review/configuration and a separately approved maintenance window.

## File inventory

All changes remain uncommitted. Migration 0020, reserved Wrangler configurations,
existing login-form layout and dependency lockfile remain unchanged.

### New files

```text
apps/api/src/database-context.ts
apps/api/tests/bot-sandbox-admin.test.mjs
apps/api/tests/database-realms.test.mjs
apps/api/tests/demo-maintenance.test.mjs
apps/api/tests/helpers/dual-d1.mjs
apps/api/wrangler.local.jsonc
apps/web/src/features/auth/freshness.ts
apps/web/tests/realm-freshness.test.mjs
docs/adr/0007-account-realms-and-dedicated-demo-d1.md
docs/demo-database-delivery.md
docs/demo-database-refactor-progress.md
docs/demo-database.md
packages/db/migrations/0021_account_realms.sql
scripts/database-migrate.mjs
scripts/database-targets.mjs
scripts/demo-cleanup.mjs
scripts/demo-database.test.mjs
scripts/demo-reset.mjs
scripts/demo-transfer.mjs
scripts/fixtures/demo-refresh.mjs
```

### Modified files

```text
CONTEXT.md
README.md
apps/api/.dev.vars.example
apps/api/README.md
apps/api/package.json
apps/api/src/admin-sandbox.ts
apps/api/src/admin-users.ts
apps/api/src/bot-business.ts
apps/api/src/bot-service.ts
apps/api/src/catalog-reads.ts
apps/api/src/dashboard.ts
apps/api/src/demo-data.ts
apps/api/src/identity.ts
apps/api/src/index.ts
apps/api/src/operations.ts
apps/api/src/outlet-management.ts
apps/api/src/outlets.ts
apps/api/src/planning-access.ts
apps/api/src/read-scope.ts
apps/api/src/sales-force-management.ts
apps/api/src/schedules.ts
apps/api/src/summary.ts
apps/api/src/supervisor-assignments.ts
apps/api/src/telegram-demo.ts
apps/api/src/user-import.ts
apps/api/src/visit-export.ts
apps/api/src/visit-outlet-options.ts
apps/api/src/visit-outlet-scope.ts
apps/api/src/visit-reads.ts
apps/api/src/visits/wizard.ts
apps/api/src/web-auth.ts
apps/api/src/web-schedules.ts
apps/api/tests/admin-sandbox-export.test.mjs
apps/api/tests/bot-callback-webhook.test.mjs
apps/api/tests/bot-help.test.mjs
apps/api/tests/bot-visits.test.mjs
apps/api/tests/business-demo.test.mjs
apps/api/tests/demo-auth.test.mjs
apps/api/tests/demo-data-sync.test.mjs
apps/api/tests/demo-visit-simulation.test.mjs
apps/api/tests/demo-writable.test.mjs
apps/api/tests/sales-summary.test.mjs
apps/api/tests/telegram-demo.test.mjs
apps/api/tests/visit-outlet-scope.test.mjs
apps/api/wrangler.dev.jsonc
apps/bot/package.json
apps/bot/src/business/commands.ts
apps/bot/src/registration/commands.ts
apps/bot/src/registration/help.ts
apps/web/src/app/layouts/dashboard-layout.tsx
apps/web/src/features/auth/session.ts
apps/web/src/features/user-management/page.tsx
docs/adr/0005-cloudflare-first-deployment.md
docs/ci-cd.md
docs/demo-admin-and-visit-export.md
docs/demo-environment.md
docs/demo-refresh-diagnostics.md
docs/demo-visit-simulation.md
docs/demo-writable-reporting.md
docs/deployment.md
docs/first-admin-and-login-delivery.md
docs/sales-workspace.md
docs/telegram-demo-mode.md
docs/web-auth.md
package.json
packages/contracts/src/identity.ts
packages/db/IDENTITY.md
packages/db/README.md
packages/db/src/schema.ts
scripts/ci/targets.mjs
scripts/demo-environment.mjs
scripts/demo-environment.test.mjs
scripts/demo-refresh-execution.mjs
scripts/demo-refresh-execution.test.mjs
scripts/demo-refresh-reconciliation.test.mjs
scripts/demo-refresh-wrangler.test.mjs
scripts/demo-refresh.mjs
scripts/demo-refresh.test.mjs
scripts/dev-sandbox-config.mjs
scripts/dev-sandbox-config.test.mjs
```
