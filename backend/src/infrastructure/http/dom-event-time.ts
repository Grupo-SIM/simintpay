/**
 * Reads a timestamp from a DOM webhook/API payload (`updated_at`, `created_at`).
 *
 * DOM sends naive "YYYY-MM-DD HH:mm:ss" values. Evidence in the repository sample (`dom_output.json`): every Pix
 * row has `pix_expire - created_at = 27h`, while we send `pix_expire = now(UTC) + 24h`, so `created_at` is São
 * Paulo local time (UTC-3, no DST since 2019). Naive values are therefore read as UTC-03:00; a value with `Z` or
 * an explicit offset is honored as-is. Returns null for empty or unparsable input.
 */
export const DOM_NAIVE_UTC_OFFSET = '-03:00';

export function parseDomEventTimestamp(raw: unknown): Date | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  const match =
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?$/i.exec(
      value,
    );
  if (!match) return null;
  const [, date, time, zone] = match;
  const offset = !zone
    ? DOM_NAIVE_UTC_OFFSET
    : zone.length === 5 && !zone.includes(':')
      ? `${zone.slice(0, 3)}:${zone.slice(3)}`
      : zone;
  const withSeconds = time.length === 5 ? `${time}:00` : time;
  const parsed = new Date(`${date}T${withSeconds}${offset}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
