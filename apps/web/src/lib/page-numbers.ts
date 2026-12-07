export function pageNumbers(
  page: number,
  pages: number
): (number | "ellipsis")[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const selected = new Set([
    1,
    pages,
    ...[page - 1, page, page + 1].filter((n) => n > 0 && n <= pages),
  ]);
  if (page <= 3) [2, 3, 4, 5].forEach((n) => selected.add(n));
  if (page >= pages - 2)
    [pages - 4, pages - 3, pages - 2, pages - 1].forEach((n) =>
      selected.add(n)
    );
  const result: (number | "ellipsis")[] = [];
  for (const number of [...selected].toSorted((a, b) => a - b)) {
    const last = result.at(-1);
    if (typeof last === "number" && number - last > 1) result.push("ellipsis");
    result.push(number);
  }
  return result;
}
