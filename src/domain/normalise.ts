/** Comparison keys only. Stored values stay as the vendor sent them. */

export function nameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Last ten digits, or null when that cannot identify a line (too short, or 0000000000). */
export function phoneKey(phone: string | null): string | null {
  const digits = (phone ?? '').replace(/\D/g, '').slice(-10);
  if (digits.length < 10 || /^(\d)\1+$/.test(digits)) return null;
  return digits;
}

/** URL-safe key for a care manager: "Engström K." becomes "engstrom-k". */
export function slug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '');
}
