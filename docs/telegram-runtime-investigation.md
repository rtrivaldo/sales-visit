# Telegram webhook runtime investigation

> Incident follow-up: the initial token 401 was resolved by the operator. Read-only
> evidence subsequently confirmed the no-receipt legacy Admin bootstrap conflict;
> the diagnostic UUIDs cited by the incident were separate requests. See
> [the implemented authentication fix and guarded recovery](legacy-owner-recovery.md).
> The unconfirmed-root-cause statements below describe the earlier diagnostic
> checkpoint, not the latest incident finding.

## Finding / remaining blocker

Baseline: clean latest `main` = `origin/main` **b4f772e** (fetched/inspected).
`d6e4b67` contains the Owner/reporting change; `b4f772e` changes line endings in
0022, not its SQL semantics. The recent release did not change Bot `index.ts`,
webhook validation, command installation, menu synchronization or the RPC
entrypoint implementation. It did change the invoked identity/bootstrap,
realm checks, role handling and Visit/Stock handlers.

**The production root cause is not yet confirmed.** Valid configuration and the
current complete schema do not reproduce the reported generic 500 locally. Real
Workerd webhook + BotIdentity RPC + independent D1 tests exercise all installed
command names for real/demo Owner, Admin, Supervisor and SF without unexpected
exceptions. Command dispatch includes usage/permission paths; existing suites
separately cover valid mutations, combined stock persistence and wizard replay.
This is not live Telegram acceptance or proof of the deployed resource/version.

A confirmed independent defect is fixed: grammY initializes through `getMe`
**before** its adapter's 10-second processing timeout. Its initialization retries
can otherwise wait indefinitely. Initialization now has an abortable **8-second**
deadline; the existing processing timeout/retry policy remains. Failed init still
returns **500**, not a false acknowledgement. Each request retains its own Bot,
trace and failure state; no rejected init promise or credential is cached globally.

Injected fixtures reproduce and distinguish getMe 401, Telegram delivery 403,
optional menu failure, unsafe original Owner evidence and missing Owner schema.
Those injected failures are **not evidence that production has those conditions**.
Do not repair identity evidence, rotate secrets, change roles or alter databases
based only on these possibilities.

Health is liveness only: both `/health` endpoints bypass Telegram, command
installation, BotIdentity, realm resolution, bootstrap and D1. Likewise, “No
migrations to apply” does not attest the live Worker's binding, schema integrity,
receipt eligibility or deployed code/configuration.

## Execution flow / diagnostic stages

1. Route/method/configuration checks; webhook secret checked before body parsing
   or Telegram requests. Existing 401/404/405/503 behavior is retained.
2. `readUpdate`: authenticated bounded 128 KiB read, JSON/sender/update validation.
   Invalid JSON stays 400, oversized body 413, unsupported updates retain existing
   acknowledgement behavior. Logs contain no body, sender or chat data.
3. `command_installation`: construct Bot, install request-scoped observation,
   private-chat middleware and unchanged command handlers.
4. `bot_initialization` / `getMe`: bounded initialization, before adapter handling.
5. `webhook_processing`: grammY cloudflare-mod adapter retains secret validation,
   its 10-second timeout with `onTimeout: "throw"`, and non-2xx retry on failure.
6. `middleware`, `service_binding`: track the originating dependency/method even
   through grammY's `BotError`. Telegram API errors are recognized after raw API
   transformers return, when grammY constructs `GrammyError`.
7. API `identity_operation`; deeper `realm_resolution`, `owner_bootstrap` and
   `api_handler` events distinguish routing, identity and D1 errors. Existing
   bootstrap rules/SQL, approval rules and realm selection are unchanged.
8. `telegram_response`, `command_menu`: distinguish response delivery from optional
   menu synchronization. Only fixed method names are emitted.

RPC exceptions are diagnosed on API, then replaced with a fixed exception and
random diagnostic UUID. **The original exception/cause is not sent over RPC**,
since it may contain SQL/bindings or identity details. Bot/API boundary events
share that diagnostic UUID; the API's adjacent inner-stage event locates the
bootstrap/realm failure. Lint's cause-preservation rule has one documented
security exception at this boundary.

