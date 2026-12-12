# Sales Visit

Sales Visit records field-sales Visits and Outlet Stock Reports for a Telkomsel
distribution workflow with partner Citra Indah. The Web Dashboard provides
role-based monitoring and administration; the Telegram Bot supports guided Visit
submission. Web Sales Force reporting now uses the same D1 operation and shared
validation as Telegram, using a dedicated single-submit Web form. The Sales
workspace includes scoped metrics, schedules, histories and stock reporting.
See [Sales workspace](docs/sales-workspace.md) and the current
[dedicated demo database architecture and operator runbook](docs/demo-database.md).
The existing `sales-visit-dev` DB is production-critical; demo business data uses
independent `sales-visit-demo`. Latest main includes both UUIDs; remote activation
still requires explicit owner approval and verification.

## Owner and combined reporting

Web and Telegram Visit creation now include optional product-level Stock Reports
in one atomic submission. Visits also expose complete linked stock and authorized
unlinked history; standalone stock pages redirect into reporting. Searches use a
shared 300ms debounce. `owner` inherits Admin capabilities and manages protected
accounts subject to per-realm last-active-Owner protection. Verified original
bootstrap Admin upgrade retains identity, relationships and the old receipt.
Use `ID_TELEGRAM_OWNER_PERTAMA=871331604`, not the old variable. See the
[current feature/migration/operator runbook](docs/owner-reporting.md) and
[implementation checkpoint](docs/owner-reporting-progress.md). Migration 0022 is
required in both active D1s; no remote migration/deployment is performed here.

Existing verified real Admins without bootstrap history now authenticate without
being promoted. See [legacy Owner recovery](docs/legacy-owner-recovery.md) for the
separate two-approver, fresh-identity-proof recovery CLI and additive migration 0023. Remote recovery is disabled until the reviewed account/key policy is pinned;
there is no public override or fabricated historical receipt.

## Schedule and product management

Jadwal Kunjungan now supports delegated Supervisor planning, bounded bulk previews,
edit/delete and weekly workload distribution. Daftar Produk adds Owner/Admin
create/rename/deactivate/reactivate, with active-product eligibility enforced for
new Web/Bot reports and immutable mutation audits. See the
[delivery, security, migration and separately authorized release runbook](docs/schedule-product-management-delivery.md).
Forward migration 0024 is required in **both** D1s before API → Bot → Web release;
no remote action was performed here.

## Sales Force console

Kelola Sales Force is the single administrative Sales Force destination, with
server-backed summaries/filters, member details, integrated Supervisor management
and grouped outlet weekday editing/removal/transfer. The product directory and
Penugasan Supervisor page remain available. This extension reuses the existing
schedule/audit schema and requires no new migration. See the
[implementation, tests and operator acceptance guide](docs/sales-force-console-delivery.md).

## Tech stack and workspace

pnpm workspaces and TypeScript, with independently deployed applications:

| Path                 | Purpose                                           | Stack                                                 |
| -------------------- | ------------------------------------------------- | ----------------------------------------------------- |
| `apps/api`           | Shared backend; owns database access              | Hono, Cloudflare Workers, D1                          |
| `apps/bot`           | Telegram interface; calls API via Service Binding | grammY, Cloudflare Workers                            |
| `apps/web`           | Dashboard                                         | React, Vite, TanStack Router, Tailwind CSS, shadcn/ui |
| `packages/contracts` | Shared types and validation                       | TypeScript, Zod                                       |
| `packages/db`        | Schema and migrations                             | Drizzle ORM, D1                                       |
| `docs`               | Feature guides, references and ADRs               | Markdown                                              |

## Local Development

All commands below run from the repository root. API, migrations, seed and Bot
use **local D1** in `apps/api/.wrangler/state`. No Cloudflare account or deployment
is required. Use synthetic data only; do not use remote D1, production bot tokens
or production webhooks.

### 1. Install dependencies

Install **Node.js 24.x** and **pnpm 10.30.1** (the version pinned in
`package.json`). With Node 24 active, install pnpm if needed:

```sh
npm install --global pnpm@10.30.1
node --version  # v24.x
pnpm --version # 10.30.1

git clone https://github.com/rtrivaldo/sales-visit.git
cd sales-visit
pnpm install
```

### 2. Configure local applications

```sh
cp apps/api/.dev.vars.example apps/api/.dev.vars
cp apps/web/.env.example apps/web/.env
cp apps/bot/.dev.vars.example apps/bot/.dev.vars
```

Skip the Bot copy if you only need API/Web. Do not overwrite existing local
configuration. Edit these files privately; actual env files are ignored by Git.

- **API:** the example allows only `http://localhost:5173` for local CORS.
  This overrides local vars without editing production `wrangler.jsonc`.
