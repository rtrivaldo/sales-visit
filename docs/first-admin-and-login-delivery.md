# First Admin and Telegram login — partial delivery

> Owner supersedes first-Admin initialization in migration 0022. Follow the
> [current verified upgrade and recovery procedure](owner-reporting.md), preserving
> the original receipt as evidence. Old variable/role/setup instructions below are
> historical; automatic one-action Telegram login remains unchanged.

> Historical delivery at `bdbae32`. Its authentication work is preserved by the
> subsequent [dedicated database refactor](demo-database.md). The remaining-work
> list and old command warnings below describe that earlier checkpoint, not the
> current implementation. Current verification is tracked in
> [the progress document](demo-database-refactor-progress.md).

## Status / scope

This change is **not the requested dedicated-demo-database cutover**. Do not
interpret it as verification of database isolation, full Demo Admin parity, or
live Web/Telegram synchronization. It implements the first-Admin initialization
and automatic Telegram login preparation portions only.

Reviewed baseline: `main` and fetched `origin/main`, commit `1cda657`. The working
tree was clean before implementation. No Worker, domain, callback, Telegram Bot,
service binding, or remote resource was created or renamed. No remote migration,
transfer, cleanup, seed, refresh, reset, deployment, commit, or push was performed.

## Repository findings

- The existing active API configuration names `sales-visit-api-dev`; its real
  `DB` is `sales-visit-dev`, UUID `66aadb98-21f9-413e-8646-7347555b2268`.
  Despite the suffix, this is production-critical.
- The reserved configuration `apps/api/wrangler.jsonc` names `sales-visit`.
  It is unchanged and must not be used for remote operations for this task.
- Demo authentication, Web sessions, Telegram persona routing, SQL authorization
  guards, draft state, provenance and fixture reconciliation currently share
  `DB`. Products remain shared. Business code directly accesses `env.DB`.
- Bot administration deliberately denies demo writes in `bot-service.ts`.
  Adding another binding alone would neither route these operations nor give
  demo administrative parity.
- Web and Telegram already share visit operations, but that does not prove the
  requested two-realm synchronization scenarios.
- Existing seed/refresh tooling still targets the old shared database. **Do not
  execute remote demo seed/refresh commands against `sales-visit-dev`.** Those
  workflows require the remaining cutover work before further remote use.

## Implemented authentication architecture

`IdentityOperations` remains the shared identity implementation. Its optional
`BootstrapEnvironment` is passed only by the real Web authentication adapter and
the capability-protected Bot service. There is no new public bootstrap endpoint
or RPC method. `bootstrapVerifiedTelegram` is internal and must always receive
real `DB`, never a demo business database.

For Web, JOSE signature/issuer/audience/expiry validation and atomic nonce-bound,
one-use challenge consumption run **before** initialization. Browser-supplied
profile IDs cannot call initialization. For Telegram, the existing trusted Bot
service-binding boundary supplies the verified sender; demo routing still takes
precedence, so a selected demo persona does not invoke real identity bootstrap.

Active deployment configuration:

```env
ID_TELEGRAM_ADMIN_PERTAMA=871331604
APP_ENV=staging
DEMO_AUTH_ENABLED=true
DEMO_WRITE_ENABLED=true
```

The first value is added to `apps/api/wrangler.dev.jsonc`. The other values are
preserved, not newly interpreted as proof of database isolation. Local testing
can set the same first-Admin variable in the private API `.dev.vars` file.
Absent/empty first-Admin configuration disables automatic initialization. A
malformed nonempty value fails closed. The reserved future configuration receives
no bootstrap setting.

### One-time behavior and conflicts

- A verified matching Telegram sender with no existing identity can create a new
  active Admin only if no real Admin exists and no initialization receipt exists.
  A disabled real Admin also closes initialization; this is not recovery.
- The existing `demo_owned_user_ids` classification excludes independently known
  legacy demo Admins from the real-Admin existence check. Ownership metadata is
  not removed during this partial delivery.
- User, exact decimal-text Telegram identity, singleton receipt and registration
  audit commit in one serialized D1 batch. A fresh opaque UUID is the User ID.
- Migration `0020_first_admin_bootstrap.sql` adds a restrictive-FK singleton
  receipt. The same shared schema declares it in `packages/db/src/schema.ts`.
  Old migration files are unchanged.
