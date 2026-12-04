# Dedicated demo database refactor — implementation checkpoint

> Historical checkpoint for the completed D1 refactor. Current work and actual
> configured UUIDs are tracked in [Owner/reporting progress](owner-reporting-progress.md).
> Old missing-UUID/first-Admin gates below describe that earlier baseline.

## Baseline and non-negotiable boundaries

- Started from clean `main` = fetched `origin/main`, `bdbae32`; fetched again
  during implementation with no newer main revision. No unrelated initial edits.
- Read `first-admin-and-login-delivery.md` first. Preserved migration 0020,
  verified first-Admin initialization and automatic one-action Telegram login.
- Production-critical real DB: `sales-visit-dev`, binding DB,
  `66aadb98-21f9-413e-8646-7347555b2268`.
- Demo: `sales-visit-demo`, binding DEMO_DB. Owner UUID remains unavailable;
  `<DEMO_DATABASE_UUID>` intentionally blocks remote deployment/maintenance.
- Existing Workers/URLs/service topology retained. Reserved `sales-visit`
  configuration/database is unchanged. No remote migration, transfer, cleanup,
  seed, refresh, reset, resource creation, deployment, commit or push performed.

## Phase checklist

- [x] 1 — Baseline/root causes, dual binding/local config/types, centralized context,
      independent migrated D1 test harness and exact target validation.
- [x] 2 — Realm-bound Web credentials and lookup; real bootstrap; Telegram routing
      tombstones/generations, local sessions/drafts, revocation and failure recovery.
- [x] 3 — All Web business adapters use `businessDatabase(c)`; RPC dispatch selects
      DB once per invocation. Raw queries, batches, imports/exports, audits and
      operation receipts use the selected database. Legacy real filters retained.
- [x] 4 — Demo role parity for existing Admin/Supervisor/SF business operations,
      sandbox identity lifecycle/import, direct Bot Outlet/schedule writes and
      truthful help/menu/read-only behavior. No fake real identities or outbound
      notifications to sandbox IDs. First-Admin/login regressions preserved.
- [x] 5 — Shared persisted Web/Bot visit/stock/master-data reads, role/assignment
      changes, summaries/export, independent catalogs, same-ID concurrent writes;
      focus/reconnect/visibility freshness and credential-scoped stale-response
      rejection. Existing WIB and mutation invalidation retained; no push/polling.
- [x] 6 — Guarded dependency-ordered immutable transfer, ambiguity/unique-key/FK
      checks, canonical verification, resumable stages, unchanged source snapshot,
      verified historical audit/draft archives, backup/freeze evidence gates.
- [x] 7 — Separate cleanup requiring fresh transfer/archive verification, exact
      source, confirmation, backup/freeze and full-row guards; real/reference data
      retained and independently compared afterward.
- [x] 8 — Shared real/demo migration commands, dedicated protected seed/refresh,
      explicit reset with retained audit archives and invalidated local sessions.
      Legacy shared/staging seed executors removed/disabled.
- [x] 9 — Active deployment validator checks both distinct DB UUID/name pairs,
      existing Workers/bindings, migrations, first Admin, OIDC/origins/limiters and
      flags. CI exposes it separately; reserved future policy is not weakened.
- [x] 10 — Final full supported Linux verification and delivery report/file
      inventory completed; owner-only remote activation gates remain below.

## Architecture decisions / implementation locations

- `apps/api/src/database-context.ts`: immutable `{realm,database,account}` context;
  binding/metadata validation fails closed. Database markers govern compatibility
  SQL only, not client identity, role or database selection. Real markers are
  checked too. No mutable global DB or Worker binding rewrites.
- `web-auth.ts`: one credential store selected by opaque token discriminator;
  hash/mode/live role/status/expiry/revocation validate authority there. No search
  across both stores. Bare legacy demo tokens are invalidated, not upgraded.
- `telegram-demo.ts`: sender/generation/expiry tombstones in real DB; business
  personas/local credentials/drafts in DEMO_DB. Interrupted switches remain
  pinned/expired. Logout revokes locally before clearing the route; unavailable
  demo DB never restores real permissions. Revocation is allowed with flags off.
- `bot-business.ts` reuses API business handlers with internal 30-second credentials,
  locally tagged for generation revocation and deleted after use. Multi-step
  tickets carry a consistency fence (not authorization) to reject realm/persona
  changes; internal demo identity steps pin the original validated generation.
  Real Bot temporary credentials are tagged separately from browser sessions:
  route installation atomically revokes them and their issuance rechecks the
  route/verified real identity in the same D1 statement.
- `bot-service.ts`: shared role/business operations, sandbox user lifecycle,
  bounded current-state lookup. Bot responses identify sandbox realm; notification
  code cannot mistake a numeric sandbox reference for a real Telegram recipient.
