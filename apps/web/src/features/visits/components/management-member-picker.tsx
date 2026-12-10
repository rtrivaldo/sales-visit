import type { AssignmentMember, SelectionPage } from "@sales-visit/contracts";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxTrigger,
  ComboboxContent,
  ComboboxInput,
  ComboboxList,
  ComboboxItem,
} from "@/components/ui/combobox";
import { Field, FieldLabel } from "@/components/ui/field";
import { api, accountCacheKey } from "@/features/auth/session";
import { useDebouncedValue } from "@/hooks/use-debounce";

export function ManagementMemberPicker({
  value,
  onChange,
}: {
  value: AssignmentMember | null;
  onChange: (value: AssignmentMember) => void;
}) {
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(""),
    [after, setAfter] = useState(""),
    [items, setItems] = useState<AssignmentMember[]>([]),
    [next, setNext] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false),
    [retry, setRetry] = useState(0),
    q = useDebouncedValue(query.trim()),
    scope = accountCacheKey();
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let active = true;
    setBusy(true);
    setFailed(false);
    if (query.trim() === q)
      void api<SelectionPage<AssignmentMember>>(
        `/schedule-management/sales-force?${new URLSearchParams({ q, ...(after ? { after } : {}) })}`,
        { signal: controller.signal }
      )
        .then((page) => {
          if (active && scope === accountCacheKey()) {
            setItems((old) => (after ? [...old, ...page.items] : page.items));
            setNext(page.next);
          }
        })
        .catch(() => {
          if (active) setFailed(true);
        })
        .finally(() => {
          if (active) setBusy(false);
        });
    return () => {
      active = false;
      controller.abort();
    };
  }, [open, query, q, after, retry, scope]);
  return (
    <Field>
      <FieldLabel htmlFor="schedule-member" required>
        Sales Force
      </FieldLabel>
      <Combobox
        items={items}
        value={value}
        itemToStringLabel={(v) => v.name}
        isItemEqualToValue={(a, b) => a.id === b.id}
        filter={null}
        open={open}
        onOpenChange={setOpen}
        inputValue={query}
        onInputValueChange={(text) => {
          setQuery(text);
          setAfter("");
        }}
        onValueChange={(v) => {
          if (v) {
            onChange(v);
            setOpen(false);
            setQuery("");
            setAfter("");
          }
        }}
      >
        <ComboboxTrigger
          id="schedule-member"
          render={
            <Button
              type="button"
              variant="outline"
              className="w-full justify-between"
            />
          }
        >
          <span className="truncate">
            {value ? `${value.name} · ${value.id}` : "Pilih Sales Force"}
          </span>
        </ComboboxTrigger>
        <ComboboxContent className="min-w-0 motion-reduce:animate-none">
          <ComboboxInput
            showTrigger={false}
            aria-label="Cari Sales Force"
            placeholder="Cari nama atau ID Sales Force..."
          />
          <ComboboxList>
            {items.map((item) => (
              <ComboboxItem key={item.id} value={item}>
                <div>
                  <p>{item.name}</p>
                  <p className="text-muted-foreground text-xs">
                    {item.id}
                    {item.supervisorName ? ` · ${item.supervisorName}` : ""}
                  </p>
                </div>
              </ComboboxItem>
            ))}
          </ComboboxList>
          {busy && (
            <p role="status" className="p-2 text-sm">
              Memuat Sales Force…
            </p>
          )}
          {!busy && !items.length && !failed && (
            <p className="p-2 text-sm">Tidak ada Sales Force sesuai akses.</p>
          )}
          {failed && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setRetry((v) => v + 1)}
            >
              Coba lagi
            </Button>
          )}
          {next && !busy && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setAfter(next)}
            >
              Muat Sales Force berikutnya
            </Button>
          )}
        </ComboboxContent>
      </Combobox>
    </Field>
  );
}
