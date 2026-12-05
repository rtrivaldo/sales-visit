# Sales Visit API

Hono API on Cloudflare Workers, backed by D1 through `@sales-visit/db`.
The Web uses authenticated HTTP endpoints; the Bot uses the private `BotIdentity`
Service Binding. Only this Worker owns D1.

## Owner and combined reports

Migration 0022 adds Owner constraints/initialization evidence and stock wizard
steps to the shared schema. Verified bootstrap uses
`ID_TELEGRAM_OWNER_PERTAMA=871331604`; the existing first-Admin receipt is retained
for a strictly verified, idempotent upgrade. Visit creation accepts the existing
optional stock contract and persists the combined operation atomically. Owner
inherits administrative handlers with transaction-time protected-account checks.
Linked stock pagination (`visitId`) and unlinked history (`unlinked=true`) enforce
current realm/role/parent scope. See the [current runbook](../../docs/owner-reporting.md)
for configuration, recovery and owner-controlled rollout; no remote actions here.

## Legacy Admin authentication and Owner recovery

P0 permits only verified active real Admin authentication in the no-receipt legacy
case, preserving role and logging a handled recovery condition. Database/identity/
configuration faults still fail closed. P0 is schema-compatible with 0022/0023.
P1 is a separate operator CLI, not HTTP/RPC: pinned two-person approval, fresh
OIDC proof, private backup/freeze evidence, signed recovery window and single-
statement audited promotion. See [exact runbook](../../docs/legacy-owner-recovery.md).
No remote recovery/deployment is performed here.

## Local development

Follow the root [Local Development guide](../../README.md#local-development)
for Node/pnpm, dependencies and local migrations/seed. From the repository root:

```sh
cp apps/api/.dev.vars.example apps/api/.dev.vars # first setup only
pnpm dev:api
```

Keep that terminal running; check health from a second terminal:

```sh
curl --fail http://localhost:8787/health
```

The example sets `WEB_ORIGINS=http://localhost:5173` for local Web CORS only.
The example enables Demo Login with `APP_ENV=local`, `DEMO_AUTH_ENABLED=true`
and persisted SF reporting with `DEMO_WRITE_ENABLED=true`.
Run `pnpm db:migrate:local`, `pnpm db:migrate:demo:local` and
`pnpm db:seed:demo:local`, then start Web; no Bot
or Telegram configuration is needed. Set `TELEGRAM_CLIENT_ID` only if testing
Telegram Login; otherwise leave it empty (only Telegram Login fails closed). Restart
Wrangler after changing local vars. Do not edit production `wrangler.jsonc` for
local setup or broaden the allowlist to `*`.

Local commands select `wrangler.local.jsonc` and independent `DB` / `DEMO_DB`
bindings in `apps/api/.wrangler/state`. The database package's own sandbox is
separate. Preserve existing local state. Seed/refresh protects user modifications;
reset is a separate explicit, backup-gated operation. Never add `--remote` to
local commands. See [the current database runbook](../../docs/demo-database.md).

`/health` is liveness only. Business reads require a valid Web session; public
HTTP Visit and Stock Report writes require an active Sales Force session and
UUID `Idempotency-Key`, with transaction-time authority checks. Linked reports
may also be submitted with a Visit. Eligible demo SF writes additionally require
both demo flags, an approved dual-D1 environment, dedicated demo binding and
current role/assignment authority. Visit submissions also require a current schedule assigning the Outlet to
that SF on any weekday, including Telegram confirmations. See
[Visit outlet options and authorization](../../docs/visit-outlet-authorization.md).
Demo Admin business management now uses the dedicated DB with normal role-based
permissions; real Telegram identity changes are never performed in that DB.
Apply the same shared migrations through 0021 to both active targets before
cutover. Migration 0020 and verified first-Admin initialization remain preserved. Visit history supports real
XLSX export at `GET /visits/export.xlsx` (2,000-match maximum, all active filters).
See [management, identity safety and export runbook](../../docs/demo-admin-and-visit-export.md).
See [writable reporting status and runbook](../../docs/demo-writable-reporting.md).
`GET /dashboard/summary` serves the same role-scoped aggregation to Web and Bot.
See [Sales workspace, migration 0016 and demo refresh](../../docs/sales-workspace.md).
See [demo/staging setup](../../docs/demo-environment.md) or
[Telegram Admin setup](../bot/README.md#local-accounts).

## Common commands

```sh
pnpm db:migrate:local
pnpm db:migrate:demo:local
pnpm db:seed:local
pnpm --filter @sales-visit/api test
pnpm --filter @sales-visit/api typecheck # regenerates ignored Worker types
```

## Documentation

- [API contracts and implementation reference](../../docs/api-reference.md).
- [Web authentication, CORS and rate limits](../../docs/web-auth.md).
- [Dashboard contracts and permissions](../../docs/live-dashboard.md).
- [Bot setup and local Service Binding](../bot/README.md).
- [Identity invariants and Admin bootstrap](../../packages/db/IDENTITY.md).
- [Outlet/Schedule RPC](../../docs/design/outlet-schedule-foundation.md),
  [Visit wizard](../../docs/design/telegram-visit-wizard.md).
- [Operator-only deployment runbook](../../docs/deployment.md).
