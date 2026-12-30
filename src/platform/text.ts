const MAX_DEPTH = 32;

/** Postgres cannot store NUL or broken Unicode, and neither belongs in real data. */
export function isStorableText(value: string): boolean {
  return value.isWellFormed() && !value.includes('\0');
}

/** Checks a whole JSON value. The depth limit also keeps recursion here safe. */
export function isStorableJson(value: unknown, depth = 0): boolean {
  if (typeof value === 'string') return isStorableText(value);
  if (value === null || typeof value !== 'object') return true;
  if (depth >= MAX_DEPTH) return false;
  return Object.entries(value).every(
    ([key, child]) => isStorableText(key) && isStorableJson(child, depth + 1),
  );
}
