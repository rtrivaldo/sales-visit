# Dedicated demo database — architecture and operator runbook

## Release status

This implements the two-database application and guarded maintenance workflows.
It does **not** provision or deploy Cloudflare resources, migrate remote databases,
transfer/delete remote records, or verify live Telegram/OIDC/browser behavior.
Latest main supplies demo UUID `d313490f-a701-4a14-bf4a-397d1ab00de5`.
Remote identity/backup/freeze/release approval still requires the owner. Missing
or placeholder UUIDs continue to fail validation. The current
[Owner and combined-reporting rollout](owner-reporting.md) additionally requires
migration 0022 in both DBs and supersedes first-Admin/stock-page instructions.

Baseline: clean `main` and fetched `origin/main`, `bdbae32`. The previous
[first-Admin/login delivery](first-admin-and-login-delivery.md) is preserved.
See [the persistent implementation checklist](demo-database-refactor-progress.md)
for verification results and any outstanding release gates.

## Database and deployment architecture

| Binding   | Database                                                    | Responsibility                                                                    |
| --------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `DB`      | `sales-visit-dev` (`66aadb98-21f9-413e-8646-7347555b2268`)  | Production-critical real business data and real authentication/control plane      |
| `DEMO_DB` | `sales-visit-demo` (`d313490f-a701-4a14-bf4a-397d1ab00de5`) | All demo business data, persona credentials, drafts, business audits and receipts |

The existing API, Bot and Web Workers remain `sales-visit-api-dev`,
`sales-visit-bot-dev`, and `sales-visit-dev`. Their URLs, domains, existing Bot,
webhook, OIDC callback and service-binding topology are not replaced. The reserved
`sales-visit` database/configuration remains unchanged and outside this rollout.
Do not use its remote migration/deployment commands.

Both active DBs receive the same `packages/db/migrations/` history and use the
same Drizzle business schema in `packages/db/src/schema.ts`. There are no parallel
`demo_users`, `demo_visits`, etc. Migration 0021 is additive: database metadata,
Telegram realm-routing tombstones, maintenance archive, and optional temporary
Bot-session attribution. Existing migrations, including 0020, are not rewritten.

The active API binding configuration is:

```json
{
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "sales-visit-dev",
      "database_id": "66aadb98-21f9-413e-8646-7347555b2268",
      "migrations_dir": "../../packages/db/migrations"
    },
    {
      "binding": "DEMO_DB",
      "database_name": "sales-visit-demo",
      "database_id": "d313490f-a701-4a14-bf4a-397d1ab00de5",
      "migrations_dir": "../../packages/db/migrations"
    }
  ]
}
```

Preserved/required active variables:

```env
APP_ENV=staging
ACCOUNT_REALM_MODE=dual-d1
DEMO_AUTH_ENABLED=true
DEMO_WRITE_ENABLED=true
ID_TELEGRAM_OWNER_PERTAMA=871331604
```

Existing Telegram client ID, exact Web origins and both native rate-limiter
bindings remain configured. Do not infer account realm from `APP_ENV`, Worker
names, IDs, suffixes, request body/query fields or arbitrary headers.

`wrangler.local.jsonc` is exclusively for `--local` execution. Its demo UUID
`00000000-0000-4000-8000-000000000002` is a disposable local sentinel, rejected
for remote use. Local API and Bot development select the matching existing `-dev`
Worker names so their local service binding connects.

## Authenticated database context

`apps/api/src/database-context.ts` defines `AccountRealm` and immutable,
request-scoped `DatabaseContext { realm, database, account }`.
`authenticateWeb()` resolves a live credential/account once and stores the
context in Hono variables. Business adapters use `businessDatabase(c)`; queries,
Drizzle batches, imports, exports, audits and operation receipts use that D1.
No global active DB or mutation of shared Worker bindings is used.

Remaining explicit real DB access is limited to verified OIDC/challenges,
first-Admin initialization, real session lookup, Telegram control-plane routing
and real RPC branches. The existing injectable `createApp` identity resolver is
an in-process test seam, not an Internet authentication mechanism.

