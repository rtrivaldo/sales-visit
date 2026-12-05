# Owner and combined Visit/Stock reporting

This is the current feature and rollout runbook. It supersedes first-Admin setup
and standalone Web stock-page instructions in earlier milestone documents. No
remote operation, deployment, webhook change, commit or push was performed as
part of implementation. See [progress and verification](owner-reporting-progress.md)
and [the dedicated-D1 maintenance runbook](demo-database.md).

## Active targets and configuration

| Binding | Database                                        | UUID                                   |
| ------- | ----------------------------------------------- | -------------------------------------- |
| DB      | sales-visit-dev — production-critical real data | `66aadb98-21f9-413e-8646-7347555b2268` |
| DEMO_DB | sales-visit-demo — independent demo data        | `d313490f-a701-4a14-bf4a-397d1ab00de5` |

The UUIDs are already in latest main. Their existence/configuration was **not**
attested remotely here. Validators still reject missing/placeholder, identical,
real/reserved collisions, wrong names/bindings and unexpected deployment targets.
The reserved `sales-visit` DB is outside this rollout. Keep existing Workers:
`sales-visit-api-dev`, `sales-visit-bot-dev`, `sales-visit-dev`, existing URLs,
BotIdentity Service Binding, origins, Telegram client ID and webhook.

Active/local API configuration and environment examples now use:

```dotenv
ID_TELEGRAM_OWNER_PERTAMA=871331604
ACCOUNT_REALM_MODE=dual-d1
```

`ID_TELEGRAM_ADMIN_PERTAMA` is no longer read. Do not maintain both variables or
use changing the configured ID as an account-recovery method. First-Owner
initialization is only available through verified OIDC plus consumed challenge or
the trusted, authenticated Telegram sender boundary. No public bootstrap endpoint.

## Combined reporting

The existing Visit fields/validation remain. Web adds **Laporan Stok (opsional)**
and **Sertakan laporan stok**. It reuses product/quantity controls and the selected
Outlet; account/SF come from current authentication. Unchecked means no stock
payload. Checked requires at least one distinct valid Product and valid whole
quantity, including zero. Product search uses the selected realm catalog.

There is one POST `/visits` with one retained UUID `Idempotency-Key`. The existing
optional contract remains backward compatible:

```json
{
  "...existingVisitFields": "unchanged",
  "stockReport": {
    "reportedAt": "2026-12-01T00:00:00.000Z",
    "items": [{ "productId": "PRODUCT_ID", "quantity": 0 }]
  }
}
```

The example abbreviates existing Visit fields, not a literal complete request.
Never supply a stock Visit ID, Outlet, reporter/SF or actor. The server generates
Visit/report IDs, derives attribution, validates assignment/catalog/ownership and
uses one selected-D1 batch for Visit, StockReport, items and required audit writes.
A later failure rolls back all writes. Deterministic IDs are immutable recovery
receipts; retries compare canonical complete data, not just existence. Conflicting
payloads are 409s. Unknown transport outcomes freeze the original Web payload/key;
retries cannot create another logical report. Success invalidates data and opens
the persisted Visit detail. The separate StockReport service/API remains for
historical/other authorized clients; storage concepts/tables are not merged.

Telegram `/buatlaporankunjungan` and `/salesvisit` share the durable wizard. After
existing questions: **Apakah ingin menyertakan laporan stok?** → **Ya / Lewati**.
Ya loads the realm catalog; enter `ID_PRODUK JUMLAH`, repeat or correct a product,
then **Selesai**. A report cannot finish empty. Product IDs and quantities are
revalidated by the shared operation. Confirmation includes stock quantities and
persisted IDs; `/detailvisit`/`/detailstok` read the same records as Web.

Revision/key/message/generation guards, TTL, `/batal`, callback fencing, frozen
submissions and receipt recovery remain. Existing review/submitting/submitted
drafts without stock remain valid; partially answered drafts continue into the
new choice. Writable demo persists only in DEMO_DB; read-only demo validates and
records only its simulation draft/receipt, not business reports.

