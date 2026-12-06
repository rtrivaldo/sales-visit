import { accountCacheKey } from "@/features/auth/session";
import type { StockRow } from "@/features/visits/lib/visit-entry";

import { StockReportFields } from "./stock-report-fields";

export function VisitStockFields(props: {
  enabled: boolean;
  rows: StockRow[];
  errors: Record<string, string>;
  onToggle: () => void;
  onChange: (rows: StockRow[]) => void;
}) {
  // Each row owns its query and cancellable request; no global catalog filter.
  return <StockReportFields key={accountCacheKey()} {...props} />;
}
