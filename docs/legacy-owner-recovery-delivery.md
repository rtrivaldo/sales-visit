# Legacy Owner recovery — delivery and security review

## Final status

- **P0 fixed locally:** verified existing active real Admins in the confirmed
  no-receipt legacy state authenticate as Admin, independently of recovery approval.
- **P1 implemented:** guarded dry-run, arm, apply, verify-only and disarm commands,
  canonical two-person approval tooling, fresh OIDC proof and atomic recovery ledger.
- **All six required checks pass; 586 tests pass, zero failures/skips.**
- Ready for operator review, **not a claim of live incident resolution**. Remote
  policy intentionally has no account/keys. Owner must supply/pin reviewed account
  and independent public keys, genuine identity proof and verified freeze/backup/
  restore evidence, then separately authorize deployment/migrations/recovery.
- No remote DB queries/mutations, migrations, recovery, deployments, credential
  rotation, webhook operations, pending-update discard, commits or pushes performed.
  Reserved resources and all existing Worker/D1 configurations/IDs remain unchanged.

Exact read-only versus mutating commands, timing and failure procedures:
[operator runbook](legacy-owner-recovery.md).

## A. Root cause / history

The initial getMe 401 was Telegram rejecting the presented credential; the reported
operator replacement resolved it. Its original provenance/revocation reason is
unknown; this patch does not infer or repeat a rotation.

The next failure is confirmed: existing configured active Admin, seven real Admins,
no Owner, neither bootstrap receipt and no target audit satisfy neither fresh
initialization nor historical Admin upgrade. Baseline `initializeVerifiedOwner()`
performs a no-op fresh batch, reads the existing non-Owner and throws the
existing-account `FirstAdminBootstrapError`/`FirstOwnerBootstrapError`. This propagates
through BotIdentity to webhook 500, and through verified Web login to 503.
The supplied UUIDs were separate requests, not a matching pair.

Inspected baseline `d312847`, `bdbae32`, `a947aae`, `d6e4b67`, seed/provisioning docs
and table history. No recorded seeder/introduction of the `tg-` identifier was
found. The creator and historical first-Admin authority remain unknown. They are
not invented from timestamps, roles, missing audits, env or ID matches.

The old baseline code was exercised locally using its exact Git source with an
isolated populated fixture: original identity/register conflict and verified OIDC
503 confirmed. The trusted Bot adapter also reproduced the conflict. Current native
webhook/service-binding tests exercise successful Admin access before recovery.

## B. Implementation / independent stages

P0 explicitly recognizes only the eligible legacy state and returns ordinary
existing-account authentication, with `legacy_bootstrap_conflict`, `handled:true`
structured telemetry. No broad exception suppression or role/receipt fabrication.
Malformed configuration, unsafe/conflicting evidence, mixed/demo identities and DB
errors retain fail-closed behavior. Disabled/pending/rejected restrictions remain.
The fix is compatible with 0022 before introducing recovery schema.

P1 is not a public HTTP/RPC endpoint. Existing target/credential guards attest
fixed real binding, name, UUID, realm, expected Cloudflare account and actual D1
identity. Remote keys/account are fixed in a separately reviewed repository policy;
local test overrides cannot target remote. Two distinct Ed25519 approvers sign the
exact plan/evidence and explicit new-authority reason. Fresh Telegram RS256 proof
uses fixed JWKS/issuer, configured audience, canonical ID, nonce and five-minute
maximum age. Confirmation alone is never authorization.

Counted/paginated row hashes, schema/policy/config hashes, target/identity hashes,
revision, expiry, backup file hash and freeze/restore attestation bind approval to
reviewed state. Arming is a separately confirmed, signed maintenance operation
while writers are frozen. Only that window enables revision triggers; no ordinary
mutation row-count/idempotency behavior changes. Window controls are explicit
bookkeeping, excluded from application fingerprints; revision is still included.

Apply is **one SQLite INSERT statement** with transactional trigger effects:
immutable recovery receipt, truthful operator-authorized audit and same-ID role
update. Schema/FK/realm/target/receipt/Owner/revision/grant/expiry predicates fence
concurrent/stale attempts. Failure rolls all three privilege/audit effects back.
A singleton plus canonical verification makes concurrent/repeated attempts safe.
Uncertain write outcomes are read back, not automatically retried. Disarm only
clears owned window metadata; windows also expire automatically.

## C. Changed files / reasons