- Repeated/concurrent Web and Bot logins resolve the same User. Successful
  initialization writes one `access_audit` registration event with
  `after_state.bootstrap=1`; it never continually promotes an account.
- An already active Admin with that identity is preserved unchanged. A different
  existing real Admin closes initialization, and normal registration/login
  applies to the configured sender.
- A matching existing pending, disabled, rejected or non-Admin identity is not
  silently promoted or relinked. Operators must inspect the identity and receipt
  and use reviewed, audited recovery. Web returns a generic Indonesian operator
  error; server diagnostics contain no token or profile payload.
- Preserve the initialization receipt through backup/restore and any future
  audit-retention work. Do not delete it to re-enable bootstrap.

## Telegram login UX

`apps/web/src/features/auth/components/login-form.tsx` now prepares configuration,
fresh challenge and SDK automatically on mount. Its primary button displays
`Memuat...` while unavailable, then `Masuk dengan Telegram`. The old preparation
button is gone. No automatic redirect/popup is initiated by preparation.

A per-component in-flight Promise survives Strict Mode effect replay, deduplicates
initialization, and is discarded on settlement. A real remount obtains a fresh
challenge. Expiration refreshes preparation in the background; failed/cancelled
attempts also obtain a fresh challenge. Initialization errors retain Indonesian
recovery text and can be retried through the primary action or `Coba lagi`.

The SDK is invoked synchronously inside the explicit click, preserving browser
user activation. Synchronous guards prevent duplicate login attempts, callback
completion is single-use, and attempt generations reject stale callbacks. The
existing OIDC proof/nonce/challenge verification remains unchanged. No new OAuth
redirect, callback URL, state, PKCE implementation or credential format is added.
The existing Demo Login component and theme/layout components are retained.

## Migration and deployment instructions

These are operator instructions, **not operations executed by this change**.
Rehearse migration locally without real data:

```bash
pnpm db:migrate:local
```

Before any eventual active deployment, review all pending migrations, obtain and
verify an owner-approved backup/recovery checkpoint of `sales-visit-dev`, confirm
the exact UUID above, then follow the existing guarded active command:

```bash
pnpm db:migrate:dev
pnpm deploy:api:dev
pnpm deploy:bot:dev
pnpm deploy:web:dev
```

Do not run `db:migrate:remote` (or its currently misspelled script key) or the
reserved `sales-visit` configuration. Do not run any demo seed, refresh, reset,
transfer or cleanup remotely as part of this partial delivery. There are no new
transfer/reset commands to execute.

## Verification

Automated local tests added:

- `apps/api/tests/first-admin-bootstrap.test.mjs`: signed Web-first login and
  trusted Bot-first registration, same persisted account, pending-list permission,
  concurrent/repeated initialization, malformed/unsigned browser input, different
  sender, existing identity conflict, existing Admin, disabled initialized
  account, malformed configuration, singleton counts and FK integrity.
- `apps/web/tests/telegram-login.test.mjs`: actual React rendering using existing
  happy-dom/esbuild dependencies, Strict Mode deduplication, disabled loading
  button, one explicit popup action, duplicate-click/callback suppression,
  automatic fresh challenge after callback failure, initialization retry,
  expired preparation rejection, remount freshness and background renewal.

These tests do not use live Telegram or remote D1. The Bot adapter is tested
in-process here; the existing suite separately exercises the service-binding
transport. Live role-specific command menus and browser popup policies require
manual verification.

### Executed local check results

| Command                     | Result                                            |
| --------------------------- | ------------------------------------------------- |
| `pnpm typecheck`            | Pass, including generated Worker type checks      |
| `pnpm lint`                 | Pass                                              |
| `pnpm format:check`         | Pass                                              |
| `pnpm -r --if-present test` | Contracts 24/24, DB 20/20, Web 21/21; API 244/247 |
| `pnpm test:deployment`      | 195/207 pass                                      |
| `pnpm build:web:dev`        | Pass; existing large-chunk warning remains        |
| `git diff --check`          | Pass                                              |

