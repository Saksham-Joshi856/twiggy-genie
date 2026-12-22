export const batchSize = 12;

export function dishResults<T extends { totalPaise: number }>(matches: T[], sort: string, limit: number) {
  // Sort every match before choosing cards, so the cheapest dish can come from any batch.
  const ordered = sort === "price" ? matches.toSorted((a, b) => a.totalPaise - b.totalPaise) : matches;
  const rows = ordered.slice(0, limit);
  const total = matches.length;
  const remaining = total - rows.length;
  const summary = remaining > 0
    ? `Showing ${rows.length} of ${total} dishes`
    : `${total} ${total === 1 ? "dish" : "dishes"} found`;
  return { rows, summary, remaining };
}
