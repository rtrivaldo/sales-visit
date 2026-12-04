# Sales Visit Telegram Bot

A grammY Worker for registration, account administration, Outlets, schedules and
guided Visit reporting. It calls the API through the `IDENTITY` Service Binding;
only API accesses D1. No Telegraf setup is needed.

## Runtime webhook diagnostics

For an existing in-service bot returning webhook 500s, use the
[secure investigation and rollout runbook](../../docs/telegram-runtime-investigation.md),
not the fresh-bot Quick Start below. Health is liveness only. Preserve the existing
webhook and pending updates; never dump raw Wrangler tail envelopes or enable
payload/debug logging. The runbook provides an allowlisted live-tail filter.

## Demo Mode

`/demo` lists live eligible Web demo accounts grouped by role, without buttons.
`/demo_login account_id` selects or switches accounts. `/demo_status`
shows the selected account and remaining time; `/demo_logout` restores normal
Telegram authentication. Sessions last one hour and survive Worker restarts.
Reads and authorized writable operations use only the dedicated DEMO_DB. When
writes are disabled, business mutations are denied and the SF Visit wizard is a
simulation. Owner/Admin sandbox management follows shared permissions; real
Telegram identity changes and recipient notifications remain isolated.
The API must explicitly enable this in local/staging; Production always rejects it.
See [setup, security and local tests](../../docs/telegram-demo-mode.md).

## Quick Start

Already have a token? Use it only if it belongs to a **separate, dedicated test
bot**, not a production or shared bot. Its webhook must initially be unset. Stop
any Telegraf instance or polling client using that token; do not run competing
consumers. If needed, create a new test bot with the verified **@BotFather**.

