'use client';

import { useState } from 'react';
import { PaymentLinkPreviewModal } from './PaymentLinkPreviewModal';
import Link from 'next/link';
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Eye,
  Plus,
  Trash2,
} from 'lucide-react';
import { Dropdown } from '@/components/ui/Dropdown';
import { FormSwitch } from '@/components/ui/FormSwitch';
import { Button } from '@/components/ui/Button';
import { PortalTooltip } from '@/components/ui/PortalTooltip';
import { getDefaultApiBaseUrl } from '@/services/api/api.client';
import { endpoints } from '@/services/api/endpoints';
import {
  DebouncedInput as Input,
  ProductFormSection,
} from '../../cliente/components';
import {
  formatCurrencyFromNumber,
  parseCurrencyInput,
} from '../../cliente/_shared';
import {
  BUMP_ROLES,
  MAX_COUNTDOWN_SECONDS,
  MAX_HEADLINE,
  MIN_COUNTDOWN_SECONDS,
  addBump,
  bumpEntryProblem,
  bumpRoleLabels,
  digitsOnly,
  moveBump,
  patchBump,
  removeBump,
  setBumpRole,
  type BumpRole,
  type FormBump,
} from '../offer-form';
import { availableProducts, hasProductImage, type Product } from '../products';
import { useProductOptions } from '../use-product-options';

const toCents = (value: string) => Math.round(parseCurrencyInput(value) * 100);
const centsInput = (cents: number | null | undefined) =>
  cents ? formatCurrencyFromNumber(cents / 100) : '';

