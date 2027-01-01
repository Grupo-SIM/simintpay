import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { productOption } from '@/app/(dashboard)/ofertas/product-option';
import { Dropdown } from '../Dropdown';

const options = [
  { value: 'new', label: 'Novo produto' },
  productOption({
    id: 'p1',
    name: '15 passos para a criação de uma VSL milionária',
    platforms: [
      { tag: 'AREAFLIX', name: 'Áreaflix' },
      { tag: 'ATLAS', name: 'Atlas' },
    ],
  }),
  productOption({
    id: 'p2',
    name: '757 Presets',
    platforms: [{ tag: 'ATLAS', name: 'Atlas' }],
  }),
  productOption({ id: 'p3', name: 'Anti-Larica' }),
];

function App() {
  const [value, setValue] = useState('new');
  const theme = document.documentElement.classList.contains('dark')
    ? 'dark'
    : 'light';
  return (
    <Dropdown
      label="Produto"
      theme={theme}
      searchable
      searchPlaceholder="Buscar produto"
      value={value}
      options={options}
      onChange={setValue}
    />
  );
}

createRoot(document.getElementById('root')!).render(<App />);
