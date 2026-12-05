import {
  useImperativeHandle,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type ComponentProps,
} from "react";

import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";

import {
  displayRupiahInput,
  editRupiahInput,
  type CurrencyEdit,
  type CurrencySelection,
} from "../lib/rupiah-input";

type Props = Omit<
  ComponentProps<typeof InputGroupInput>,
  "onChange" | "value" | "type" | "inputMode"
> & {
  /** Canonical digits (empty means missing), or invalid draft text for validation. */
  value: string;
  onValueChange: (value: string) => void;
};
const selectionOf = (control: HTMLInputElement): CurrencySelection => ({
  start: control.selectionStart ?? control.value.length,
  end: control.selectionEnd ?? control.value.length,
  direction: control.selectionDirection ?? "none",
});

export function RupiahInput({
  value,
  onValueChange,
  ref,
  onSelect,
  onKeyDown,
  onPaste,
  onBlur,
  onCompositionStart,
  onCompositionEnd,
  ...props
}: Props) {
  const controlRef = useRef<HTMLInputElement>(null);
  const editRef = useRef<CurrencyEdit>({});
  const pending = useRef<ReturnType<typeof editRupiahInput> | null>(null);
  const composing = useRef(false);
  const [compositionDraft, setCompositionDraft] = useState<string | null>(null);
  const [, commitSelection] = useReducer((revision: number) => revision + 1, 0);
  useImperativeHandle(ref, () => controlRef.current!);

  useLayoutEffect(() => {
    const control = controlRef.current!;
    // React's synthetic beforeinput is not a portable source of inputType. The
    // native event is only a caret/intent hint; formatting never requires it.
    const beforeInput = (event: Event) => {
      const type = (event as InputEvent).inputType;
      editRef.current = {
        inputType: type,
        paste: type
          ? type === "insertFromPaste" || type === "insertFromDrop"
          : editRef.current.paste,
        before: { text: control.value, ...selectionOf(control) },
      };
    };
    control.addEventListener("beforeinput", beforeInput);
    return () => control.removeEventListener("beforeinput", beforeInput);
  }, []);

  useLayoutEffect(() => {
    const next = pending.current;
    pending.current = null;
    const control = controlRef.current;
    if (
      next &&
      control &&
      document.activeElement === control &&
      control.value === next.display
    ) {
      control.setSelectionRange(
        next.selection.start,
        next.selection.end,
        next.selection.direction
      );
    }
  });

  const change = (control: HTMLInputElement, nativeType?: string) => {
    const edit = editRef.current;
    editRef.current = {};
    const next = editRupiahInput(value, control.value, selectionOf(control), {
      ...edit,
      inputType: nativeType || edit.inputType,
    });
    pending.current = next;
    onValueChange(next.value);
    // Also commit caret-only edits when the parent raw value did not change.
    commitSelection();
  };

  return (
    <InputGroup>
      <InputGroupAddon>Rp</InputGroupAddon>
      <InputGroupInput
        {...props}
        ref={controlRef}
        type="text"
        inputMode="numeric"
        value={compositionDraft ?? displayRupiahInput(value)}
        onSelect={(event) => {
          onSelect?.(event);
          if (
            !pending.current &&
            !editRef.current.inputType &&
            !editRef.current.paste
          )
            editRef.current.before = {
              text: event.currentTarget.value,
              ...selectionOf(event.currentTarget),
            };
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (event.defaultPrevented) return;
          editRef.current = {
            before: {
              text: event.currentTarget.value,
              ...selectionOf(event.currentTarget),
            },
            inputType:
              event.key === "Backspace"
                ? "deleteContentBackward"
                : event.key === "Delete"
                  ? "deleteContentForward"
                  : undefined,
          };
        }}
        onPaste={(event) => {
          onPaste?.(event);
          if (!event.defaultPrevented)
            editRef.current = {
              paste: true,
              before: {
                text: event.currentTarget.value,
                ...selectionOf(event.currentTarget),
              },
            };
        }}
        onBlur={(event) => {
          if (composing.current || compositionDraft !== null) {
            composing.current = false;
            setCompositionDraft(null);
            change(event.currentTarget);
          }
          editRef.current = {};
          onBlur?.(event);
        }}
        onCompositionStart={(event) => {
          onCompositionStart?.(event);
          composing.current = true;
          setCompositionDraft(event.currentTarget.value);
        }}
        onCompositionEnd={(event) => {
          onCompositionEnd?.(event);
          composing.current = false;
          setCompositionDraft(null);
          change(event.currentTarget);
        }}
        onChange={(event) => {
          const native = event.nativeEvent as InputEvent;
          if (composing.current || native.isComposing) {
            setCompositionDraft(event.currentTarget.value);
            return;
          }
          setCompositionDraft(null);
          change(event.currentTarget, native.inputType);
        }}
      />
    </InputGroup>
  );
}