export function OfferBumpsSection({
  bumps,
  orderProductIds,
  offerCode,
  ownerUserId,
  theme,
  onChange,
  onError,
  onPreviewBumps,
  bumpPreviewPending = false,
}: {
  bumps: FormBump[];
  /** Produtos do pedido: não podem repetir no funil. */
  orderProductIds: (string | null)[];
  /** Código da oferta salva; habilita a imagem pública dos produtos na prévia. */
  offerCode: string | null;
  /** Admin editando oferta de outro titular: os produtos são desse titular. */
  ownerUserId?: string;
  theme: 'light' | 'dark';
  onChange: (bumps: FormBump[]) => void;
  onError: (message: string) => void;
  /** Abre a prévia do checkout da oferta, com os order bumps. */
  onPreviewBumps: () => void;
  bumpPreviewPending?: boolean;
}) {
  const [previewDraft, setPreviewDraft] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [newName, setNewName] = useState('');
  const query = useProductOptions(ownerUserId);
  const catalog = query.data ?? [];
  const byId = new Map<string, Product>(catalog.map((p) => [p.id, p]));
  const candidates = availableProducts(catalog, [
    ...orderProductIds,
    ...bumps.map((bump) => bump.productId),
  ]);

  function previewFunnel() {
    const selected = bumps.filter(
      (bump) => bump.role !== 'BUMP' && bump.isActive !== false,
    );
    const problem = selected
      .map((bump) => bumpEntryProblem(bump))
      .find((message) => message);
    if (problem) return onError(problem);
    setPreviewDraft({
      offers: selected.map((bump) => {
        const product = bump.productId ? byId.get(bump.productId) : undefined;
        return {
          // Id do produto (ou da linha, quando o produto ainda não existe); era o id da oferta.
          id: bump.productId ?? bump.key,
          role: bump.role,
          name: product?.name ?? bump.name,
          description: product?.description ?? null,
          amountCents: bump.amountCents,
          imageUrl:
            offerCode && bump.productId && product && hasProductImage(product)
              ? `${getDefaultApiBaseUrl()}${endpoints.produtos.publicImage(offerCode, bump.productId)}`
              : null,
          headline: bump.headline?.trim() || null,
          originalAmountCents:
            bump.originalAmountCents != null &&
            bump.originalAmountCents > bump.amountCents
              ? bump.originalAmountCents
              : null,
          countdownSeconds: bump.countdownSeconds ?? null,
        };
      }),
    });
  }

  const setRole = (key: string, role: BumpRole) => {
    const result = setBumpRole(bumps, key, role, orderProductIds);
    if ('error' in result) return onError(result.error);
    onChange(result.bumps);
  };
  const patch = (key: string, fields: Parameters<typeof patchBump>[2]) =>
    onChange(patchBump(bumps, key, fields));
  const add = (entry: {
    productId: string | null;
    name: string;
    amountCents?: number;
  }) => {
    const result = addBump(bumps, entry, 'BUMP', orderProductIds);
    if ('error' in result) return onError(result.error);
    onChange(result.bumps);
  };

  const hasUpsell = bumps.some((bump) => bump.role === 'UPSELL');
  const hasBump = bumps.some((bump) => bump.role === 'BUMP');

  return (
    <ProductFormSection
      title="Funil"
      action={
        <div className="flex flex-wrap gap-2">
          <PortalTooltip
            content={
              hasBump ? null : (
                <div className="rounded-lg bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900">
                  Adicione um order bump para pré-visualizar
                </div>
              )
            }
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="cursor-pointer"
              disabled={bumpPreviewPending || !hasBump}
              onClick={onPreviewBumps}
            >
              <Eye aria-hidden className="h-4 w-4" />
              {bumpPreviewPending ? 'Calculando…' : 'Pré-visualizar order bump'}
            </Button>
          </PortalTooltip>
          <PortalTooltip
            content={
              hasUpsell ? null : (
                <div className="rounded-lg bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900">
                  Adicione um upsell para pré-visualizar
                </div>
              )
            }
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="cursor-pointer"
              disabled={!hasUpsell}
              onClick={previewFunnel}
            >
              <Eye aria-hidden className="h-4 w-4" />
              Pré-visualizar funil
            </Button>
          </PortalTooltip>
        </div>
      }
    >
      {previewDraft && (
        <PaymentLinkPreviewModal
          funnelPreview
          draft={previewDraft}
          onClose={() => setPreviewDraft(null)}
        />
      )}
      <div className="flex flex-col gap-4" data-testid="bumps-section">
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Ofereça outros produtos no checkout, cada um com preço próprio neste
          funil (o mesmo produto pode ter preços diferentes em outros funis).
          <br />A ordem da lista é a ordem no checkout e remover uma linha tira
          o produto do funil.
        </p>
        {bumps.length > 0 && (
          <ul className="flex flex-col gap-2">
            {bumps.map((bump, index) => {
              const product = bump.productId
                ? byId.get(bump.productId)
                : undefined;
              const funnel = bump.role !== 'BUMP';
              const active = bump.isActive !== false;
              const problem = bumpEntryProblem(bump);
              const errorFor = (needle: RegExp) =>
                problem && needle.test(problem) ? problem : undefined;
              return (
                <li
                  key={bump.key}
                  data-testid="bump-row"
                  className={`flex flex-col gap-3 rounded-xl border border-zinc-200 p-3 dark:border-white/10 ${active ? '' : 'opacity-70'}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block truncate font-medium">
                        {product?.name ?? (bump.name || 'Produto novo')}
                      </span>
                      <span className="text-xs text-zinc-500">
                        {bump.productId === null
                          ? 'Produto novo (criado ao salvar)'
                          : product
                            ? `${product.fileCount} PDF${product.fileCount === 1 ? '' : 's'} · ${
                                product.emailBody
                                  ? 'e-mail personalizado'
                                  : 'e-mail padrão'
                              }`
                            : query.isPending
                              ? 'Carregando...'
                              : 'Produto indisponível (inativo)'}
                      </span>
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-zinc-500">
                        {active ? 'Ativo' : 'Inativo'}
                      </span>
                      <FormSwitch
                        aria-label="Ativo"
                        checked={active}
                        onChange={(on) =>
                          patch(bump.key, { isActive: on ? undefined : false })
                        }
                      />
                    </div>
                    <div className="w-44">
                      <Dropdown
                        theme={theme}
                        variant="navbar"
                        value={bump.role}
                        onChange={(role) => setRole(bump.key, role as BumpRole)}
                        options={BUMP_ROLES.map((role) => ({
                          value: role,
                          label: bumpRoleLabels[role],
                        }))}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label="Subir"
                      className="cursor-pointer"
                      disabled={index === 0}
                      onClick={() => onChange(moveBump(bumps, bump.key, -1))}
                    >
                      <ArrowUp aria-hidden className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label="Descer"
                      className="cursor-pointer"
                      disabled={index === bumps.length - 1}
                      onClick={() => onChange(moveBump(bumps, bump.key, 1))}
                    >
                      <ArrowDown aria-hidden className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label="Remover"
                      className="cursor-pointer"
                      onClick={() => onChange(removeBump(bumps, bump.key))}
                    >
                      <Trash2 aria-hidden className="h-4 w-4" />
                    </Button>
                  </div>
                  <div
                    className={`grid gap-3 ${funnel ? 'md:grid-cols-4' : 'md:grid-cols-3'}`}
                  >
                    <Input
                      label="Chamada em destaque"
                      theme={theme}
                      variant="navbar"
                      placeholder="Ex: Só hoje, leve junto!"
                      maxLength={MAX_HEADLINE}
                      value={bump.headline ?? ''}
                      error={errorFor(/chamada/)}
                      onChange={(headline) => patch(bump.key, { headline })}
                    />
                    <Input
                      label="Preço no funil"
                      required
                      theme={theme}
                      variant="navbar"
                      prefix="R$"
                      placeholder="0,00"
                      inputMode="decimal"
                      value={centsInput(bump.amountCents)}
                      error={errorFor(/valor do item/)}
                      onChange={(value) =>
                        patch(bump.key, { amountCents: toCents(value) })
                      }
                    />
                    <Input
                      label="Preço original (aparece riscado)"
                      theme={theme}
                      variant="navbar"
                      prefix="R$"
                      placeholder="Opcional"
                      inputMode="decimal"
                      value={centsInput(bump.originalAmountCents)}
                      error={errorFor(/"de"/)}
                      onChange={(value) => {
                        const cents = toCents(value);
                        patch(bump.key, {
                          originalAmountCents: cents > 0 ? cents : null,
                        });
                      }}
                    />
                    {funnel && (
                      <Input
                        label="Cronômetro (segundos)"
                        theme={theme}
                        variant="navbar"
                        placeholder={`Opcional, ${MIN_COUNTDOWN_SECONDS} a ${MAX_COUNTDOWN_SECONDS}`}
                        inputMode="numeric"
                        value={
                          bump.countdownSeconds == null
                            ? ''
                            : String(bump.countdownSeconds)
                        }
                        error={errorFor(/cronômetro/)}
                        onChange={(value) => {
                          const digits = digitsOnly(value);
                          patch(bump.key, {
                            countdownSeconds: digits ? Number(digits) : null,
                          });
                        }}
                      />
                    )}
                  </div>
                  {bump.productId === null && (
                    <Input
                      label="Nome do produto novo"
                      theme={theme}
                      variant="navbar"
                      maxLength={120}
                      value={bump.name}
                      error={errorFor(/nome do produto/)}
                      onChange={(name) => patch(bump.key, { name })}
                    />
                  )}
                  {product && (
                    <p className="text-xs text-zinc-500">
                      Nome, imagem, e-mail e PDFs são do produto e valem em
                      todos os lugares onde ele é vendido; o valor acima vale só
                      neste funil.{' '}
                      <Link
                        href={`/ofertas/produtos/${encodeURIComponent(product.id)}/editar`}
                        target="_blank"
                        className="inline-flex items-center gap-1 underline"
                      >
                        Editar produto
                        <ExternalLink aria-hidden className="h-3 w-3" />
                      </Link>
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {query.isError ? (
          <p role="alert" className="text-sm text-red-600">
            Não foi possível carregar os produtos disponíveis.{' '}
            <button
              type="button"
              className="cursor-pointer underline"
              onClick={() => void query.refetch()}
            >
              Tentar novamente
            </button>
          </p>
        ) : (
          <div className="grid items-end gap-3 md:grid-cols-2">
            <Dropdown
              label="Adicionar produto existente"
              theme={theme}
              variant="navbar"
              searchable
              searchPlaceholder="Buscar produto"
              placeholder={
                query.isPending
                  ? 'Carregando...'
                  : candidates.length
                    ? 'Selecione um produto'
                    : 'Nenhum produto ativo disponível'
              }
              disabled={candidates.length === 0}
              value=""
              onChange={(productId) =>
                add({
                  productId,
                  name: byId.get(productId)?.name ?? '',
                  amountCents: byId.get(productId)?.amountCents || undefined,
                })
              }
              options={candidates.map((p) => ({
                value: p.id,
                label: p.name,
              }))}
            />
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  label="Ou crie um produto novo"
                  theme={theme}
                  variant="navbar"
                  placeholder="Nome do produto"
                  maxLength={120}
                  value={newName}
                  onChange={setNewName}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                className="cursor-pointer"
                disabled={!newName.trim()}
                onClick={() => {
                  add({ productId: null, name: newName.trim() });
                  setNewName('');
                }}
              >
                <Plus aria-hidden className="h-4 w-4" />
                Adicionar
              </Button>
            </div>
          </div>
        )}
      </div>
    </ProductFormSection>
  );
}