A `database_metadata` singleton marks the dedicated demo DB during guarded setup.
It is a compatibility-query policy, **not** an authenticated realm selector.
Demo binding resolution additionally requires the approved mode/environment,
feature flag, independent binding and demo marker. Missing, aliased, uninitialized
or unavailable DEMO_DB never falls back to DB. Real requests remain available
when DEMO_DB fails.

Demo queries no longer require fixture ownership or `demo_only=1`; ordinary
unmarked business records are valid within the dedicated DB. Existing real
compatibility filters still exclude independently classified legacy demo graphs.
Ownership/provenance columns and scope views remain until separate verified
cleanup. Provenance is not a login or authorization credential.

## Web authentication and session isolation

- Real OIDC proof verification and one-use nonce-bound challenge consumption
  remain unchanged, using real DB only. First-Admin initialization remains in
  `IdentityOperations`, with atomic user/identity/receipt/audit and no repeated
  promotion. It now also rejects a demo database marker.
- Demo account choices and login eligibility come only from DEMO_DB. Browser
  input chooses an eligible persona, never a database binding or role.
- Real opaque tokens retain their existing bare 64-hex format. Demo tokens are
  `demo.<64 random hex>`. The discriminator selects **one credential store**;
  authorization requires the complete token hash, matching `demo_mode`, live
  account, expiry and revocation in that DB. Altering/stripping the discriminator
  does not create authority. Matching user IDs in both DBs are supported.
- Old bare demo credentials in the shared real DB are rejected. They are not
  searched in a second database or silently upgraded. Users must log in again.
- Switching demo browser accounts revokes the replaced demo credential locally.
  Role/status/association checks remain live. Browser and Telegram sessions are
  independent.
- The completed automatic `Memuat...` → `Masuk dengan Telegram` flow remains:
  Strict Mode deduplication, fresh challenges, expiry renewal, explicit popup
  activation, duplicate-click and stale-callback protection. No preparation
  button, credential shortcut, new OAuth redirect or secret is introduced.

## Telegram actor, persona, drafts and control plane

The existing verified Bot sender and trusted API Service Binding remain the
actor boundary. `TelegramDemo.resolve()` selects the effective persona from
DEMO_DB and validates its local session generation against a real-DB routing row.

Intentionally shared real-DB infrastructure:

- `telegram_realm_routes`: sender ID, opaque generation and timestamps only;
  no cross-database User FK and no real business permission grant.
- Legacy `telegram_demo_sessions` are consulted only as expired/fail-closed
  tombstones during cutover, never as a new demo business account source.

All new demo persona sessions and visit drafts reside in DEMO_DB. Login installs
a fail-closed route before issuing the local generation. Interrupted or concurrent
switches with mismatched generations require a fresh demo login, not real-account
fallback. An expired/invalid session remains a tombstone until explicit logout.
Real wizard SQL checks the tombstone again inside its transactional write guards.

Switching/logging out revokes locally tagged temporary Bot business credentials
and drafts without affecting unrelated browser sessions. Installing a demo route
also atomically revokes real Bot credentials in real DB; real Bot credential
issuance checks the route in the same D1 statement. A stale real preflight cannot
authorize a real mutation after switching to demo. Logout revokes the demo
session before removing the real routing row; if the demo DB is unavailable,
logout fails closed and may be retried. Revocation-only cleanup remains possible
when demo feature flags are disabled, but still requires the independent binding
and demo marker. There is no cross-database transaction guarantee: already
committed in-flight work is not rolled back across databases.

The Bot business adapter invokes shared API handlers with short-lived internal
credentials in the selected DB, deletes them after use, and never returns them to
Telegram. Demo audit attribution preserves `telegram:<verified sender>` separately
from the effective account. Demo identity administration uses internal IDs or
sandbox references, not real Telegram identity rows. Sandbox approval/rejection
never sends a notification to a numeric sandbox reference as though it were a
verified Telegram recipient; immutable result-realm metadata controls that rule.

## Capabilities, synchronization and freshness