## Detail, history and routes

- Removed the **Hasil kunjungan** card. Notes/follow-up remain in Visit information;
  no columns/data removed. The historical-value explanation appears once, muted,
  immediately before stock. Missing remains `—`; zero and false remain distinct.
- Stock details contain complete product-level quantities. Ordinary
  `/visits/:id` returns all authorized linked reports; Web explicitly requests
  `stockPage=first` and offers **Muat laporan berikutnya** when appropriate.
- `/stock-reports?view=page&visitId=ID&limit=100&offset=N` supplies complete subsequent
  pages. Both data and total predicates require current reporter scope and access
  to the parent Visit. No unrelated Outlet report scan or silent 100-row cap.
- The Visits interface includes paged **Laporan stok historis tanpa kunjungan** via
  `/stock-reports?view=page&unlinked=true`. Historical NULL Visit IDs are preserved,
  never backfilled/fabricated. Every authorized record remains reachable.
- `/stock-reports/new` redirects to `/visits/new`; `/stock-reports` and legacy
  `/directory?kind=stock-reports` redirect to `/visits#historical-stock`.
- `/stock-reports/:id` first checks authorized access, then redirects to its linked
  Visit, or the Visits historical section when unlinked. Unauthorized IDs do not
  expose a redirect destination. A historical ID may require paging in that
  section; the direct authorized API detail is retained.
- Standalone stock creation/detail components and stock navigation entries are
  removed. Metrics remain. Router is code-based; there is no generated route tree.

## Search behavior

`useDebouncedValue`, `useDebouncedSearch` and `DebouncedSearchInput` provide a
shared **300ms** default. Raw input changes immediately; API/filter/URL commits
are coalesced, normalized once and cancel on unmount/account scope change. URL
back/clear replaces pending text; a router echo does not erase newer typing.
Pagination resets with the effective query. Native select/date/status/role filters
remain immediate. There are no text-searching combobox primitives in this tree;
existing selects retain their keyboard behavior.

Audited text searches: Users (including visible names/Telegram/sandbox references),
Sales Force master/directory, Outlets, schedules, Visit history, product directory,
Supervisor assignment groups, and combined-form product selection. Product fetches
abort replaced requests and ignore late responses. Route loaders retain TanStack
navigation race protection; the API helper additionally rejects responses after
credential changes. Cache keys remain realm/account/role/link/generation scoped.
No polling, new refresh buttons or strict real-time push guarantee.

## Permission matrix

All entries require an **active**, authenticated account. Pending/rejected/disabled
role values confer no permissions. Owner is not tied permanently to one person;
multiple Owners are supported.

| Capability                                     | Owner                               | Admin                        | Supervisor          | Sales Force                      |
| ---------------------------------------------- | ----------------------------------- | ---------------------------- | ------------------- | -------------------------------- |
| Operational monitoring/export                  | All authorized realm data           | Same                         | Assigned team       | Own                              |
| Existing master-data/assignment administration | Yes                                 | Yes                          | Existing reads only | Assigned/own reads               |
| Submit Visit + optional stock                  | SF-only workflow, not impersonation | No                           | No                  | Assigned Outlet, own attribution |
| Approve/create/import normal users             | Yes                                 | Yes                          | No                  | No                               |
| Assign Owner                                   | Yes                                 | No                           | No                  | No                               |
| Demote/disable protected active Admin          | Yes                                 | No                           | No                  | No                               |
| Control Owner (including enable)               | Yes, last-active rule               | No                           | No                  | No                               |
| Enable disabled non-Owner Admin                | Yes                                 | Existing capability retained | No                  | No                               |
| Account deletion                               | No new endpoint                     | No new endpoint              | No                  | No                               |

Shared capability helpers govern administrative UI/role choices. SQL permissions,
status/association checks and last-active-Owner checks execute again inside the
serialized mutation batch. Admin cannot gain Owner via altered JSON, Bot commands,
imports, sandbox creation or stale credentials. Imports are all-or-nothing,
creation-only, and cannot overwrite existing accounts. Ownership/SF links and
audits survive role/status changes. Existing sessions read current roles.

