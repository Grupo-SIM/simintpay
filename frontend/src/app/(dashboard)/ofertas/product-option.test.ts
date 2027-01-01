import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { filterOptions } from '@/components/ui/filter-options';
import { productOption } from './product-option';

const options = [
  productOption({
    id: '1',
    name: 'Academia do Corte',
    platforms: [{ tag: 'AREAFLIX', name: 'Área Flix' }],
  }),
  productOption({
    id: '2',
    name: '757 Presets',
    platforms: [{ tag: 'SIMINTPAY', name: null }],
  }),
  productOption({ id: '3', name: 'Anti-Larica', platforms: [] }),
];
const search = (query: string) =>
  filterOptions(options, query).map((o) => o.label);

test('a busca encontra o produto pelo nome ou pela tag da plataforma', () => {
  expect(search('area flix')).toEqual(['Academia do Corte']);
  expect(search('areaflix')).toEqual(['Academia do Corte']);
  expect(search('Sim Int')).toEqual(['757 Presets']);
  expect(search('larica')).toEqual(['Anti-Larica']);
  expect(search('atlas')).toEqual([]);
  expect(search(' ')).toHaveLength(3);
});

test('a badge mostra o nome cadastrado e some sem plataforma', () => {
  expect(renderToStaticMarkup(options[0].badge)).toContain('Área Flix');
  expect(renderToStaticMarkup(options[1].badge)).toContain('Sim Int Pay');
  expect(options[2].badge).toBeNull();
});
