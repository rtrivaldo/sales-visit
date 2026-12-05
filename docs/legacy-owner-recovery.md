# Legacy Admin authentication and authorized Owner recovery

## Incident and confirmed cause

Baseline: clean `main`/`origin/main` `d312847`. No unrelated starting changes.
The earlier Telegram `getMe` 401 means Telegram rejected the presented Bot
credential. The reported successful token validation/update resolved that first
failure; whether the old value was wrong, revoked or copied incorrectly is not
established. This work does not rotate it or change the webhook.

The subsequent API bootstrap failure is separate. The supplied diagnostic UUIDs
are from different requests and are **not** a matching correlation pair.

The real metadata is reported as `real/maintenance=0`; both historical bootstrap
receipts are absent. The configured identity already belongs to active Admin
`tg-871331604`. Six other real Admins prevent fresh initialization as well.
The baseline code therefore:

1. Rejects fresh creation via the existing real-Admin guard.
2. Has no historical receipt authorizing an Admin upgrade.
3. Finds the existing configured account but it is not Owner.
4. Throws `FirstAdminBootstrapError` (alias of `FirstOwnerBootstrapError`), message
   beginning **First Owner bootstrap conflict:**.
5. Propagates through trusted BotIdentity `/me` to webhook 500; verified Web login
   returns 503 before ordinary account/session authentication.

An isolated fixture reproduces the seven real Admins, two exact legacy demo Admins,
no receipts/target audit, valid FKs and linked SF/Outlet/Visit/Stock/schedule data.
The original `d312847` implementation was separately exercised against it: identity
and registration throw the exact conflict; verified OIDC returns 503. Current tests
exercise the real webhook/RPC path and successful Web authentication after P0.

### Historical evidence, not guesses

Inspected `bdbae32`, `a947aae`, `d6e4b67`, schema/receipt evolution and all recorded
seed paths. `git log --all -S 'tg-'` and `-S 'tg-871331604'` found no introducing
commit. Recorded seed files are `apps/api/seeds/{local,demo,schedules-local}.sql`;
local fixtures create operational records, not this verified privileged identity.
`bdbae32` introduced receipt-backed verified first-Admin initialization and refused
silent promotion of an existing identity. Its migration did not backfill invented
receipts. `a947aae` introduced the realm split; `d6e4b67` introduced Owner/bootstrap
upgrade guards. The `tg-` identifier may originate outside this history, but its
creator/authority cannot be reconstructed. Missing audits, timestamps, the ID,
Admin role, environment variable and Telegram ID match do not prove historical
bootstrap authority. **This recovery is a new, explicitly approved authority grant.**

## P0: restore Admin authentication independently

Only the narrow no-receipt case can continue: verified configured Telegram identity,
active Admin, real metadata, real management scope, not demo-owned, and no Owner.
The account remains **Admin**. No historical/new receipt or target access audit is
fabricated. Normal permissions and live session authorization remain in force.

This is a deliberate result, not a generic catch: `legacy_bootstrap_conflict`,
`handled: true` is logged without identity data. Malformed configuration, conflicting
receipts, disabled/pending/rejected accounts, mixed identity relationships, database
failures and ambiguous authority do not take this path. Fresh Owner initialization
and supported historical receipt-backed upgrades are retained.

P0 runs on **0022** and detects the additive recovery ledger only if present. It
can be deployed before migrating 0023. A durable recovery receipt closes automatic
initialization forever, including after legitimate later demotion. Existing Web
sessions remain stored and use current role/status joins; restored sessions see
Owner after recovery and lose Owner after demotion. No cached token role grants
additional privilege. Web should revalidate its existing account cache normally.

## P1: recovery security model

### Fixed targets and pinned authority

The only remote target is `DB` / `sales-visit-dev` /
`66aadb98-21f9-413e-8646-7347555b2268`, realm real. The validated pair also preserves
DEMO_DB UUID `d313490f-a701-4a14-bf4a-397d1ab00de5`. Reserved resources are rejected.
Existing `databaseExecutor` checks config, override environment variables, expected
account credentials, actual Cloudflare account and actual D1 UUID/name before SQL.
No user-supplied database, binding, config, endpoint or remote policy override exists.

`config/owner-recovery-policy.json` intentionally ships **disabled**: unknown
Cloudflare account and no approver keys. Before remote planning, the resource owner
must review/pin the real 32-hex Cloudflare account ID and **two distinct Ed25519
public keys**, with independent custodians verified out of band. This is a reviewed
repository policy, not a key supplied by the recovery request. Never put private
keys or tokens there. A confirmation string alone cannot authorize anything.