Existing optional menu/notification/callback recovery and non-idempotent planning
acknowledgement policies are not broadened or silently changed. Those existing
handled failures log `handled: true`; unhandled processing failures still return 500. No new retry of business mutations, polling consumer or automatic recovery
is added. Draft fences, idempotency keys/receipts, realm isolation, notifications
and business data semantics are unchanged.

## Secure diagnostic format

Single JSON string, fixed event `telegram_runtime_failure`. Fields are allowlisted:
layer/stage/method, safe numeric update ID, update type, HTTP status, handled flag,
classification, known error type, Telegram error code, optional diagnostic UUID
and at most eight fixed source basenames with numeric line/column locations.
Inner operations without an HTTP response use null status; boundary events record
the actual 500/503/400/etc. No arbitrary error message, function name, path,
constructor name, parameters, raw exception/cause, URL, request/headers/body,
profile, chat/sender ID or token is serialized. Unknown fields are omitted, not
redacted by attempting to recognize secret strings. Classification inspects bounded
messages in memory but never emits them.

Example (synthetic, not a production finding):

```json
{
  "event": "telegram_runtime_failure",
  "layer": "bot",
  "stage": "bot_initialization",
  "operation": "getMe",
  "updateId": 12345,
  "updateType": "message",
  "httpStatus": 500,
  "handled": false,
  "classification": "telegram_api",
  "errorType": "GrammyError",
  "telegramErrorCode": 401,
  "diagnosticId": null,
  "stack": []
}
```

| Evidence                        | Next investigation, not an automatic repair                                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| init/getMe + Telegram 401       | Owner verifies deployed Bot token belongs to intended bot; do not print it or put token-bearing URLs in commands/logs                            |
| init + transport/timeout        | Inspect Telegram egress/availability/rate limiting; initialization is now bounded                                                                |
| installation or middleware      | Use fixed source locations and deployed bundle/version; not a D1-migration assumption                                                            |
| service binding                 | Match diagnostic UUID in API logs; verify target `sales-visit-api-dev` and `BotIdentity` entrypoint                                              |
| API bootstrap + unsafe evidence | Preserve original receipt/identity/history; audited owner recovery is separate, never bypass the guard                                           |
| API database query              | Verify selected binding/schema/metadata read-only; migration tracker alone is insufficient; do not rerun migrations or change data for this task |
| realm                           | Inspect real/demo binding/marker/feature-gate consistency; never fall back to real from expired/unavailable demo                                 |
| response + Telegram 403/400     | Bot/chat delivery or request constraints, not necessarily failed persistence; consult existing idempotent receipt/draft before resubmitting      |
| processing timeout              | Investigate operation latency; timed-out work can still finish, so preserve existing replay/idempotency policy                                   |

## Collect required live evidence safely

No live tail, protected live request, database inspection or deployment has been
performed by this investigation. Current generic log lines cannot establish the
production failing stage. Owner must first review/authorize the diagnostic build
below, then collect naturally retried updates. Do not create a second consumer or
discard the 25 reported pending updates.

**Do not display/store raw Wrangler tail output.** Its envelope can include webhook
headers and URLs even though application logging is safe. From repository root,
use Node 24 and two Bash terminals (Ctrl-C when sufficient events are collected):

```sh
set -o pipefail
pnpm --filter @sales-visit/bot exec wrangler tail sales-visit-bot-dev --config wrangler.dev.jsonc --format json 2>&1 | node scripts/telegram-diagnostics.mjs
```

```sh
set -o pipefail
pnpm --filter @sales-visit/api exec wrangler tail sales-visit-api-dev --config wrangler.dev.jsonc --format json 2>&1 | node scripts/telegram-diagnostics.mjs
```

The filter displays only revalidated diagnostic fields. It accepts pretty JSON or
JSONL/chunked events, drops unknown console messages, CLI output, exceptions and
entire request envelopes, and discards frames above its 1M-character limit or malformed/truncated
frames. No network/DB access, credential loading or file persistence is performed
by the filter. Redirect **only after this filter** if storing evidence; never tee
upstream, enable shell tracing, wildcard `DEBUG`/grammY payload debugging or save
unfiltered events. On an older deployed build, no structured events may appear.
A nonzero pipeline status requires privately checking tooling/access, not dumping
its raw contents into a ticket.

