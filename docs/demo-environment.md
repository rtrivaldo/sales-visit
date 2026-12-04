# Demo authentication and dedicated test data

The active deployment serves real and demo accounts through the same Web, Bot and
API Workers. Their datasets are now independent D1 databases, not shared business
tables protected only by fixture flags. See the complete
[architecture, migration, transfer, reset and rollback runbook](demo-database.md).

## Local Web + API without Telegram

Use Node 24 / pnpm 10.30.1. Copy examples only on first setup; do not overwrite
existing private configuration.

```bash
pnpm install --frozen-lockfile
# First setup only:
cp apps/api/.dev.vars.example apps/api/.dev.vars
cp apps/web/.env.example apps/web/.env
pnpm db:migrate:local
pnpm db:migrate:demo:local
pnpm db:seed:demo:local
pnpm dev:api
# Another terminal:
pnpm dev:web
```

Open `http://localhost:5173/login` and choose a persona under Demo Login. No Bot
startup or Telegram credential is needed. Telegram login configuration/SDK
preparation now starts automatically, but no popup opens without an explicit
**Masuk dengan Telegram** click. Missing Telegram configuration does not prevent
Demo Login.

Local vars:

```env
APP_ENV=local
ACCOUNT_REALM_MODE=dual-d1
DEMO_AUTH_ENABLED=true
DEMO_WRITE_ENABLED=true
WEB_ORIGINS=http://localhost:5173
TELEGRAM_CLIENT_ID=
```

`wrangler.local.jsonc` defines independent local DB / DEMO_DB bindings. Guarded
migration marks only DEMO_DB as demo. Missing/incorrect bindings or metadata fail
closed. The reserved `wrangler.jsonc` configuration is not used for local API
startup and must not be used remotely for this rollout.

## Authentication and permissions

- Demo account choices and credentials come only from DEMO_DB. Eligible active
  accounts need valid display names/roles, no Telegram identity and an exclusive
  SF link for Sales Force. Ordinary new demo records need no fixture fingerprint
  or `demo_only` marker for authorization.
- Demo Web credentials have a routing discriminator plus random opaque material;
  their full hashes, realm, expiry, revocation and live account are validated in
  one selected DB. Identical account IDs across real/demo DBs are supported.
- A trusted Telegram sender can select the same personas. The real routing table
  stores only sender/generation/expiry tombstones; effective accounts, local
  credentials, business drafts and records remain in DEMO_DB.
- Real first Admin `871331604` is initialized only after verified real Telegram
  authentication, never as a demo persona. The completed atomic bootstrap and
  one-action login security are preserved.
- Demo Admin can manage users, sandbox registration/approval, imports, Sales
  Force, Outlets, assignments and supported schedules/monitoring/export. Identity
  operations use sandbox references, not real Telegram identity associations.
- A real Admin must explicitly enter Demo Mode to create testing accounts. Real
  operations never write demo business rows into DB.
- Supervisors retain team scope; Sales Force retains ownership and current
  assigned-outlet validation. Database separation does not replace RBAC.
- Read-only mode (`DEMO_WRITE_ENABLED=false`) still permits authorized reads,
  denies business writes, and preserves the existing non-persisting Telegram
  simulation. Credentials can still be revoked safely.

## Fixtures and synchronization

The deterministic fixture builder provides 1 Owner (**Pemilik Demo**,
`demo-owner-01`), 2 Admins, 4 Supervisors, 14 Sales Force users (21 total), 35 Outlets, 4 Products, 156 Visits and 78 Stock Reports with their items and
schedules. Guarded refresh updates the reporting calendar while protecting
modified/user-created records and real provenance receipts. Do not execute raw
seed SQL against the production-critical real DB.

Web and Telegram query the same authoritative records and shared services within
each realm. Products are independent catalogs. Web route invalidation,
focus/reconnect/visibility revalidation and credential-scoped state prevent stale
cross-persona data; no periodic copying or real-time push infrastructure exists.

## Operational safety

- `sales-visit-dev` / DB is production-critical regardless of its suffix.
- Demo seed, refresh and reset target only `sales-visit-demo` / DEMO_DB.
- Remote commands reject the unprovisioned demo UUID until supplied by the owner.
- Shared migrations apply to both DBs; reserved `sales-visit` is outside scope.
- Old shared/staging seed entrypoints are disabled. Historical staging templates
  are not active deployments and their validation creates no resources.
- Transfer, cleanup and reset are separate guarded procedures with dry-run,
  exact target identity verification, canonical comparisons, backup/restore and
  maintenance write-freeze evidence. No source deletion occurs during transfer.

Use the [current operator commands and manual checklist](demo-database.md), not
historical commands that confirm `sales-visit-dev` for demo refresh.