Example policy shape (replace privately reviewed PUBLIC values, not credentials):

```json
{
  "version": 1,
  "cloudflareAccountId": "<verified-32-hex-account-id>",
  "approvers": {
    "custodianA": "<Ed25519-public-PEM>",
    "custodianB": "<different-Ed25519-public-PEM>"
  }
}
```

The grant is signed by both keys over canonical JSON. It binds the exact plan,
snapshot/schema/configuration/policy hashes, target identity, account/database,
reason, evidence hashes and short expiry. It explicitly distinguishes break-glass
(new authority, history unknown) from independently reviewed historical evidence.
The latter requires an additional historical evidence file, not a synthetic receipt.

The target must additionally provide a **fresh genuine Telegram OIDC ID token**
for the configured client/Telegram ID. The CLI verifies Telegram's fixed HTTPS JWKS,
RS256 signature/kid/issuer/audience, nonce, recent issue time and expiry. The exact
proof hash is approved by both custodians; the execution window cannot outlive
that proof. Proof alone grants nothing. CLI proof/key files are credentials: keep
outside Git, private permissions, no shell tracing/HAR dumps/screenshots/chat.
Only hashes/signatures/reason are persisted, never the raw token or backup contents.

### Eligibility / preservation

Require the exact active real Admin and verified Telegram association, no demo
ownership/mixed SF relationship, no Owner of any status, neither bootstrap receipt,
no previous recovery, compatible exact 0023 application schema, and clean FKs.
The CLI compares all application schema objects against the repository's reference
migration result. It refuses unknown schema changes; a future migration requires
reviewing/extending this recovery tool. Existing D1 migration rows are preserved
and included in data fingerprints when present.

Paginated, counted canonical hashes cover all application tables, sessions,
drafts, archives, audits and migration history, with a separate hash of every
other user. No row dumps are printed or put in the plan. Oversized/truncated or
inconsistent snapshots fail closed. Plans are private, immutable output files and
expire after 30 minutes; grants last at most 15 minutes and no later than fresh
identity proof validity (5-minute maximum age, matching Web verification).

### Explicit frozen recovery window — important

0023 adds `owner_recovery_epoch`, `owner_recovery_receipt` and
`owner_recovery_audit`, without rewriting existing tables/receipts/audits. Its
revision triggers are **inactive in ordinary operation**. Always-active revision
writes would change D1 mutation row counts and break existing draft/idempotency
guards; regression testing caught that and the design does not weaken those guards.

After all writers are frozen/drained and both signatures obtained, a separately
confirmed **--arm** command opens a short window bound to that exact signed grant.
It rechecks eligibility, proof, artifacts, full snapshot, schema and policy; after
arming it rechecks the snapshot. During this frozen window every application row
write increments a revision, detecting late changes/ABA races at promotion time.
Normal requests must remain blocked during this window. It expires automatically;
`--disarm` explicitly clears it. Window bookkeeping is an authorized, separately
visible maintenance change, not a partial Owner promotion. The plan excludes only
these explicit window-control fields, not the revision or ordinary metadata.

Apply requires that owned window. **One INSERT** into the recovery receipt performs
receipt + operator audit + same-user role update through SQLite triggers, atomically
within one SQL statement. No assumption about unrelated remote SQL calls being a
transaction is made. Final predicates check schema/FKs; trigger guards recheck
realm, revision, exact grant/window, target/identity, Owners/receipts and expiry.
Any trigger failure rolls back receipt/audit/role together. One singleton prevents
concurrent grants; replays only verify canonical state and cannot promote again.
Uncertain writes are resolved by reading the immutable receipt/audit and all hashes;
if verification is unavailable, stop rather than retry blindly.

The dedicated audit truthfully records the signed operator identities/reason,
actual before/after user state and receipt reference. It does not invent a user
actor or `first_admin_bootstrap` history. Receipt/audit update/delete are prohibited.
Only intended user's role and `updated_at` change, plus new recovery bookkeeping.
Legacy `demo-admin-01`/`02`, all other Admins and operational records remain intact.
Both DBs share 0023 schema, but SQL guards forbid recovery in demo. Real recovery
never reads/writes demo business data. Existing last-active-Owner triggers remain.

## Operator runbook — NOT EXECUTED remotely

Use repository root, Node 24 / pnpm 10.30.1, reviewed changes and existing lockfile.
All private paths below must be absolute, outside the repository, owner-only
(0600 files on POSIX; verified private ACLs on Windows). Outputs use exclusive
creation: use fresh filenames when re-planning, never overwrite reviewed evidence.

