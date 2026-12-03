/**
 * Interprets the `pix_expire` value returned by the gateway.
 *
 * Hypothesis (NOT confirmed against the DOM): the gateway echoes the "YYYY-MM-DD HH:mm" string we sent in the
 * request, which `createPixCheckout` builds from the UTC clock (now + 24h). A string with no zone designator is
 * therefore read as UTC. If DOM actually reads it as São Paulo local time, the real expiry is up to 3h later than
 * reported, so the reported value errs on the safe side (the customer is never told the code lives longer than it
 * does). A value carrying `Z` or an explicit offset is honored as-is. Returns null for empty or unparsable input;
 * callers must not substitute a guess.
 */
export function parseGatewayPixExpire(
  raw: string | null | undefined,
): Date | null {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return null;
  const match =
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?$/i.exec(
      value,
    );
  if (!match) return null;
  const [, date, time, zone] = match;
  const iso = `${date}T${time}${zone ? (zone.length === 5 && !zone.includes(':') ? `${zone.slice(0, 3)}:${zone.slice(3)}` : zone) : 'Z'}`;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
