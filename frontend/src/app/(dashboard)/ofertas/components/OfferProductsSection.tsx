'use client';

import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Dropdown } from '@/components/ui/Dropdown';
import {
  DebouncedInput as Input,
  ProductFormSection,
} from '../../cliente/components';
import {
  fmtBRL,
  formatCurrencyFromNumber,
  parseCurrencyInput,
} from '../../cliente/_shared';
import {
  newProductRow,
  productsOriginalTotalCents,
  productsTotalCents,
  type FormProduct,
} from '../offer-form';
import { productOption } from '../product-option';
import { NEW_PRODUCT_VALUE, type Product } from '../products';
import { useProductOptions } from '../use-product-options';

const toCents = (value: string) => Math.round(parseCurrencyInput(value) * 100);
const centsInput = (cents: number | null | undefined) =>
  cents ? formatCurrencyFromNumber(cents / 100) : '';

/** Lista de produtos vendidos pela oferta; preço e "de" por item, total calculado. */
export function OfferProductsSection({
  products,
  offerName,
  ownerUserId,
  theme,
  totalError,
  amountCents,
  onAmountChange,
  onChange,
}: {
  products: FormProduct[];
  offerName: string;
  /** Admin editando oferta de outro titular: os produtos são desse titular. */
  ownerUserId?: string;
  theme: 'light' | 'dark';
  /** Erro do backend sobre o valor mínimo do total. */
  totalError?: string | null;
  /** Valor da oferta sem produtos (cobrança avulsa). */
  amountCents: number;
  onAmountChange: (amountCents: number) => void;
  onChange: (products: FormProduct[]) => void;
}) {
  const query = useProductOptions(ownerUserId);
  const catalog = query.data ?? [];
  const byId = new Map<string, Product>(catalog.map((p) => [p.id, p]));
  const patchRow = (key: string, changes: Partial<FormProduct>) =>
    onChange(
      products.map((row) => (row.key === key ? { ...row, ...changes } : row)),
    );
  const standalone = products.length === 0;
  const total = standalone ? amountCents : productsTotalCents(products);
  const originalTotal = productsOriginalTotalCents(products);

  return (
    <ProductFormSection
      title="Produtos"
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="cursor-pointer"
          onClick={() => onChange([...products, newProductRow()])}
        >
          <Plus aria-hidden className="h-4 w-4" />
          Adicionar produto
        </Button>
      }
    >
      <div className="flex flex-col gap-4" data-testid="offer-products">
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          O que o comprador recebe. Cada produto tem preço próprio e o valor da
          oferta é a soma deles. O preço original (riscado) é opcional e mostra
          o desconto. Sem produtos, a oferta é uma cobrança avulsa (por exemplo,
          um link de pagamento) com valor próprio e sem entrega.
        </p>
        {standalone && (
          <Input
            label="Valor da oferta"
            required
            theme={theme}
            variant="navbar"
            prefix="R$"
            placeholder="0,00"
            inputMode="decimal"
            value={centsInput(amountCents)}
            error={totalError ?? undefined}
            onChange={(value) => onAmountChange(toCents(value))}
          />
        )}
        <ul className="flex flex-col gap-3">
          {products.map((row, index) => {
            const isNew = row.productId === null;
            const taken = new Set(
              products.flatMap((p) =>
                p.key !== row.key && p.productId ? [p.productId] : [],
              ),
            );
            const options = [
              { value: NEW_PRODUCT_VALUE, label: 'Novo produto' },
              ...catalog
                .filter(
                  (p) =>
                    (p.isActive || p.id === row.productId) && !taken.has(p.id),
                )
                .map(productOption),
              ...(row.productId && !byId.has(row.productId)
                ? [{ value: row.productId, label: row.name }]
                : []),
            ];
            const original = row.originalAmountCents;
            return (
              <li
                key={row.key}
                data-testid="product-row"
                className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-3 dark:border-white/10"
              >
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-48 flex-1">
                    <Dropdown
                      label="Produto"
                      theme={theme}
                      variant="navbar"
                      searchable
                      searchPlaceholder="Buscar produto"
                      value={row.productId ?? NEW_PRODUCT_VALUE}
                      options={options}
                      onChange={(value) => {
                        if (value === NEW_PRODUCT_VALUE)
                          return patchRow(row.key, {
                            productId: null,
                            name: '',
                          });
                        patchRow(row.key, {
                          productId: value,
                          name: byId.get(value)?.name ?? '',
                          ...(byId.get(value)?.amountCents
                            ? { amountCents: byId.get(value)!.amountCents }
                            : {}),
                        });
                      }}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    aria-label="Remover produto"
                    className="cursor-pointer"
                    onClick={() =>
                      onChange(products.filter((p) => p.key !== row.key))
                    }
                  >
                    <Trash2 aria-hidden className="h-4 w-4" />
                  </Button>
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  {isNew && (
                    <Input
                      label="Nome do produto"
                      theme={theme}
                      variant="navbar"
                      placeholder={
                        offerName.trim() || 'Ex: Mentoria individual'
                      }
                      maxLength={120}
                      value={row.name}
                      onChange={(name) => patchRow(row.key, { name })}
                    />
                  )}
                  <Input
                    label="Valor"
                    required
                    theme={theme}
                    variant="navbar"
                    prefix="R$"
                    placeholder="0,00"
                    inputMode="decimal"
                    value={centsInput(row.amountCents)}
                    error={index === 0 && totalError ? totalError : undefined}
                    onChange={(value) =>
                      patchRow(row.key, { amountCents: toCents(value) })
                    }
                  />
                  <Input
                    label="Preço original (aparece riscado)"
                    theme={theme}
                    variant="navbar"
                    prefix="R$"
                    placeholder="Opcional"
                    inputMode="decimal"
                    value={centsInput(original)}
                    error={
                      original != null && original <= row.amountCents
                        ? 'Deve ser maior que o valor.'
                        : undefined
                    }
                    onChange={(value) => {
                      const cents = toCents(value);
                      patchRow(row.key, {
                        originalAmountCents: cents > 0 ? cents : null,
                      });
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
        <div
          className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-zinc-50 px-4 py-3 text-sm dark:bg-white/5"
          data-testid="offer-total"
        >
          <span className="font-medium text-zinc-700 dark:text-zinc-300">
            Total da oferta
          </span>
          <span className="flex items-baseline gap-2">
            {originalTotal != null && (
              <span className="text-xs text-zinc-500 line-through">
                {fmtBRL(originalTotal / 100)}
              </span>
            )}
            <span className="text-base font-semibold">
              {fmtBRL(total / 100)}
            </span>
          </span>
        </div>
      </div>
    </ProductFormSection>
  );
}