Within each realm the same business services and role/assignment/ownership rules
serve Web and Telegram. Demo Admin has the existing administrative user lifecycle,
imports, Sales Force and Outlet management, assignments, schedule provisioning,
monitoring and authorized export capabilities. Supervisors retain current-team
scope; Sales Force retains exclusive association and assigned-outlet validation.
No unsupported product-management or Telegram stock-creation workflow is invented.

Sandbox account creation now requires a Demo Admin session. A real Admin must
explicitly enter Demo Mode for testing accounts; no real request may create demo
business records in DB. The Web action and Telegram help reflect this boundary.
Real registration/approval and existing identity associations are preserved.

With `DEMO_WRITE_ENABLED=false`, authorized business reads remain available;
mutations are denied and the existing Telegram visit simulation does not persist
an operational report. Writable/read-only banners accurately describe the mode.

Web and Telegram retrieve the same persisted IDs, timestamps and business values
from the selected DB, not copies or independently generated equivalents. Existing
shared Visit/Stock Report validation, channel attribution, audit, idempotency and
operation-ticket recovery remain in the selected DB. Product catalogs are
independent snapshots, not live shared references.

The existing shared summary service retains WIB calendar/business definitions.
Web mutations retain automatic route invalidation. Router navigation already
uses zero stale/GC time and no preloading. Focus, reconnect and visibility events
now coalesce revalidation of current loaders (15-second minimum spacing, no
polling). Account state keys include realm, effective account, role, SF link and
credential generation without exposing tokens. Responses arriving after a
credential change are rejected, including downloads. Login/logout transitions
clear local state; the existing login redirect starts a fresh router instance.
There is **no claim of strict real-time push synchronization**.

## Local setup and rehearsal

Use Node 24 and pnpm 10.30.1. Preserve existing private dotenv files.

```bash
pnpm install --frozen-lockfile
# Copy .dev.vars.example only on first setup; do not overwrite private changes.
pnpm db:migrate:local
pnpm db:migrate:demo:local
pnpm db:seed:demo:local
pnpm dev:api
# Other terminals:
pnpm dev:web
pnpm dev:bot # only if testing the existing trusted Bot integration
```

Local migrations/seed use the API's local `.wrangler/state` with distinct D1
bindings. No remote credential is needed. First-Admin bootstrap requires a real
verified OIDC/Bot identity even locally; setting its numeric ID alone is not login.

For maintenance rehearsal there are also `db:transfer:demo:local`,
`db:cleanup:legacy-demo:local` and `db:reset:demo:local`. They pin `--local-only`;
there is no arbitrary database/config/UUID CLI override. Reset and cleanup still
require backup/restore/write-freeze evidence on apply. Automated rehearsals use
independent disposable D1s, never an operator's local persistent dataset.

## Owner-controlled migration and cutover (not executed)

1. Reuse and independently verify the existing `sales-visit-demo` resource and
   configured UUID `d313490f-a701-4a14-bf4a-397d1ab00de5`. Confirm it differs from
   real/reserved UUIDs. If the resource/configuration does not match, stop for
   owner review rather than recreating or renaming resources.
2. Schedule a maintenance window. Stop all real/demo Web and Bot business writers,
   including overlapping deployments and fixture jobs; drain in-flight commands.
   Retain the prior Worker versions and exact configuration for rollback. Use
   existing access/ingress controls to enforce the freeze on API and Bot traffic,
   not just a request that testers stop clicking. Keep the webhook URL unchanged;
   retries can resume after the window. `DEMO_WRITE_ENABLED=false` alone does not
   freeze real writers. If an enforceable freeze cannot be established, do not
   apply transfer or cleanup.
3. Obtain owner-approved backups/Time Travel evidence for **both** active DBs.
   Rehearse restoration into independent disposable targets and compare canonical
   business rows and foreign keys. Do not restore over the real DB as a test.
   Store backup files, checksums and evidence outside Git/logs with restricted
   access. The tools check file hashes and attestations; they cannot establish
   that a human actually completed the restore rehearsal or imposed an external
   ingress freeze.
4. Validate the active Worker names, bindings, exact UUID/name pairs, directories,
   service binding, flags and first-Admin setting. Reserved `sales-visit` is never
   a migration/seed/reset/transfer target.