Share only the filtered event, update ID, diagnostic UUID and reviewed deployment
revision. Match Bot service-binding UUID to API `identity_operation`; inspect the
adjacent API inner-stage event in that invocation. If the failure is not yet
identified, stop at this evidence gate—do not speculate with schema, credentials,
identity or webhook changes.

## Exact deployment commands — OWNER ONLY, NOT EXECUTED

After review and separate owner authorization, deploy **API first**, then Bot,
from repository root with the owner's existing private Cloudflare credentials:

```sh
pnpm deploy:api:dev
pnpm deploy:bot:dev
```

These existing commands validate approved dev topology and deploy the existing
`sales-visit-api-dev` and `sales-visit-bot-dev` configurations. No Web deployment,
new binding, env var, secret, migration or data operation is required by this
patch. Preserve the current `IDENTITY` service binding/entrypoint and all resource
IDs. The reserved `sales-visit` configuration is untouched.

Then collect filtered events during existing Telegram retries. Confirm webhook
500s stop only after the actual diagnosed cause is resolved; distinguish successful
commands from merely healthy Workers. Owner-controlled live acceptance should
include role-aware `/me`/`help`, expired-demo isolation and SF Visit+optional Stock
replay with the established receipt checks, without assuming a 200 health proves
any of those. Do not automatically replay non-idempotent planning commands.

Do **not** run webhook set/delete, `getUpdates`, pending-update discard, migrations,
seed/reset/refresh/transfer/cleanup, or remote SQL mutation. No such operations,
commits or pushes were performed. Pending updates and business records have not
been modified by this investigation.

## Automated verification

Final supported Linux Node 24.16.0 / pnpm 10.30.1 results:

| Required command            | Result               | Durable log                  |
| --------------------------- | -------------------- | ---------------------------- |
| `pnpm typecheck`            | PASS, all workspaces | `bot-runtime-typecheck.log`  |
| `pnpm lint`                 | PASS, no diagnostics | `bot-runtime-lint.log`       |
| `pnpm format:check`         | PASS                 | `bot-runtime-format.log`     |
| `pnpm -r --if-present test` | PASS, 340 tests      | `bot-runtime-tests.log`      |
| `pnpm test:deployment`      | PASS, 215 tests      | `bot-runtime-deployment.log` |
| `git diff --check`          | PASS                 | `bot-runtime-diff.log`       |

**555 tests passed; zero failures/cancellations/skips/todos.** Workspace breakdown:
contracts 30, DB 24, Web 28, API 258. Hono CLI smoke additionally passed health 200,
protected products 401 and demo-disabled catalog 404 (3/3, `bot-runtime-hono.log`).
Logs are under `~/.cache/sales-refactor/`. All existing tests were retained without
weakened assertions. Tests use mocked Telegram transport, actual disposable
Workerd RPC and local D1, not live Telegram credentials or remote databases.

Coverage adds adversarial message/stack/payload/getter/cycle logging checks,
allowlist enforcement, safe CLI framing/filtering, abort deadline, secret-before-
getMe validation, parsing status, same-update recovery after getMe failure,
original Admin upgrade, verified demo selection for all four roles, every installed
command dispatch, expired-demo no-fallback, menu/delivery errors and API bootstrap/
missing-schema failures with shared diagnostic UUID. Existing combined reporting,
callback, permissions, idempotency and isolation tests are retained unchanged.

## Files changed

```text
apps/api/src/identity.ts
apps/api/src/index.ts
apps/api/src/telegram-demo.ts
apps/api/src/worker.ts
apps/api/tests/bot-runtime.test.mjs
apps/bot/README.md
apps/bot/src/commands.ts
apps/bot/src/demo/commands.ts
apps/bot/src/diagnostics.ts
apps/bot/src/index.ts
apps/bot/src/planning/shared.ts
apps/bot/src/registration/commands.ts
apps/bot/src/registration/menu.ts
apps/bot/src/visits/commands.ts
packages/contracts/src/index.ts
packages/contracts/src/telegram-diagnostics.ts
packages/contracts/tests/telegram-diagnostics.test.mjs
scripts/telegram-diagnostics.mjs
scripts/telegram-diagnostics.test.mjs
docs/telegram-runtime-investigation.md
```