Last-active-Owner guards count within the selected D1. In real DB only verified
real identities count, excluding unlinked legacy demo personas. Demo counts its
own sandbox Owners. Update/delete triggers are additional defense. Demo reset's
reviewed maintenance state temporarily suspends its invariant while credentials
are invalidated and the complete fixture baseline is restored; app demo access
fails closed during that state. Real metadata cannot enable this reset override.

## Migration 0022 and bootstrap evidence

`0022_owner_role.sql` rebuilds users and the complete dependent table graph to
extend CHECKs. It copies full rows to transaction-local shadow tables, drops
children before parents, restores parents before children and recreates official
indexes/views. FK enforcement is never disabled. Stock/business records and all
initialization/audit evidence remain. Shadow tables are removed before completion.
Both draft CHECKs allow `stockChoice`/`stockItems`; demo audit roles include Owner.
Drizzle declarations, complete 0022 snapshot and journal metadata are synchronized.
Prior manual 0015–0021 journal entries are registered without rewriting their SQL.
Future generated rebuilds must explicitly preserve Owner triggers/handwritten
views; do not deploy an unreviewed schema diff.

- Fresh eligible real installation: verified configured sender atomically creates
  active Owner, verified identity, `first_owner_bootstrap(kind=fresh)` and audit.
- Existing first Admin: require configured ID, immutable `first_admin_bootstrap`,
  matching verified identity association and that same active Admin. In one batch,
  append `setrole` audit, promote only its role and add the new Owner receipt
  (`kind=upgrade`). User ID, old receipt, identity, links and history are retained.
- Receipt closure is permanent: repeated login/migration does not re-promote,
  repair a disabled/demoted account, or create another Owner after config changes.
- A pre-existing unrelated Admin/identity is never adopted. Missing, mismatched,
  disabled or unsafe original evidence fails closed, not auto-registration.
- New receipt references remain restrictive evidence, not a reason to delete users.

### Audited operator recovery (unsafe evidence)

The confirmed missing-receipt legacy case now has an implemented, separately
approved [0023 recovery CLI and P0 authentication fix](legacy-owner-recovery.md).
Existing verified active real Admin access is not contingent on Owner promotion.
Use that runbook for this incident; the general evidence principles below still
apply, but do not invent a historical receipt or run ad-hoc role SQL.

1. Keep writers/ingress frozen. Record the incident, two-person approval, intended
   real DB UUID, target stable User ID and independently verified Telegram proof.
   Back up both DBs and rehearse restoration into independent disposable targets.
2. Inspect both receipts, identity association, status/role, related audits and
   relationships privately. Never paste credentials/JWTs/backups into logs/Git.
3. If another active Owner exists, use its normal audited role/enable operations.
   Do not edit receipts or change the configured bootstrap ID to grant privilege.
4. If the original receipt/association is valid but the original Admin is disabled,
   an already authorized Admin may perform the existing audited enable operation
   after approval. If unavailable, a separately reviewed D1-operator transaction
   may enable **only that exact original Admin**, with an `access_audit` enable
   record identifying the verified initiator and external operator/change/proof
   evidence. Recheck exact receipt/identity/status in that same transaction; do
   not change identity, role, IDs or history. Then the actual configured sender
   must authenticate normally to complete the verified Owner upgrade.
5. Missing/inconsistent evidence must be recovered from independently trusted
   backup/history, never invented from an env variable or ID prefix. Without
   trustworthy evidence, keep automatic initialization closed and escalate for a
   separately approved, audited recovery migration. There is intentionally no
   public/unverified override, reset, guessed receipt or automatic reassignment.
6. Compare canonical rows/FKs and audit/receipt closure, test real and demo isolation,
   record approval/outcome and only then reopen writers. No recovery is run here.

## Deterministic Demo Owner and maintenance