### 1. Review / validate / deploy P0 (no recovery migration prerequisite)

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm -r --if-present test
pnpm test:deployment
git diff --check
node scripts/dev-sandbox-config.mjs
```

Privately verify the intended existing Cloudflare deployment account. P0 does
**not** require recovery approver keys or a completed recovery policy: Admin
restoration is independent. Before P1 planning, pin the account ID plus two reviewed
public keys in the policy. Load credentials via existing private handling, never
CLI literals or `set -x`.

**OWNER-AUTHORIZED DEPLOYMENT, not performed by the agent:**

```sh
pnpm deploy:api:dev
```

No Bot/Web deployment or credential/webhook update is needed for P0. Verify
Telegram `/me`, `/help`, permitted Admin operations and genuine Web login now work
as **Admin**, not Owner. Owner-only mutations must still be denied. Observe filtered
logs: handled `legacy_bootstrap_conflict`, not recurrent unhandled bootstrap 500.
The existing Bot can process pending updates normally after this P0 deployment.
Do not replay mutating commands manually merely because earlier replies failed.

### 2. Freeze / back up / migrate / attest (separate owner authorization)

Freeze **all** writers: API HTTP writes/auth writes, Bot webhook ingress, internal
bindings, jobs and maintenance scripts. The Bot ingress freeze must return retryable
503, not 200; preserve its webhook and pending queue. Drain in-flight requests for
at least 60 seconds. Do not set real metadata's demo-only maintenance flag.

Take a private real DB export, verify restore on an isolated copy and keep the
pre-migration backup. Example **read-only remote export**:

```sh
umask 077
pnpm --filter @sales-visit/api exec wrangler d1 export DB --remote --config wrangler.dev.jsonc --output=/ABS/PRIVATE/pre-0023.sql
```

**REMOTE SCHEMA MUTATIONS — owner-authorized only:**

```sh
pnpm db:migrate:dev
pnpm db:migrate:demo:dev
```

These apply additive 0023 independently to the existing real/demo bindings. No seed,
reset, refresh, transfer or cleanup. Re-running migrations must report no pending
migration rather than replaying 0023. Verify realm markers and FK integrity through
the existing guarded procedures. Take/restore-verify a **post-0023 frozen real DB
backup** used by the recovery grant. The migration itself does not promote anyone.

### 3. Obtain fresh proof and produce the read-only plan

Finish lengthy restore checks first. While application writers remain paused,
obtain a fresh ID token from the intended human through the approved Telegram
OIDC client (a prepared login challenge can be created before the freeze). Token
issuance at Telegram is external; do not reopen general application writes to
capture it. Never export a HAR or paste the token into arguments/logs. If an
application login/change occurs, re-establish freeze/drain and re-backup/re-plan.

Private example for writing a token supplied through an approved channel, without
putting its value into shell history/arguments:

```sh
umask 077
REC=/ABS/PRIVATE/recovery
mkdir -p "$REC"
read -r -s -p 'Fresh Telegram OIDC ID token: ' OWNER_ID_TOKEN; printf '\n'
export OWNER_ID_TOKEN
node --input-type=module -e 'import{writeFileSync}from"node:fs";if(!process.env.OWNER_ID_TOKEN)process.exit(1);writeFileSync(process.argv[1],JSON.stringify({idToken:process.env.OWNER_ID_TOKEN}),{mode:0o600,flag:"wx"})' "$REC/identity.json"
unset OWNER_ID_TOKEN
```

Load `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` privately. Account must match
reviewed policy; real/demo resource identity is attested by the command.

**READ-ONLY SQL; writes only the private local plan file:**

```sh
pnpm db:recover:owner:dev --dry-run --user-id=tg-871331604 --plan="$REC/plan.json"
```

Expected exit **2** means eligible for review but **not authorized yet**. Exit 1 is
blocked/ineligible/infrastructure; do not proceed. Output includes fixed validated
target, requested identity/current role, receipt/schema/FK checks and plan hash.
No role changes occur. The account must still be Admin and all receipts absent.

Prepare a private `freeze.json` with reviewed facts (real account ID, actual freeze
start, actual backup SHA and `snapshotSha256` from the private plan):

```json
{
  "accountId": "<same-reviewed-account-id>",
  "databaseId": "66aadb98-21f9-413e-8646-7347555b2268",
  "startedAt": 0,
  "allWritersStopped": true,
  "webWritesBlocked": true,
  "botReturns503": true,
  "restoreVerified": true,
  "backupSha256": "<sha256-of-post-0023-backup>",
  "snapshotSha256": "<plan-snapshotSha256>"
}
```

Do not assert these facts without checking them. `startedAt` must precede the plan
by at least 60 seconds, and the freeze evidence must remain recent (30 minutes).
Custodians must independently review actual freeze/restore evidence and verify the
restored backup represents the reviewed snapshot, not merely check these booleans.
Put the documented incident/new-authority reason in private `reason.txt` (20–2000
characters, no credentials). Keep post-0023 export at `$REC/post-0023.sql`.

### 4. Prepare and independently approve the exact grant (local files only)

```sh
pnpm db:recover:owner:approval prepare --plan="$REC/plan.json" --identity-proof="$REC/identity.json" --backup="$REC/post-0023.sql" --freeze="$REC/freeze.json" --reason="$REC/reason.txt" --mode=break_glass --out="$REC/payload.json"
```

Each approved custodian reviews the same payload/plan/proof/backup/restore/freeze
and signs on their own trusted machine/key custody. Private keys never enter Git:

```sh
pnpm db:recover:owner:approval sign --payload="$REC/payload.json" --key=/ABS/PRIVATE/custodian-A.pem --key-id=custodianA --out="$REC/signature-A.json"
pnpm db:recover:owner:approval sign --payload="$REC/payload.json" --key=/ABS/PRIVATE/custodian-B.pem --key-id=custodianB --out="$REC/signature-B.json"
pnpm db:recover:owner:approval assemble --payload="$REC/payload.json" --signature-a="$REC/signature-A.json" --signature-b="$REC/signature-B.json" --out="$REC/authorization.json"
```

Matching user IDs, old Admin membership, an env ID, a confirmation string or a
self-generated request key do not substitute for pinned independent approvals.
If historical authority actually becomes trustworthy, use `--mode=historical_evidence`
and `--historical-evidence=/ABS/PRIVATE/evidence` for prepare **and** arm/apply.
Never synthesize the old receipt. All approvals expire quickly; if delayed, obtain
fresh proof/re-plan/re-sign with new files, not modified signed payloads.

### 5. Arm, promote, verify and disarm (REMOTE MUTATIONS explicitly separated)

**MUTATING real recovery metadata ONLY; keep all writers frozen:**

```sh
pnpm db:recover:owner:dev --arm --confirm=arm-owner:sales-visit-dev --plan="$REC/plan.json" --authorization="$REC/authorization.json" --identity-proof="$REC/identity.json" --backup="$REC/post-0023.sql" --freeze="$REC/freeze.json"
```

Must return `armed`; target remains Admin. Arming is separate from atomic promotion
and can remain until disarmed/expiry after a failure. Do not reopen traffic while
armed. Subsequent incompatible state changes invalidate promotion.

**MUTATING ROLE/NEW RECEIPT/OPERATOR AUDIT, atomically:**

```sh
pnpm db:recover:owner:dev --apply --confirm=recover-owner:sales-visit-dev --plan="$REC/plan.json" --authorization="$REC/authorization.json" --identity-proof="$REC/identity.json" --backup="$REC/post-0023.sql" --freeze="$REC/freeze.json"
```

**READ-ONLY verification, still frozen:**

```sh
pnpm db:recover:owner:dev --verify-only --plan="$REC/plan.json" --authorization="$REC/authorization.json"
```

Must return `verified`: same user/Telegram ID, active Owner, matching immutable
receipt/audit and signatures, unchanged other users, business/session/archive/FK/
migration data. The old receipts and access audit remain unchanged. Repeating apply
with the same grant only verifies, never re-promotes or inserts another audit.

**MUTATING recovery-window metadata ONLY, not the role/receipt:**

```sh
pnpm db:recover:owner:dev --disarm --confirm=disarm-owner:sales-visit-dev --plan="$REC/plan.json" --authorization="$REC/authorization.json"
```

Then verify-only again while still frozen. Disarm can use the original historically
valid signed grant after expiry, with unchanged reviewed policy/configuration.
If policy/config has changed, stop for an owner-reviewed maintenance decision;
windows auto-expire and never remain enabled indefinitely.

### 6. Reopen and live acceptance

After successful canonical verification/disarm, reopen normal writers. Verify
`/me`, `/help`, Web restore/login show **Owner** for the intended existing account.
Verify other real Admins retain their roles/permissions; two legacy demo Admins
remain untouched; demo Owner/switch/logout and expired-demo no-fallback still work.
Existing sessions revalidate live role; no bulk credential destruction is required.
Check last-active-Owner protection without performing destructive production tests.

Use the safe filtered Bot/API tail commands in
[Telegram runtime investigation](telegram-runtime-investigation.md). A handled
legacy condition before recovery is visible without a webhook 500. After recovery
bootstrap must remain closed. Do not infer correlation from different UUIDs.
Monitor pending update count through your approved **read-only getWebhookInfo**
procedure, never `getUpdates`/polling or unfiltered token-bearing URLs. Do not reset
or re-register the webhook, discard updates, or manually replay non-idempotent
operations. Health 200 alone is not acceptance.

Strict verify-only compares the frozen baseline. After legitimate normal traffic,
its data hashes may differ; this is not permission to reapply or edit immutable
receipts. Archive the verified report and signed evidence, handle later checks as
forensic review, and retain the pinned public verification keys. Destroy private
proof tokens/temporary private key copies according to approved secret retention.

## Failure / recovery / rollback guidance

- P0 does not require P1 approval to keep legitimate Admin access working.
- Ineligible/missing policy, invalid signatures/proof, wrong target, stale state,
  mixed/demo identity, Owner/receipt conflicts, schema/FK errors: no promotion.
- Unknown arm/write outcome: keep freeze, inspect canonical state, use verify-only.
  Never assume failed delivery means no database commit. No automatic mutation retry.
- No receipt and owned window still armed: use signed `--disarm` before reopening.
  Revision tracking expires automatically; expiry does not authorize promotion.
- Never drop/edit receipt/audit, fabricate historical evidence or force UPDATE role.
  Wrongly authorized recovery requires a separately approved fix-forward procedure,
  preserving evidence and last-Owner invariant. Do not blindly roll back the DB:
  newer business data could be lost. Restore only under the separately approved,
  verified disaster recovery plan.
- 0023 is additive. P0 code works with it absent/present. Do not roll back to the
  old bootstrap implementation after recovery: it does not understand this ledger.
- DB-root principals can always bypass application SQL; this tool is a guarded,
  auditable workflow, not a claim to constrain a malicious Cloudflare DB root.
  Approval keys/workstations, genuine token custody, freeze/restore attestations
  and actual resource control remain explicit operator trust requirements.

## Isolated local equivalents

The same commands target **only local D1** with `db:recover:owner:local`. They never
send SQL to real/demo remote resources. Use a disposable checkout/state directory,
apply `pnpm db:migrate:local` there and build only isolated test data. The incident
fixture is in `apps/api/tests/helpers/legacy-owner.mjs`, never a remote seed.

Local policy may be supplied via `--local-policy=/ABS/PRIVATE/local-policy.json`:
version 1, two distinct test Ed25519 public keys, `localClientId` when local config's
client ID is empty. For offline tests only, `--local-jwks=/ABS/PRIVATE/jwks.json`
may be supplied to arm/apply. Both overrides are **forbidden remotely**. Freeze
artifact uses `accountId: "local"`; all file/expiry/signature checks still apply.

```sh
pnpm db:recover:owner:local --dry-run --user-id=tg-871331604 --plan="$REC/plan.json" --local-policy="$REC/local-policy.json"
pnpm db:recover:owner:local --arm --confirm=arm-owner:sales-visit-dev --plan="$REC/plan.json" --authorization="$REC/authorization.json" --identity-proof="$REC/identity.json" --backup="$REC/post-0023.sql" --freeze="$REC/freeze.json" --local-policy="$REC/local-policy.json" --local-jwks="$REC/jwks.json"
pnpm db:recover:owner:local --apply --confirm=recover-owner:sales-visit-dev --plan="$REC/plan.json" --authorization="$REC/authorization.json" --identity-proof="$REC/identity.json" --backup="$REC/post-0023.sql" --freeze="$REC/freeze.json" --local-policy="$REC/local-policy.json" --local-jwks="$REC/jwks.json"
pnpm db:recover:owner:local --verify-only --plan="$REC/plan.json" --authorization="$REC/authorization.json" --local-policy="$REC/local-policy.json"
pnpm db:recover:owner:local --disarm --confirm=disarm-owner:sales-visit-dev --plan="$REC/plan.json" --authorization="$REC/authorization.json" --local-policy="$REC/local-policy.json"
```

Local CLI process startup/paginated verification can take time; expiry must still
hold. An expiry/stale refusal requires a new reviewed plan/proof/grant, not bypassed
checks. Automated entrypoint tests use isolated transports, and actual native D1
and local Wrangler migration tests exercise transaction/schema behavior.