5. Review pending additive migrations before the explicit commands:

```bash
pnpm db:migrate:dev       # PRODUCTION-CRITICAL real DB, not a disposable dev DB
pnpm db:migrate:demo:dev  # same shared history, marks only the verified demo DB
```

6. Keep the write freeze. Inspect the guarded transfer plan and snapshot SHA256:

```bash
pnpm db:transfer:demo:dev --dry-run
```

The plan selects explicit verified ownership, `demo_only` metadata and validated
parent graphs, never ID prefixes. Mixed user/identity, SF/Outlet/Visit/report
relationships are rejected. Existing destination records are preserved; unequal
primary-key, unique-key or SF-association conflicts stop before copying. Products
are copied as independent reference snapshots and are never removed from source.
Unclassified, unlinked accounts without ownership evidence stay in source for
operator investigation; they are never guessed to be demo from their IDs.

7. Prepare the private transfer/cleanup evidence manifest:

```json
{
  "sourceUUID": "66aadb98-21f9-413e-8646-7347555b2268",
  "destinationUUID": "d313490f-a701-4a14-bf4a-397d1ab00de5",
  "sourceSnapshotSHA256": "SHA256_FROM_CURRENT_DRY_RUN",
  "restoreVerified": true,
  "writeFreeze": true,
  "sourceBackup": {
    "file": "/private/real-backup.sql",
    "sha256": "VERIFIED_FILE_SHA256"
  },
  "destinationBackup": {
    "file": "/private/demo-backup.sql",
    "sha256": "VERIFIED_FILE_SHA256"
  }
}
```

These are operator evidence fields, not bypasses to be fabricated. A stale
snapshot, wrong target, missing/mismatched backup or missing confirmation fails.

```bash
pnpm db:transfer:demo:dev --apply --confirm=sales-visit-demo --backup-manifest=/private/transfer.json
pnpm db:transfer:demo:dev --verify-only
```

Transfer preserves full canonical field values, IDs, nullable history, original
provenance and applicable audits/receipts. Historical audits whose actor/parent
cannot legitimately exist in DEMO_DB are retained in `maintenance_archive`, with
original JSON/IDs, rather than creating fake Telegram identities or real privileged
users. Legacy business drafts/receipts are non-authorizing archives, not revived
credentials. Credentials and real Telegram identity associations are not copied.

Read snapshots independently check complete row counts and reject truncation or
inconsistency. Very large snapshots/individual fields that exceed D1/API limits
fail closed; do not bypass that failure with a partial export or fabricated
receipts. Review capacity/paginated tooling before attempting an oversized dataset.

Copying is staged in bounded, dependency-ordered immutable inserts. Every stage
is retryable; a lost response/interruption requires read-only inspection and a
new dry run/verification. Existing unequal rows are never overwritten. A retry
resumes missing canonical rows. Verification checks all selected rows, historical
archives, destination FKs and the unchanged source snapshot. Unsafe numeric fields
are rejected rather than rounded. No cross-database atomic transaction is claimed.

8. Deploy the existing Workers only after schema, transfer and configuration
   verification and separate operator approval:

```bash
pnpm deploy:api:dev
pnpm deploy:bot:dev
pnpm deploy:web:dev
```

Require fresh browser/demo sessions and explicit Telegram demo login/logout.
Legacy credentials fail closed. Perform the checklist below before reopening
writers. Leave compatibility filters in place.

## Legacy source cleanup — separate and optional

Never combine cleanup with transfer or normal deployment. Require a newly verified
transfer, current backup/restore evidence and a fresh independent ownership/FK
review. Products/shared product provenance, all real users/identities, unrelated
real business/audit rows and historical archive evidence must remain intact.

```bash
pnpm db:cleanup:legacy-demo:dev --dry-run
pnpm db:cleanup:legacy-demo:dev --apply --confirm=cleanup-legacy-demo:sales-visit-dev --backup-manifest=/private/transfer.json
```

