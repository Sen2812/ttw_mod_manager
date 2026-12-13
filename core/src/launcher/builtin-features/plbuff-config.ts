/**
 * Legacy preference types for campaign helpers.
 * Options are configured in MCT; these remain only for reading old config files.
 */

export type PlbuffOptions = Record<string, boolean | number>;

export function createDefaultPlbuffOptions(): PlbuffOptions {
  return {};
}

export const DEFAULT_PLBUFF_OPTIONS = createDefaultPlbuffOptions();

export function normalizePlbuffOptions(raw?: Partial<PlbuffOptions>): PlbuffOptions {
  if (!raw) return createDefaultPlbuffOptions();
  const out: PlbuffOptions = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "boolean" || (typeof value === "number" && !Number.isNaN(value))) {
      out[key] = value;
    }
  }
  return out;
}
