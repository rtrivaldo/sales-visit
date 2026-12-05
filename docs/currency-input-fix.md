# Rupiah input normalization and caret fix

## Confirmed cause

Started from clean `main`, `d57a3a4`. The old controlled input stored its formatted
text back into form state. It stripped existing separators only when React's change
event had `inputType=insertText` with digit `data`, or a deletion input type.

With absent metadata, typing to `1000` first yields `1.000`. Appending another zero
produces `1.0000`; the strict Rupiah parser correctly rejects that malformed grouping.
The component then stores the unnormalized text. Its `previousValid` guard becomes
false, so further digits never regroup: **`1.000000`**, exactly the reported numeric
display. A controlled React DOM regression test reproduced this before the fix
(`currency-before.log`). This confirms the application failure path, not a separately
proven iOS engine defect; no physical device event trace was available.

The old implementation also assumed `Intl` always returned `Rp ` with an ASCII
space when removing the prefix, and queued caret restoration using uncancelled
animation-frame callbacks. Locale prefix variation could leave `Rp` editable;
queued old caret positions could overwrite more recent edits.

## Scope and implementation

All editable currency usages were inspected. The shared `RupiahInput` is rendered
by currency-kind Visit questions: **Saldo Digipos** and **Total Belanja**. Both were
affected. Read-only currency summaries/details are not this editor. Stock quantities,
reporting year and other numeric fields are not currency inputs and are unchanged.

- The form now receives canonical **digit strings**, not grouped display text.
  Strings retain exact large/invalid drafts and distinguish empty from zero; the
  existing shared parser/schema still convert valid values to numeric API payloads.
- Display is derived separately using Indonesian groups of three and the existing
  static `Rp` addon. No locale-dependent currency-prefix stripping or new dependency.
- Edits are inferred against the previous numeric display and normalized before
  regrouping. Basic typing never requires `InputEvent.data` or `inputType`; absent
  metadata, null data and replacement events are covered.
- Native `beforeinput`, keyboard and selection information are optional caret/
  deletion hints, not a formatting gate. Separator-only deletion with a known
  collapsed caret removes the adjacent logical digit. Without reliable direction,
  it crosses the separator rather than guessing and deleting unrelated data.
- Selection is mapped by logical digit positions and restored in a layout effect
  after the controlled React commit, before paint. Caret-only changes also commit.
  There are no queued animation-frame caret callbacks to race or outlive unmount.
- `type="text"` and `inputMode="numeric"` are explicit. Existing input-group,
  labels, required/invalid state and forwarded refs/callbacks are retained.
- Strict pasted-format validation remains: formatted/unformatted valid Rupiah is
  normalized; negative/fractional/malformed text stays invalid rather than silently
  stripping arbitrary characters. Overflow is not rounded, clamped or truncated.
- Composition drafts are not reformatted mid-composition; end/blur commits them.

No shared validation, numeric limits, API/database contracts, database/schema,
Worker configuration or dependencies were changed. No application/remote database,
deployment, commit or push operation was performed.

## Changed files

| File                                                       | Purpose                                                                                        |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `apps/web/src/features/visits/components/rupiah-input.tsx` | Raw/display separation, explicit text/numeric input, controlled caret and composition handling |
| `apps/web/src/features/visits/lib/rupiah-input.ts`         | Reusable normalization/grouping/edit-selection logic, no floating-point formatting of overflow |
| `apps/web/tests/rupiah-input.test.mjs`                     | Controlled React input regression/edit/caret/clipboard/validation/locale/composition coverage  |
| `apps/web/tests/sales-workflow.test.mjs`                   | Assert raw callback representation and real two-currency form payload/overflow behavior        |
| `docs/currency-input-fix.md`                               | This investigation/results/device acceptance report                                            |

The user's explicit regression-test requirement supersedes the older prototype
no-frontend-test guidance; existing React/esbuild/Happy DOM infrastructure is reused.

## Verification

Supported Linux Node 24.16.0 / pnpm 10.30.1; logs under
`~/.cache/sales-refactor/currency-*.log`.

| Command                                     | Result                             | Log                       |
| ------------------------------------------- | ---------------------------------- | ------------------------- |
| `pnpm --filter @sales-visit/web test`       | PASS, 41 tests                     | `currency-web.log`        |
| `pnpm --filter @sales-visit/contracts test` | PASS, 30 tests                     | `currency-contracts.log`  |
| `pnpm typecheck`                            | PASS, all workspaces               | `currency-typecheck.log`  |
| `pnpm lint`                                 | PASS, no diagnostics               | `currency-lint.log`       |
| `pnpm format:check`                         | PASS                               | `currency-format.log`     |
| `pnpm test:deployment`                      | PASS, 234 tests                    | `currency-deployment.log` |
| `pnpm build:web:dev`                        | PASS; existing large-chunk warning | `currency-build.log`      |
| `git diff --check`                          | PASS                               | `currency-diff.log`       |

**305 tests passed; zero failures/cancellations/skips/todos.** No test assertions/
skips were weakened. The old grouped callback expectation changes to an exact
raw-digit expectation, with numeric payload/overflow checks added. The initial
red regression reproduced the reported `1.000000` before changing the component;
its current controlled-input counterpart passes.

Regression cases include all seven requested display examples through 10 million,
sequential entry without metadata and with null/replacement event data, middle
insertions, range replacements, backward/forward deletion around separators, paste,
clear/select-all, safe-integer maximum/overflow, empty versus zero, synchronous
caret commits/reset, prefix-spacing independence and composition end/blur.
Both currency fields are exercised in the actual form and POST body.

## Safari/WebKit limitations and device acceptance

Happy DOM tests execute real React controlled inputs and simulate DOM input,
beforeinput, clipboard, keyboard, selection and composition events. **Happy DOM is
not WebKit.** No installed Playwright/WebKit/browser runtime or physical iOS device
was available; no new browser dependency was added merely to claim compatibility.
Physical Safari selection/keyboard/IME behavior is therefore not certified here.

On an operator-authorized Safari iOS test session (no deployment performed here):

1. Type `1000000` and `10000000` into each currency field. Expect one static `Rp`
   prefix and `1.000.000` / `10.000.000`, with no editable duplicate prefix.
2. Move the caret to the beginning/middle; insert digits and replace ranges.
   Check caret follows logical digits rather than jumping to the end.
3. Backspace/Delete across group separators and at both ends; clear/select-all.
4. Paste `1000000`, `Rp1.000.000`, `Rp 1.000.000`, zero and malformed fractional/
   negative values. Valid amounts group; invalid inputs must not become another
   silently accepted amount. Test composition/blur if the installed keyboard uses it.
5. Verify form validation rejects overflow and missing amounts. In an authorized
   isolated submission, inspect only the sanitized payload fields: numeric
   `digiposBalance`/`totalPurchase`, not formatted strings. Never capture auth headers,
   full network traces or credentials to document this check.
