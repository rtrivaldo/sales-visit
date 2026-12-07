import { visitListSortSchema, type VisitSort } from "@sales-visit/contracts";

export type VisitFilters = {
  sort: VisitSort;
  direction: "asc" | "desc";
  q: string;
  channel: string;
  member: string;
  outlet: string;
  stock: string;
  date: string;
  dateFrom: string;
  dateTo: string;
  offset: string;
  reportingWeek: string;
  reportingMonth: string;
  reportingYear: string;
};

export function validateVisitSearch(
  search: Record<string, unknown>
): VisitFilters {
  const text = (key: keyof VisitFilters) =>
    typeof search[key] === "string" ? search[key] : "";
  const offset =
    typeof search.offset === "number" && Number.isInteger(search.offset)
      ? String(search.offset)
      : text("offset");
  return {
    sort:
      visitListSortSchema.shape.sort.safeParse(search.sort).data ?? "visitedAt",
    direction:
      visitListSortSchema.shape.direction.safeParse(search.direction).data ??
      "desc",
    q: text("q").slice(0, 200),
    reportingWeek: /^[1-4]$/.test(text("reportingWeek"))
      ? text("reportingWeek")
      : "",
    reportingMonth: /^(?:[1-9]|1[0-2])$/.test(text("reportingMonth"))
      ? text("reportingMonth")
      : "",
    reportingYear: /^[1-9][0-9]{3}$/.test(text("reportingYear"))
      ? text("reportingYear")
      : "",
    member: text("member"),
    outlet: text("outlet"),
    channel: ["web", "telegram"].includes(text("channel"))
      ? text("channel")
      : "",
    stock: ["with", "without"].includes(text("stock")) ? text("stock") : "",
    date: /^\d{4}-\d{2}-\d{2}$/.test(text("date")) ? text("date") : "",
    dateFrom: /^\d{4}-\d{2}-\d{2}$/.test(text("dateFrom"))
      ? text("dateFrom")
      : "",
    dateTo: /^\d{4}-\d{2}-\d{2}$/.test(text("dateTo")) ? text("dateTo") : "",
    offset: /^\d{1,6}$/.test(offset) && Number(offset) <= 100000 ? offset : "",
  };
}
