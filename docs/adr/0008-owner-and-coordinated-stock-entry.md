# ADR-0008 — Owner authority and coordinated Visit/Stock entry

- **Status:** Accepted for implementation; remote activation remains operator-controlled
- **Date:** 2026-12-04

## Context

Administrative accounts need a higher, multi-person Owner authority without a
permanent configured-ID privilege override. Existing verified first-Admin evidence
must survive the transition. Sales Force should enter Visit and optional stock
once, while historical independent stock and the two account realms remain valid.

## Decision

- Add `owner` above `admin`, with shared capability/assignment helpers and live
  serialized SQL checks. Admin cannot assign/control Owner or reduce protected
  active Admins; Owner can, subject to the per-realm last-active-Owner invariant.
- Rename initial identity configuration to `ID_TELEGRAM_OWNER_PERTAMA`. Preserve
  `first_admin_bootstrap` as immutable history, add `first_owner_bootstrap`, and
  require matching verified original identity/receipt/active Admin for upgrade.
  Fresh initialization and upgrade are atomic and permanently close on receipt.
- Add migration 0022 to both D1s, rebuilding the complete affected FK dependency
  graph without disabling enforcement. Keep official indexes/views/history and
  add last-Owner triggers. Demo reset's maintenance override is forbidden in real
  metadata and unavailable to application clients.
- Reuse the optional stock contract and one Visit operation/batch from both Web
  and Telegram. Stock remains a separate timestamped concept and table, optional
  for a Visit; no invented one-report-per-Visit rule or historical backfill.
- Place full authorized linked stock and paged unlinked history inside Visits,
  redirect old stock routes and remove their standalone navigation/components.
- Use shared 300ms search debounce with immediate input, scoped cancellation,
  pagination reset and stale-response handling; non-search filters stay immediate.

## Compatibility and consequences

ADR-0003's separate concepts/optional link remain intact; ADR-0002's same shared
operations/data per channel and ADR-0007's independent realms remain authoritative.
This supersedes only earlier first-Admin naming and standalone Web stock entry.
Multiple Owners are supported. Account deletion/reassignment and automatic
privilege recovery are not introduced. Missing bootstrap evidence is an operator
incident, not permission to guess identities, rewrite receipts or reset real data.

A write/ingress freeze, reviewed backups/capacity, migrations and coordinated
API/Bot/Web activation are required. Old binaries do not understand Owner/new
wizard steps, so rollback after opening writers requires a reviewed data-aware
plan, not dropping constraints/receipts. No remote operation is performed here.

See [the current runbook](../owner-reporting.md) and
[implementation/verification checkpoint](../owner-reporting-progress.md).
