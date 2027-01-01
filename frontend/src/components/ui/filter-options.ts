const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Opções cujo rótulo, valor ou termos extras contêm a busca, sem diferenciar acentos e caixa. */
export function filterOptions<
  T extends { label: string; value: string; keywords?: string[] },
>(options: T[], query: string): T[] {
  const q = normalize(query.trim());
  if (!q) return options;
  return options.filter((o) =>
    [o.label, o.value, ...(o.keywords ?? [])].some((term) =>
      normalize(term).includes(q),
    ),
  );
}
