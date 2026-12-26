import type { PixelLevel } from './pixel';

/**
 * Single rule of who receives an event: the most specific level that has a pixel wins and the less
 * specific ones receive nothing (affiliate > offer > platform). A coproducer goes along with the owner
 * level that won (offer or platform), never with an affiliate. One entry per pixel id.
 */
export function selectPixels<T extends { level: PixelLevel; pixelId: string }>(
  targets: readonly T[],
): T[] {
  const of = (level: PixelLevel) => targets.filter((t) => t.level === level);
  const affiliate = of('affiliate');
  const offer = of('offer');
  const winners = affiliate.length
    ? affiliate
    : [...(offer.length ? offer : of('platform')), ...of('coproducer')];
  const seen = new Set<string>();
  return winners.filter((t) => !seen.has(t.pixelId) && seen.add(t.pixelId));
}
