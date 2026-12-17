/** `S, M، L` → `['S', 'M', 'L']`: Latin and Arabic commas both separate. */
export function splitOptions(text: string): string[] {
  return text
    .split(/[,،]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** How a row is named to screen readers and in tests: `M / Black`. */
export function rowLabel(row: {
  size: string | null;
  color: string | null;
}): string {
  return [row.size, row.color].filter(Boolean).join(' / ');
}