- **Web:** `VITE_API_URL=http://localhost:8787`. All `VITE_*` values are public;
  never put secrets there.
- **Bot:** create a separate BotFather test bot and fill in its token and a fresh
  webhook secret. Follow the [Bot setup](apps/bot/README.md) for the tunnel and
  safe webhook registration.

For Web + API **without Telegram**, set `APP_ENV="local"` and
`DEMO_AUTH_ENABLED="true"` in `apps/api/.dev.vars` (included in the example).
Leave `TELEGRAM_CLIENT_ID` empty and skip all Bot configuration/startup. After
seeding below, open `/login` and choose an account under **Demo Login**.
These are persisted sandbox D1 Users/sessions in DEMO_DB, not real Telegram
identities; live role-based authorization still applies.
Telegram Login remains available separately; preparation starts automatically,
while the popup opens only after an explicit **Masuk dengan Telegram** click.
See [demo/staging setup and safety](docs/demo-environment.md).

### 3. Prepare local D1

```sh
pnpm db:migrate:local
pnpm db:migrate:demo:local
pnpm db:seed:local # optional original synthetic fixtures
pnpm db:seed:demo:local # 21 demo accounts + operational fixtures
```

The real and demo seeds use distinct local bindings. Demo seeding uses guarded
fixture reconciliation: user-created/modified data is protected, not overwritten. Demo personas have no Telegram identity. The demo seed includes
1 Owner, 2 Admins, 4 Supervisors and 14 Sales Force users with distinct associations.
For Telegram-only registration/approval, see
[Bot account setup](apps/bot/README.md#local-accounts).

### 4. Start each application

Use a separate terminal for each command, from the repository root:

```sh
pnpm dev:api # http://localhost:8787
```

```sh
pnpm dev:web # http://localhost:5173
```

```sh
pnpm dev:bot # http://localhost:8788; requires Bot secrets
```

Start API before Bot and wait for Wrangler's `IDENTITY` Service Binding to show
as connected. Web and Bot can be run independently of each other; both use API.
Keep port 5173 free so Vite's origin matches the local CORS configuration.

### 5. Verify

```sh
curl --fail http://localhost:8787/health
curl --fail http://localhost:8788/health # if Bot is running
curl --fail -o /dev/null http://localhost:5173/ # if Web is running
```

Health endpoints return `status: "ok"`; they check liveness, not D1 or Service
Binding connectivity. Open `http://localhost:5173` for Web. API business endpoints
return 401 without a valid Web session. To verify the Bot-to-D1 path, follow the
[Telegram message test](apps/bot/README.md#test-messages-and-clean-up).

## Common commands

| Command                                     | Purpose                                                              |
| ------------------------------------------- | -------------------------------------------------------------------- |
| `pnpm typecheck`                            | Generate Worker types and check all workspaces                       |
| `pnpm check`                                | Lint and formatting checks                                           |
| `pnpm --filter @sales-visit/api test`       | API/Bot integration tests with disposable local D1                   |
| `pnpm --filter @sales-visit/db test`        | Database tests                                                       |
| `pnpm --filter @sales-visit/contracts test` | Shared validation tests                                              |
| `pnpm test:deployment`                      | Offline deployment-tool tests; no remote operations                  |
| `pnpm build:web`                            | Build the dashboard                                                  |
| `pnpm db:refresh:demo:local`                | Preview local synthetic data reconciliation (add `--apply` to write) |
| `pnpm db:refresh:demo:dev`                  | Preview verified Development fixtures (never Production)             |
| `pnpm preview:web`                          | Build and preview locally with Wrangler                              |

## Documentation

- Application setup: [API](apps/api/README.md), [Bot](apps/bot/README.md), [Web](apps/web/README.md).
- Domain language and open business questions: [CONTEXT.md](CONTEXT.md).
- Architecture decisions: [ADRs](docs/adr/).
- Detailed references: [API](docs/api-reference.md), [Bot commands and security](docs/telegram-bot-reference.md).
- Feature guides: [dashboard](docs/live-dashboard.md), [Web authentication](docs/web-auth.md),
  [user management](docs/admin-user-management.md), [Sales Force management](docs/sales-force-management.md),
  [Supervisor assignments](docs/supervisor-assignments.md), [Visit wizard](docs/design/telegram-visit-wizard.md).
- Operator-only releases: [CI/CD](docs/ci-cd.md), [deployment runbook](docs/deployment.md).
- Research and initial workflow sketches: [team FigJam](https://www.figma.com/board/xYjjlXsulf3fGKFFyNhd0W/Sales-Visit?node-id=0-1)
  (historical sketches are not current requirements).
