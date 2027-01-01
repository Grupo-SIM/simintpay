import { PlatformBadges } from '@/components/ui/PlatformBadges';
import { platformLabel } from '@/components/ui/platform-label';
import type { Product } from './products';

/** Opção do seletor de produto: badge com a plataforma, que também entra na busca. */
export function productOption({
  id,
  name,
  platforms = [],
}: Pick<Product, 'id' | 'name' | 'platforms'>) {
  return {
    value: id,
    label: name,
    keywords: platforms.flatMap((p) => [p.name ?? platformLabel(p.tag), p.tag]),
    badge: platforms.length ? <PlatformBadges platforms={platforms} /> : null,
  };
}
