/** Omani Rial uses 3 decimal places (1 OMR = 1000 baisa). Always OMR, never other currencies. */
export function formatOMR(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value < 0) return "Price n/a";
  if (value === 0) return "Free (home remedy)";
  return `${value.toFixed(3)} OMR`;
}

/** Price label for a recommendation card. Prices only come from the MOH price database. */
export function priceLabel(r: { category: string; product_query?: string; price?: { omr: number } | null }): string {
  if (r.price) return formatOMR(r.price.omr);
  if (!r.product_query?.trim()) return r.category === "diy" ? "Free (home remedy)" : "Ask pharmacist for price";
  return "Not on MOH price list";
}