All commands run from the repository root. Use Node.js 24.x, pnpm 10.30.1 and
[cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
(macOS: `brew install cloudflared`). See the root
[Local Development guide](../../README.md#local-development) for general prerequisites.

### One-time setup

```sh
pnpm install
cp apps/api/.dev.vars.example apps/api/.dev.vars # only if absent
cp apps/bot/.dev.vars.example apps/bot/.dev.vars # only if absent
```

Edit `apps/bot/.dev.vars` privately:

- `TELEGRAM_BOT_TOKEN`: your dedicated test bot's token.
- `TELEGRAM_LOCAL_TEST_BOT_USERNAME`: that bot's username, without `@`. The helper
  checks it against the token before every operation; this is a safety check,
  not permission to use a production bot.
- `TELEGRAM_WEBHOOK_SECRET`: a fresh test-only secret, e.g. 32 random bytes encoded
  as hex from a password manager. Allowed: `A-Z`, `a-z`, `0-9`, `_`, `-` (1–256 characters).

Never put credentials in CLI arguments, logs, screenshots or Git. The helper
reads only the ignored `.dev.vars`, not exported credentials. Web/OIDC is optional.

```sh
pnpm db:migrate:local
pnpm db:seed:local
```

These commands use API-local D1 in `apps/api/.wrangler/state`, not a remote DB.
Seed records are synthetic; they do not create approved Telegram accounts.
**Owner setup is optional for basic testing.** For first initialization or the
original Admin upgrade, follow [verified Owner setup](#first-time-owner-setup).
Do not manually insert a privileged user or bootstrap receipt.

### Daily development

1. Start API, then Bot, each in its own terminal:

   ```sh
   pnpm dev:api # http://localhost:8787
   ```

   ```sh
   pnpm dev:bot # http://localhost:8788
   ```

   Wait for Wrangler's `IDENTITY` binding to connect to local `sales-visit-api`.
   Restart Bot after changing `.dev.vars`. Do not use `--remote`.

2. In another terminal, expose Bot:

   ```sh
   cloudflared tunnel --url http://localhost:8788
   ```

   This account-free **Quick Tunnel** forwards public HTTPS requests to the local
   Worker. Telegram cannot deliver webhooks to your computer's `localhost`.
   Keep the tunnel running; no Cloudflare login or dashboard is needed. BotFather
   Web/OIDC login origins are unrelated to webhook delivery.

3. Copy the printed tunnel URL and register it:

   ```sh
   pnpm telegram:local webhook:set https://YOUR-TUNNEL.trycloudflare.com
   ```

   A restarted tunnel gets a new URL: run the command again. The helper preserves
   webhook-secret validation and accepts only HTTPS Quick Tunnel root URLs.
   It checks the current webhook and refuses unrecognized URLs, custom certificates
   or unexpected update types. It replaces only webhooks it previously recorded
   for this test bot in ignored `apps/bot/.wrangler/telegram-local-*.json` files.
   Keep those files until cleanup; do not run helper commands concurrently.
   An existing webhook from another tool is deliberately **not** taken over—use
   a separate test bot with an unset webhook instead. `pnpm telegram:test-bot`
   remains an operator-only deployment helper, not part of this workflow.

### Test messages and clean up

In a **private chat** with your test bot, send `/start`, `/help` and `/me`.
No Admin is needed for those commands. To exercise registration against local D1,
send `/register`, then `/me`; the account stays pending until approved. Do not
manually approve the configured bootstrap identity as an ordinary Admin.

For protected flows after [Owner setup](#first-time-owner-setup), use a consenting
second test account: `/register`, then Admin `/pending` and
`/approve SECOND_TELEGRAM_ID sales sf-01` after verifying the account and synthetic
SF link. The second account can use `/me` and `/salesvisit`, selecting seeded
Outlet `out-01`, then `/konfirmasi` or `/batal`. See the
[Visit wizard guide](../../docs/design/telegram-visit-wizard.md) for the exact flow.

When finished:

```sh
pnpm telegram:local webhook:delete
```

This removes only an owned test webhook and **discards pending test updates**.
Then stop the tunnel and Workers with Ctrl-C. Never alter production webhooks.

<a id="first-time-admin-setup"></a>

## First-time Owner setup

**Optional for basic testing; required for initial protected administration.**
Apply shared migrations through 0022 to both local bindings. The configured human
ID is `ID_TELEGRAM_OWNER_PERTAMA=871331604` in the API vars, not the Bot ID or
BotFather OIDC Client ID. Use a verified private Telegram interaction (or verified
OIDC login); configuration alone is never identity proof. Do not synthesize SQL
users, Telegram associations or bootstrap receipts.

If a fresh local environment needs a trusted human-ID lookup before webhook
registration, send your own unique marker and run:

```sh
pnpm telegram:local user-id YOUR-EXACT-MARKER
```

The helper requires an unset webhook and one unique private human sender; use
8–128 letters/digits/`_`/`-`, no forwards. It neither creates an account nor grants
Owner, and does not replace verified application authentication. Keep its output
private; arbitrary third-party lookup bots/names are not evidence.

On a truly eligible first verified interaction the API atomically creates Owner,
identity, audit and receipt. An existing original Admin upgrades only when the
configured ID, immutable old receipt, verified association and same active Admin
all match. IDs/business links/history are preserved. Initialization then closes
permanently, including after later demotion; changing the configured ID is not
recovery. Missing/unsafe evidence requires explicit audited operator review, not
registration/approval or direct role SQL.

Follow the [current bootstrap/recovery/runbook](../../docs/owner-reporting.md)
and verify `/me` reports **Owner** before protected actions. Owner retains Admin
capabilities, can manage protected Admin/Owner accounts and cannot remove the last
active Owner in that realm. Later users register pending and receive normal
Owner/Admin approval; there is no development authorization bypass.

## Visit entry and Telegram command menu

Sales Force users can send `/buatlaporankunjungan` (description: **Membuat laporan
kunjungan outlet**) to start/resume the existing durable Visit wizard. `/salesvisit`
is retained as an alias. Week and Ya/Tidak choices and final confirmation have
inline buttons; optional stock uses **Ya / Lewati**, selected-realm product IDs
and nonnegative quantities before review. `/batal`, text answers and `/konfirmasi`
remain compatible; one operation persists Visit/stock/items or rolls everything back.

With both demo flags enabled in an approved development environment, demo Sales
Force accounts persist real Visits through the shared operation and return actual
report IDs. With writes disabled, the wizard remains an isolated simulation.
Apply shared migrations through 0022 to both DBs before API/Bot rollout, then re-login existing demo
sessions. See [writable reporting status and limitations](../../docs/demo-writable-reporting.md).

After deployment, send `/help` or `/start` in the private chat to synchronize its
role-aware Telegram command menu. Demo login/switch/logout also synchronizes it.
Demo SF menus use normal reporting labels when writable, simulation labels otherwise;
Owner/Admin/Supervisor demo menus omit SF entry. Telegram identity mutations in
Demo Mode remain denied. Web Demo Owner/Admin User/SF management
now supports owned sandbox records; see [capabilities and identity-safe equivalents](../../docs/demo-admin-and-visit-export.md). No BotFather/global
command update or webhook rotation is required. See the
[command reference](../../docs/telegram-bot-reference.md#telegram-command-menu-synchronization).

## Common commands and documentation

```sh
pnpm --filter @sales-visit/api test # offline Bot/API integration tests
node --test scripts/telegram-local.test.mjs # offline helper tests
pnpm typecheck
pnpm check
```

- [Bot command grammar, security, test coverage and attribution](../../docs/telegram-bot-reference.md).
- [Outlet/Schedule contracts](../../docs/design/outlet-schedule-foundation.md),
  [command parity](../../docs/design/telegram-bot-parity.md).
- [Identity invariants and bootstrap](../../packages/db/IDENTITY.md).
- [Operator-only deployment and recovery](../../docs/deployment.md) (not needed locally).
