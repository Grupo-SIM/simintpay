/**
 * `refunds` of a DOM transaction (webhook `data` and `GET /transactions/{id}`). Documented shape:
 * `{ total_refunds: number (cents), details: [{ date, total (cents), msg }] }`. Real partial-refund payloads
 * were not captured yet, so everything is read defensively and `total_refunds` stays the source of truth.
 */
export type DomRefunds = {
  total_refunds?: number | string | null;
  details?: unknown;
};

/** Cumulative refunded total in reais, or null when the payload carries no usable refund information. */
export function domRefundedTotalReais(
  refunds: DomRefunds | null | undefined,
): number | null {
  if (!refunds || typeof refunds !== 'object') return null;
  let cents = Number(refunds.total_refunds);
  if (!Number.isFinite(cents) || cents <= 0) {
    // Fallback: sum the entries when the total is missing.
    const details = Array.isArray(refunds.details) ? refunds.details : [];
    cents = details.reduce<number>((sum, entry) => {
      const value = Number((entry as { total?: unknown } | null)?.total);
      return Number.isFinite(value) && value > 0 ? sum + value : sum;
    }, 0);
  }
  if (!Number.isFinite(cents) || cents <= 0) return null;
  return Math.round(cents) / 100;
}

/** Date of the most recent entry of `details`, when parseable. */
export function domLastRefundDate(
  refunds: DomRefunds | null | undefined,
): Date | undefined {
  const details = Array.isArray(refunds?.details) ? refunds!.details : [];
  const dates = (details as Array<{ date?: unknown }>)
    .map((entry) =>
      typeof entry?.date === 'string'
        ? new Date(entry.date.replace(' ', 'T'))
        : null,
    )
    .filter((d): d is Date => d != null && !Number.isNaN(d.getTime()));
  return dates.length
    ? new Date(Math.max(...dates.map((d) => d.getTime())))
    : undefined;
}