- Migration `0021_account_realms.sql`: shared metadata, routing, temporary session
  attribution and restricted maintenance archive. Existing business schemas and
  old ownership/provenance metadata remain; no duplicate demo business tables.
- Remaining direct Web `c.env.DB` references are real auth/challenges/bootstrap,
  real credential selection and the existing injectable in-process test seam.
  Real RPC branches use DB; demo branches receive the selected DEMO_DB.
- Business services, Admin modules, summaries, catalog/visit/report reads, planning,
  wizard, imports/exports and atomic write guards were audited/updated. Real wizard
  statements check real routing tombstones inside transactional mutation guards.

## Operational implementation and local rehearsal

New guarded tools: `database-targets.mjs`, `database-migrate.mjs`,
`demo-transfer.mjs`, `demo-cleanup.mjs`, `demo-reset.mjs`. Existing fixture builder,
provenance, refresh planner and guarded execution are reused against DEMO_DB.
Remote UUID/name attestation precedes SQL. Writes use pinned Wrangler file
execution; stages are bounded and retryable without overwrites. Confirmation for
refresh/transfer/reset is `sales-visit-demo`; real cleanup uses the stronger
`cleanup-legacy-demo:sales-visit-dev` confirmation. No arbitrary CLI target names.

`demo-maintenance.test.mjs` rehearses dry run → apply → verify → idempotent retry →
independently guarded cleanup → audit-retaining reset on two native disposable D1s.
It verifies real users/identities/audits/reference products/operational rows remain,
modified demo data transfers, no identities copy, schemas/FKs remain, and sessions
are invalidated. Backup evidence is a synthetic test fixture, not a live backup.

See [the current runbook](demo-database.md) for exact commands, manifest formats,
maintenance window, backup/restore attestation, source cleanup and rollback.
Historical milestone docs now point there rather than authorizing old targets.

## Verification results and root causes

Baseline deployment tests: 207/207 on isolated Linux; the former 12 Windows
failures reproduce only with Windows path/process/signal/symlink constraints.
No assertions were weakened or skipped. Existing API failures also reproduced on
Linux: a fixed report period collided with current-clock wizard reports, and an
end-of-day legacy visit could be later than the alleged latest recurring fixture.
Fixtures now use an independent historical period/outlet; actual query/security
assertions remain. Old shared-DB demo tests were ported to two independent DBs.

Final complete supported WSL/Linux verification (2026-12-02):

| Check                       | Result                                                             |
| --------------------------- | ------------------------------------------------------------------ |
| `pnpm typecheck`            | Pass, generated Worker types included                              |
| `pnpm lint`                 | Pass                                                               |
| `pnpm format:check`         | Pass                                                               |
| `pnpm -r --if-present test` | Contracts 24/24, DB 20/20, Web 24/24, API 251/251                  |
| `pnpm test:deployment`      | 213/213                                                            |
| `pnpm build:web:dev`        | Pass; existing large-chunk warning only                            |
| `git diff --check`          | Pass                                                               |
| Hono CLI batch              | 4/4: health, protected catalog denial, demo gate and public config |

The final run includes Demo Admin Bot approval/activation/role/Outlet/schedule
operations, real-Bot transition races, explicit active generated DEMO_DB types,
complete snapshot-count checks, opaque NUL-containing legacy identifiers,
unsupported-value/ambiguous-SF rejection and post-copy relationship checks. All
532 automated tests passed with zero failures or skips. Native Windows focused
checks additionally passed 44 first-Admin/OIDC/realm tests and the guarded tool
suite plus D1 maintenance rehearsal.

## Reproducible environment / durable logs

Authoritative worktree remains the Windows repository. Linux Node 24.16.0 and
pnpm 10.30.1 are installed **only** under `~/.cache/sales-refactor/`; `/tmp` proved
ephemeral across WSL restarts. The snapshot/dependencies are under `verify/` there.
Source sync excludes `.git`, `node_modules`, `.wrangler`, `dist`, `.dev.vars`,
`.env` and `.env.*`; no private credentials were copied. Add its
`runtime/node-v24.16.0-linux-x64/bin` and `pnpm/node_modules/.bin` to PATH to rerun.

Final logs under the same cache directory: `tests-final.log`,
`deployment-final.log`, `typecheck-final.log`, `lint-final.log`, `format-final.log`,
`build-final.log`, `diff-final.log`. The only build warning is the existing large
client chunk, not a failed build or new dependency.

## Exact next step / remaining owner gates

No local implementation phase remains. See the
[delivery report and full file inventory](demo-database-delivery.md).

The next action is **owner review**, not an automatic remote command: supply the
independent demo UUID, independently verify both backups/restoration and ingress
freeze, approve migrations/transfer/cutover, then perform live browser/Telegram
manual acceptance. Cleanup remains separately gated after verified transfer.
No live OIDC popup/Telegram acceptance or remote physical data isolation has been
claimed. Do not run those operations, commit or push automatically.