| File                                                     | Change and reason                                                                                                     |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `README.md`                                              | Link independent P0/P1 workflow; avoid implying every Admin must promote to authenticate                              |
| `apps/api/README.md`                                     | Explain schema compatibility, no public recovery endpoint and guarded rollout                                         |
| `apps/api/src/identity.ts`                               | Narrow handled legacy result, optional recovery-ledger closure; retain fresh/upgrade security                         |
| `apps/api/src/web-auth.ts`                               | Shared restored auth behavior; structured sanitized initialization diagnostics                                        |
| `apps/api/tests/bot-runtime.test.mjs`                    | Assert precise unsafe-evidence diagnostic category                                                                    |
| `apps/api/tests/helpers/dual-d1.mjs`                     | Optional migration ceiling for explicit 0022 compatibility test; default still migrates latest                        |
| `apps/api/tests/helpers/legacy-owner.mjs`                | Isolated seven-real/two-legacy-Admin incident fixture and representative relationships                                |
| `apps/api/tests/legacy-owner-auth.test.mjs`              | Ordinary Admin/Bot/OIDC access, denied elevation, 0022 compatibility, status/evidence/infra negatives                 |
| `apps/api/tests/legacy-owner-runtime.test.mjs`           | Actual Workerd webhook/RPC, native D1 signed recovery, preserved/live sessions and demo isolation                     |
| `apps/api/tests/outlet-management.test.mjs`              | Defer dependent 0023 until its intentionally withheld historical prerequisite, retaining all assertions               |
| `apps/api/tests/owner-reporting.test.mjs`                | Missing receipt means ordinary Admin access, still no promotion/history; unsafe cases still reject                    |
| `apps/api/tests/sales-force-management.test.mjs`         | Correct historical prerequisite ordering for new migration, no weakened concurrency checks                            |
| `apps/api/tests/supervisor-assignments.test.mjs`         | Same dependent-migration ordering adjustment                                                                          |
| `config/owner-recovery-policy.json`                      | Disabled-by-default remote trust anchor; actual account/keys require owner review                                     |
| `docs/legacy-owner-recovery.md`                          | Complete incident/security/local/remote/rollback/fix-forward runbook                                                  |
| `docs/legacy-owner-recovery-delivery.md`                 | This findings/results/inventory/security/status report                                                                |
| `docs/owner-reporting.md`                                | Supersede generic legacy recovery advice with implemented procedure                                                   |
| `docs/telegram-runtime-investigation.md`                 | Mark earlier unconfirmed-root-cause checkpoint as superseded by confirmed follow-up                                   |
| `docs/web-auth.md`                                       | Explain ordinary Admin access and live role changes without forced session destruction                                |
| `package.json`                                           | Implement fixed-target recovery and local approval commands                                                           |
| `packages/contracts/src/telegram-diagnostics.ts`         | Separate handled legacy, invalid config and unsafe evidence; retain strict wire allowlist                             |
| `packages/contracts/tests/telegram-diagnostics.test.mjs` | Assert refined category without loosening redaction/security assertions                                               |
| `packages/db/IDENTITY.md`                                | Describe new authority versus historical bootstrap evidence and audit attribution                                     |
| `packages/db/README.md`                                  | Additive schema/window/atomicity and operating procedure                                                              |
| `packages/db/migrations/0023_owner_recovery.sql`         | Three new tables, immutable ledgers, eligibility/apply triggers and gated revision tracking                           |
| `packages/db/migrations/meta/0023_snapshot.json`         | Generated Drizzle current schema snapshot                                                                             |
| `packages/db/migrations/meta/_journal.json`              | Append 0023 without rewriting prior entries                                                                           |
| `packages/db/src/schema.ts`                              | Match new ledger/window declarations and constraints                                                                  |
| `packages/db/tests/owner-recovery-migration.test.mjs`    | Fresh/populated real/demo row/schema/FK preservation tests                                                            |
| `packages/db/tests/owner-wrangler.test.mjs`              | Actual local 0023 application/non-replay; preserve prior checks and report subprocess status/signal/timing on failure |
| `scripts/database-migrate.mjs`                           | Demo marking refuses a real recovery receipt                                                                          |
| `scripts/demo-reset.mjs`                                 | Demo reset refuses recovery evidence, preserving realm safeguards                                                     |
| `scripts/owner-recovery.mjs`                             | Fixed target, signatures, fresh identity, snapshots, owned window, atomic apply and verification CLI                  |
| `scripts/owner-recovery-approval.mjs`                    | Private canonical prepare/sign/assemble tooling; never prints key/token values                                        |
| `scripts/owner-recovery.test.mjs`                        | Authorization, target/realm, state/concurrency, rollback/uncertainty, CLI and evidence tests                          |

## D. Database / preservation

0023 is additive; applied SQL **0000–0022 remains byte-unchanged**. It does not
promote any account, rebuild business tables, fabricate old receipts or change
legacy demo data. Both realms share the schema; only real recovery is eligible.
Existing FKs, indexes, views, triggers, receipts, data and migration history remain.
Drizzle journal/current snapshot were generated/synchronized locally.

The new audit records the authorizing operators' signed grant, not a fictitious
Telegram user actor. The raw identity token, private keys, backup contents and
Cloudflare token are not persisted. Existing access audits remain unchanged.
Verification checks unchanged user/Telegram IDs and status, intended role/time
transition, other-user hashes, identity, sessions/drafts, operational/audit/archive/
metadata/migration hashes and FK integrity. Source `first_admin_bootstrap` and
`first_owner_bootstrap` remain empty for this recovery. Its dedicated receipt closes
future automatic initialization even after legitimate demotion.

