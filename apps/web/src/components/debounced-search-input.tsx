import type { ComponentProps } from "react";

import { Input } from "@/components/ui/input";
import { InputGroupInput } from "@/components/ui/input-group";
import { useDebouncedSearch } from "@/hooks/use-debounce";

export function DebouncedSearchInput({
  value = "",
  onValueChange,
  grouped = false,
  ...props
}: Omit<ComponentProps<typeof Input>, "value" | "onChange"> & {
  value: string;
  onValueChange: (value: string) => void;
  grouped?: boolean;
}) {
  const [input, setInput] = useDebouncedSearch(value, onValueChange);
  const Control = grouped ? InputGroupInput : Input;
  return (
    <Control
      {...props}
      value={input}
      onChange={(event) => setInput(event.target.value)}
    />
  );
}
