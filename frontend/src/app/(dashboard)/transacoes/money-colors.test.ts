import { expect, test } from 'bun:test';

test('valores da tabela de transações não usam branco no tema claro', async () => {
  const source = await Bun.file(new URL('./page.tsx', import.meta.url)).text();
  const cells = source.match(/<MoneyCell[\s\S]*?\/>/g) ?? [];

  expect(cells.length).toBeGreaterThan(0);
  expect(cells.filter((cell) => /(?<![\w:-])text-white\b/.test(cell))).toEqual(
    [],
  );
});