Existing sessions recheck live authorization; no blanket invalidation is needed.
Actual native integration verifies the same credential before recovery (Admin),
after recovery (Owner), and after legitimate demotion (Admin), with no re-promotion.

## E. Exact verification results

Supported Linux Node **24.16.0**, pnpm **10.30.1**, authoritative Windows source
synced without env/private credentials. Logs: `~/.cache/sales-refactor/`.

| Command                     | Result               | Log                                   |
| --------------------------- | -------------------- | ------------------------------------- |
| `pnpm typecheck`            | PASS, all workspaces | `owner-recovery-types-final.log`      |
| `pnpm lint`                 | PASS, no diagnostics | `owner-recovery-lint-final.log`       |
| `pnpm format:check`         | PASS                 | `owner-recovery-format-final.log`     |
| `pnpm -r --if-present test` | PASS, **352** tests  | `owner-recovery-tests-final.log`      |
| `pnpm test:deployment`      | PASS, **234** tests  | `owner-recovery-deployment-final.log` |
| `git diff --check`          | PASS                 | `owner-recovery-diff-final.log`       |

**586 passed, zero failed/cancelled/skipped/todo.** Workspace: contracts 30,
DB 27, Web 28, API 267. Root deployment includes 19 recovery cases (including
nested negatives). Hono CLI health/protected-products/demo-disabled smoke: **3/3**,
`owner-recovery-hono.log`.

Targeted final native regressions: **25/25**, `owner-recovery-focused-final.log`.
Baseline characterization: **1/1**, `legacy-owner-before-confirmed.log` (original
code direct/registration/OIDC expected failures). Focused core: **19/19**. Populated
real/demo migration and actual local Wrangler non-replay are part of DB tests.
The Wrangler migration test completed in about **39.8 seconds**, within its existing
90-second subprocess timeout; no assertions/skips/timeouts were weakened. Failures
now include status, signal, error code and elapsed time for proper diagnosis.

### Findings fixed during verification

The first full workspace run had three failed assertions/results from two leaf
cases (including a parent-suite failure): a master-operation committed receipt and
a durable wizard step. Always-active epoch triggers added D1 row-count changes,
violating their existing idempotency guards. **Those assertions were retained.**
Revision tracking was redesigned to be inactive outside an explicitly signed,
frozen recovery window. Both targeted cases and the full suite then passed.

An initial ad-hoc inline baseline reproduction hit a harness timeout before useful
output. A file-based isolated characterization of the original source completed
successfully in about 4.3 seconds. This was not classified as a migration defect.
Earlier focused test harness issues (cross-bundle Error identity and nested Web
response shape) were corrected, not suppressed.

Live Cloudflare schema/resources, real Telegram/OIDC acceptance and authorized
recovery remain owner-only and unverified by the agent. No Windows full-suite
claim or production-resolution claim is made.

## F. Operator action summary

Use the full [copy-paste runbook](legacy-owner-recovery.md), which separates:

1. Review/install/validate and attest existing deployment account.
2. Owner-authorized **P0 API deploy first**, compatible with 0022, independent of
   recovery policy; verify ordinary Admin access with no promotion.
3. Pin reviewed account/two public keys; enforce freeze/drain, backups/restores.
4. Owner-authorized additive **0023 migration to real and demo**, no seeds/resets.
5. Fresh private Telegram identity proof, read-only target dry-run (exit 2), exact
   private signed plan/evidence, two independent approvals.
6. Separately confirmed `--arm`, atomic `--apply`, frozen `--verify-only`, signed
   `--disarm`, verify again, then reopen and perform live role/realm/queue acceptance.

The intended target is `tg-871331604` / Telegram `871331604`. Never derive its
historical authority from that ID. The CLI preserves it and all unrelated data.

## G. Remaining security assumptions / gates

Trusted policy review, independent key custody, genuine token custody, actual
Cloudflare control and truthful independently verified freeze/backup/restore
attestations remain necessary. DB-root principals can bypass any application SQL;
the tool does not pretend to defeat malicious database roots or workstations.
Exact schema matching deliberately blocks unexpected deployed schema until reviewed.
Future schema migrations must revisit revision coverage/reference compatibility.

During an armed window writers must remain frozen; otherwise their mutation
semantics are not a supported maintenance mode and the recovery must abort/disarm.
Window expiry is fail-closed for promotion. The privilege/audit/receipt transition
is atomic; arming/disarming are separately authorized bookkeeping operations.
Do not reopen after an uncertain outcome until evidence is verified.

No further code blocker is known. **Additional operator evidence is mandatory**;
the remote policy remains disabled until supplied. After approval, actual remote
P0 deployment, 0023 migrations and guarded recovery/live verification remain to be
performed by the owner. No automatic production approval, rollback or incident
closure is implied.
