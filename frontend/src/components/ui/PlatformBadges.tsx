import { getPlatformBadgeClass } from '@/lib/utils';
import { platformLabel } from './platform-label';

export function PlatformBadges({
  platforms,
}: {
  /** Tag, ou tag com o nome cadastrado da plataforma. */
  platforms: (string | { tag: string; name: string | null })[];
}) {
  if (!platforms.length) return <span className="text-zinc-400">—</span>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {platforms
        .map((p) => (typeof p === 'string' ? { tag: p, name: null } : p))
        .map(({ tag, name }) => (
          <span
            key={tag}
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase whitespace-nowrap ${getPlatformBadgeClass(tag)}`}
          >
            {name ?? platformLabel(tag)}
          </span>
        ))}
    </span>
  );
}
