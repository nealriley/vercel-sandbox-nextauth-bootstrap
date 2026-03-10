/**
 * Shared utility functions.
 */

/**
 * Returns the first non-empty string value, or null if none found.
 */
export function firstNonEmpty(
  ...values: Array<string | undefined>
): string | null {
  return values.find((v) => v && v.trim()) ?? null;
}