Cleanup refuses real-mode credentials referencing a classified demo user and
refuses any canonical/archive verification failure. Only exact verified source
rows are removed in FK dependency order, guarded by their full current field
values. Applicable demo audit history involving a real historical actor must
already be canonically archived before its source FK can be removed. Real-target
audit history is not classified as demo. Unrelated source rows are compared after
cleanup. Interrupted cleanup is an operator incident, not an automatic retry:
inspect completed stages, maintain the freeze and take a fresh backup before
resuming or restoring. Compatibility columns/views/filters are not dropped.

## Dedicated seed, refresh and reset

```bash
pnpm db:seed:demo:local
pnpm db:refresh:demo:local                 # dry run
pnpm db:refresh:demo:local --apply
pnpm db:seed:demo:dev                     # guarded dry run, not an implicit write
pnpm db:refresh:demo:dev --dry-run
pnpm db:refresh:demo:dev --apply --confirm=sales-visit-demo
```

All target only DEMO_DB, verify the demo marker and use the existing deterministic
fixture builder, typed full-row fingerprints, protected conflict propagation,
atomic reconciliation guards and post-write verification. User-created/modified
records are not silently replaced. Existing success/failure/protected-conflict
exit semantics remain. The old `demo-environment.mjs seed-local/seed-staging`
entrypoints are retired and cannot dispatch SQL or Wrangler. No third staging
business database is active in this rollout.

Reset is intentionally distinct from refresh, discards demo testing business
records and restores a new baseline. It never targets real DB and never drops
schema/migration history. The exact table list is explicit. Existing active
business audits are archived before FK-dependent deletion; maintenance archives
are retained indefinitely until separately approved retention/export policy.
Demo sessions/drafts are invalidated; real routing tombstones remain fail-closed.

```bash
pnpm db:reset:demo:dev --dry-run
pnpm db:reset:demo:dev --apply --confirm=sales-visit-demo --backup-manifest=/private/reset.json
```

Reset evidence uses `destinationUUID`, `destinationSnapshotSHA256` from its
current dry run, `restoreVerified`, `writeFreeze`, and `destinationBackup` with
verified file/checksum. Schema, baseline values, sessions and FKs are verified
afterward. Back up the demo DB before every reset.

## Rollback and manual acceptance

No remote backup, migration, transfer, cleanup, reset, deployment or Telegram
acceptance has been performed by this implementation.

- Before source cleanup, real business data is unchanged by transfer. Keep source
  records and the pre-cutover versions/configuration. A rollback to old shared-DB
  code after demo writers reopen requires reconciling new demo writes; never
  silently discard them or copy credentials back.
- After cleanup, rollback requires the approved real backup/recovery checkpoint
  and a reviewed maintenance window, not a seed/reset or guessed inverse SQL.
  Preserve archives, initialization receipt and identity associations.
- Preserve migration 0020/0021/0022 evidence and both bootstrap receipts. Once
  Owner roles/new draft steps exist, do not roll back to unaware binaries without
  the reviewed recovery plan in the Owner runbook. Removing/changing the initial
  Owner variable never repairs identity evidence or reopens receipt closure.
- On unknown/partial outcomes, stop writers, inspect sanitized diagnostics,
  verify canonical state and consult the owner. Do not loosen target guards,
  fabricate provenance or use direct reserved-database commands.

Manual acceptance after approved deployment:

- [ ] Owner UUID/name and both shared migration histories/FKs independently checked.
- [ ] Web-first/Bot-first verified first Owner/original Admin upgrade, repeat login, unchanged identity.
- [ ] Real browser popup, reload, cancellation and failed/expired preparation.
- [ ] Demo Admin CRUD, sandbox approval/import, assignments and schedules.
- [ ] Telegram visit → Web detail/history/summary/export, both realms, same ID.
- [ ] Web visit/stock → Telegram history/detail/summary, both realms, same values.
- [ ] Role/status/assignment changes enforce current scope on both interfaces.
- [ ] Persona switch, old callback, expiry and explicit logout do not fall through.
- [ ] Missing demo binding fails safely while real business access remains available.
- [ ] Focus/reconnect refreshes an open Web page without a manual refresh button.
- [ ] Reset/transfer/cleanup first rehearsed locally with verified backups; no real
      operational changes or accidental reserved-database targeting.
