import { parseRupiah } from "@sales-visit/contracts";

export type CurrencySelection = {
  start: number;
  end: number;
  direction?: "forward" | "backward" | "none";
};
export type CurrencyEdit = {
  inputType?: string;
  paste?: boolean;
  before?: CurrencySelection & { text: string };
};
const digitsBefore = (text: string, position: number) =>
  text.slice(0, position).replace(/[^0-9]/g, "").length;
const canonicalDigits = (digits: string) => digits.replace(/^0+(?=[0-9])/, "");
function group(digits: string) {
  const head = digits.length % 3;
  const groups: string[] = digits.slice(head).match(/[0-9]{3}/g) ?? [];
  if (head) groups.unshift(digits.slice(0, head));
  return groups.join(".");
}
function numericText(value: string): string | undefined {
  if (/^[0-9]*$/.test(value)) return canonicalDigits(value);
  const amount = parseRupiah(value);
  return amount === undefined ? undefined : String(amount);
}
/** Formatting is presentation only, independent of Intl currency-prefix spacing.
 * Keep overflow as exact digits so the existing safe-integer validator rejects it. */
export function displayRupiahInput(value: string): string {
  const digits = numericText(value);
  return digits === undefined ? value : group(digits);
}
function digitPosition(display: string, count: number) {
  let index = 0;
  while (index < display.length && count > 0) {
    if (/[0-9]/.test(display[index]!)) count--;
    index++;
  }
  return index;
}
/** Infer digit edits against OUR previous display; never depend on InputEvent.data.
 * Clipboard/full replacements still use the shared strict parser, not a blanket
 * strip-nondigits conversion (which would turn negatives/decimals into money). */
export function editRupiahInput(
  previousValue: string,
  text: string,
  selection: CurrencySelection,
  edit: CurrencyEdit = {}
) {
  const previous = displayRupiahInput(previousValue);
  let start = 0,
    end = 0;
  while (
    start < previous.length &&
    start < text.length &&
    previous[start] === text[start]
  )
    start++;
  while (
    end < previous.length - start &&
    end < text.length - start &&
    previous[previous.length - 1 - end] === text[text.length - 1 - end]
  )
    end++;
  const inserted = text.slice(start, text.length - end);
  const removed = previous.slice(start, previous.length - end);
  const paste =
    edit.paste ||
    edit.inputType === "insertFromPaste" ||
    edit.inputType === "insertFromDrop";
  const digitEdit =
    !paste &&
    numericText(previousValue) !== undefined &&
    /^[0-9.]*$/.test(text) &&
    /^[0-9]*$/.test(inserted);
  let digits = digitEdit ? text.replaceAll(".", "") : numericText(text);
  let logicalStart = digitsBefore(text, selection.start);
  let logicalEnd = digitsBefore(text, selection.end);
  const before = edit.before?.text === previous ? edit.before : undefined;
  // Deleting only a generated separator must not get stuck re-inserting it.
  // With a collapsed pre-edit caret, remove the adjacent logical digit. Without
  // direction evidence, just cross the separator; never guess and delete data.
  if (
    digitEdit &&
    !inserted &&
    /^\.+$/.test(removed) &&
    before &&
    before.start === before.end
  ) {
    const direction = edit.inputType?.endsWith("Backward")
      ? "backward"
      : edit.inputType?.endsWith("Forward")
        ? "forward"
        : before.start === start + removed.length
          ? "backward"
          : before.start === start
            ? "forward"
            : undefined;
    const index =
      digitsBefore(previous, start) - (direction === "backward" ? 1 : 0);
    const directionalCaret =
      direction === "backward" ? start + removed.length : start;
    if (
      direction &&
      before.start === directionalCaret &&
      index >= 0 &&
      index < digits!.length
    ) {
      digits = digits!.slice(0, index) + digits!.slice(index + 1);
      logicalStart = logicalEnd = index;
    }
  }
  if (digits === undefined) return { value: text, display: text, selection };
  const raw = canonicalDigits(digits);
  const zerosRemoved = digits.length - raw.length;
  const display = group(raw);
  return {
    value: raw,
    display,
    selection: {
      start: digitPosition(display, Math.max(0, logicalStart - zerosRemoved)),
      end: digitPosition(display, Math.max(0, logicalEnd - zerosRemoved)),
      direction: selection.direction,
    },
  };
}