`demo-owner-01` / **Pemilik Demo**, active Owner, stable fixture timestamps, no
Sales Force link and **no Telegram identity association**. Web and Telegram demo
pickers expose it. It never uses `871331604` as a sandbox identity. Existing two
Admin/four Supervisor/fourteen SF personas remain (21 total). Provenance and the
exact ownership view recognize the new baseline; edited/conflicting rows stay
protected. No account role is granted from provenance.

Migration/demo marking and reset refuse real identities and either bootstrap
receipt in DEMO_DB. Seed/refresh reconciliation, immutable transfer, independent
verification and separately confirmed source cleanup retain their target/FK/
backup/freeze protections. Audits and unlinked historical reports are preserved.
Reset archives business audits, invalidates demo sessions/drafts, restores the
Owner plus other fixtures and retains schema/migration history. It never resets
real DB or removes real routing tombstones. See the dedicated-D1 runbook for
manifest formats, guarded confirmations and interrupted-operation handling.

## Owner-controlled activation — not executed

Run only after owner approval, exact remote DB attestation, sufficient D1 capacity,
private backups and a verified restore rehearsal for **both** DBs. Enforce a real
API/Bot ingress/write freeze and drain in-flight work; a read-only demo flag alone
cannot freeze real writers. Preserve old binaries/configuration for incident
analysis; do not change webhook configuration or recreate Workers.

1. Review current deployed/applied versions privately. Rehearse the populated
   previous-schema upgrade and compare all rows/FKs/indexes/views/receipts. Ensure
   enough temporary storage for the copied user dependency graph.
2. Set the renamed variable in reviewed active/local configuration and any private
   environment overrides. Confirm `871331604` and remove obsolete overrides.
3. Validate and apply only pending migrations in the two approved active DBs:

```bash
node scripts/dev-sandbox-config.mjs
pnpm db:migrate:dev
pnpm db:migrate:demo:dev
```

Do not invoke reserved/future remote scripts, replay 0020/older migrations,
use `db:push`, disable FKs or reset/seed real DB. Native local tests prove a
repeated Wrangler migration command does not replay 0022. 4. Keep the freeze. Inspect both `PRAGMA foreign_key_check`, metadata, unchanged
business rows, original receipt and empty/new Owner receipt state. Migration
alone does not promote a person. Existing legacy transfer/cleanup is optional,
not part of a normal Owner upgrade; never run cleanup to fix roles. 5. Reconcile the Demo Owner with existing protected-conflict behavior:

```bash
pnpm db:refresh:demo:dev --dry-run
pnpm db:refresh:demo:dev --apply --confirm=sales-visit-demo
```

Back up demo first. Review the entire plan/conflicts; no force overwrite. 6. Deploy the existing API, Bot and static Web only after separate release approval:

```bash
pnpm deploy:api:dev
pnpm deploy:bot:dev
pnpm deploy:web:dev
```

7. With ingress restricted to approved acceptance actors, the actual `871331604`
   logs in through verified Web OIDC or trusted Bot `/me`. Confirm original User ID,
   role Owner, unchanged legacy receipt/identity/links, new singleton Owner receipt
   and one promotion audit. Repeated Web/Bot login creates no further promotion.
8. Use fresh browser assets/sessions and explicit demo login. Test both realms:
   Owner/Admin lifecycle protections, last Owner races, all three optional-stock
   paths (none/valid/invalid), Bot ↔ Web IDs/quantities, historical NULL values,
   stock pagination, read-only demo, search clearing/races and expired-demo logout.
   No sandbox notifications may reach numeric sandbox references.
9. Only reopen writers after acceptance and recorded approval. If any step fails,
   keep the freeze, inspect privately and use reviewed recovery. Do not roll back
   to binaries that do not understand Owner/new draft steps after enabling writers;
   reconcile new writes and use a reviewed fix-forward/backup plan. Never silently
   delete Owner receipts or demote all Owners to make old code work.

For disposable local development use `db:migrate:local`,
`db:migrate:demo:local`, `db:seed:demo:local`; these are explicitly local. The
verification suite uses temporary native D1 directories, not the user's local
application state.
