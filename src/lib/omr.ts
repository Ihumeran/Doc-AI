/** Omani Rial uses 3 decimal places (1 OMR = 1000 baisa). Always OMR, never other currencies. */
export function formatOMR(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value < 0) return "Price n/a";
  if (value === 0) return "Free (home remedy)";
  return `${value.toFixed(3)} OMR`;
}