All added bootstrap cases (9 including the parent test) and login cases (4) pass.
The API failures are `bot-visits.test.mjs`'s Web history assertion and its parent,
and `sales-summary.test.mjs`'s latest-visit assertion. Both assertions reproduce
on an untouched `git archive HEAD` snapshot of `1cda657` using disposable D1.
All 12 deployment-suite failures also reproduce on that baseline, with the same
195/207 result. They include platform-sensitive subprocess/path/signal behavior
and Windows symlink permission failures. No assertions were weakened or skipped.
These suites are **not green**; baseline reproduction is not a release approval.

Hono CLI route inspection also succeeded. Browser component tests use existing
happy-dom dependencies, not real Telegram or browser popup-policy verification.

### Changed files

Modified:

- `apps/api/.dev.vars.example`
- `apps/api/src/bot-service.ts`
- `apps/api/src/identity.ts`
- `apps/api/src/web-auth.ts`
- `apps/api/wrangler.dev.jsonc`
- `apps/web/src/features/auth/components/login-form.tsx`
- `docs/web-auth.md`
- `packages/db/IDENTITY.md`
- `packages/db/src/schema.ts`

New:

- `apps/api/tests/first-admin-bootstrap.test.mjs`
- `apps/web/tests/telegram-login.test.mjs`
- `packages/db/migrations/0020_first_admin_bootstrap.sql`
- `docs/first-admin-and-login-delivery.md`

No files, ownership columns, scope views or existing migrations were removed.
Demo Admin capabilities, business cache behavior and deployment validators remain
unchanged; no new synchronization behavior is claimed.

### Manual checklist

- [ ] Rehearse migrated disposable DB with no real Admin and verified owner login.
- [ ] Web-first and Bot-first login show the same active Admin User ID.
- [ ] Repeat login does not create another User, identity, receipt or audit.
- [ ] Existing Admin and conflicting identity require the documented safe path.
- [ ] `/start`, `/help`, `/me` and administrative command menus reflect Admin.
- [ ] Login auto-prepares with no old preparation button, in both themes/mobile.
- [ ] One explicit click opens Telegram in a real browser; blocked-popup recovery.
- [ ] Reload, expiry, cancel, network failure and stale callback behavior.
- [ ] Demo persona selection remains separate from the real owner identity.

## Backup and rollback

No remote backup was taken or claimed. Before an eventual remote migration,
record the owner-approved D1 recovery checkpoint and verify recovery into an
independent disposable target. Do not restore over the real DB without separate
operator review and a maintenance plan.

The migration is additive. Application rollback can leave the receipt table in
place; do not drop it or remove initialized identities/audits. Unset the bootstrap
variable to disable initialization without changing business data. Preserve an
already initialized Admin rather than trying to reverse privileges by deleting
records. If a receipt/identity conflict occurs, stop and investigate; do not
promote a pending account through an ad-hoc script. No automatic rollback or
cross-database transaction is implemented.

## Remaining work / release blockers for the full request

1. Manually provision `sales-visit-demo`; configure its owner-supplied UUID as
   `DEMO_DB` alongside unchanged real `DB`. Reject absent/invalid/equal/reserved
   UUIDs before remote deployment. This binding is **not added here** because
   runtime/session routing has not been cut over.
2. Implement the centralized authenticated request/RPC database context and audit
   every direct DB reference, including raw SQL, batches, imports and exports.
3. Redesign Web realm credentials and Telegram control-plane routing without
   cross-database FK/transaction assumptions; invalidate legacy sessions safely.
4. Route all business services and products to the selected DB; retain real
   query compatibility filters until verified legacy source cleanup.
5. Remove obsolete ownership authorization restrictions only after that routing
   is verified; implement sandbox-safe demo identity/admin parity in Telegram.
6. Implement guarded transfer, canonical verification, resume, source-cleanup,
   dedicated demo migration/seed/refresh/reset and deployment validation.
7. Verify two-DB isolation with identical IDs, audit/idempotency separation and
   complete shared Web/Bot visit, stock and master-data scenarios.
8. Implement/verify account-scoped cache invalidation/freshness across interfaces.
9. Update old shared-demo architecture documentation only when the actual cutover
   is implemented; do not describe the target architecture as current behavior.

The existing one-binding deployment validator and commands are unchanged. They do
not yet validate or enable a dual-database deployment. This document intentionally
supersedes any implication that the entire requested refactoring is complete.
