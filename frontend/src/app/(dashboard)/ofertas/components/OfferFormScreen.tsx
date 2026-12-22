'use client';

import { PaymentLinkPreviewModal } from './PaymentLinkPreviewModal';
import { Button } from '@/components/ui/Button';
import { HelpTooltip } from '@/components/ui/HelpTooltip';
import { useRef, useState } from 'react';
import { ChevronDown, Eye } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Dropdown } from '@/components/ui/Dropdown';
import { useToast } from '@/components/ui/Toast';
import { ParticipationsButton } from '@/components/participations';
import { PixelButton } from '@/components/pixels';
import { useCurrentUser } from '@/hooks/use-current-user';
import { useProductPlatforms } from '@/hooks/use-product-platforms';
import { saveCoproduction } from '@/features/coproduction/coproduction.service';
import { useCoproductionDraft } from '@/features/coproduction/use-coproduction-draft';
import { endpoints } from '@/services/api/endpoints';
import { FormSwitch } from '@/components/ui/FormSwitch';
import {
  DebouncedInput as Input,
  ProductEditState,
  ProductFormActions,
  ProductFormLayout,
  ProductFormSection,
  ProductPlatformSection,
} from '../../cliente/components';
import { useClienteApi } from '../../cliente/_shared';
import {
  BOLETO_NOTE,
  MAX_BOLETO_DUE_DAYS,
  applyPreset,
  digitsOnly,
  formFromOffer,
  formFromPreset,
  hasBoleto,
  isRecurring,
  offerPayload,
  productNameOf,
  productsOriginalTotalCents,
  productsTotalCents,
  validateOfferForm,
  type OfferForm,
} from '../offer-form';
import {
  OFFERS_QUERY_KEY,
  OFFER_TEMPLATE_IDS,
  OFFER_METHODS,
  OFFER_TEMPLATES,
  intervalLabels,
  templateDescriptions,
  templateLabels,
  methodLabels,
  type Offer,
  type OfferInterval,
} from '../offers';
import { ProductDeliveryEditor } from './ProductDeliveryEditor';
import { OfferProductsSection } from './OfferProductsSection';
import { OfferCostsSection } from './OfferCostsSection';
import { OfferBumpsSection } from './OfferBumpsSection';

function FormBody({
  offer,
  listHref,
  onSaved,
}: {
  offer: Offer | null;
  listHref: string;
  onSaved: (id: string, opts: { coproductionFailed: boolean }) => void;
}) {
  const api = useClienteApi();
  const { user } = useCurrentUser();
  const { toast } = useToast();
  const { resolvedTheme } = useTheme();
  const queryClient = useQueryClient();
  const platformCatalog = useProductPlatforms();
  const coproduction = useCoproductionDraft();
  const theme: 'light' | 'dark' = resolvedTheme === 'dark' ? 'dark' : 'light';
  const id = offer?.id ?? null;
  const [form, setForm] = useState<OfferForm>(() =>
    offer ? formFromOffer(offer) : formFromPreset('ONE_TIME'),
  );
  const [previewDraft, setPreviewDraft] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [previewPending, setPreviewPending] = useState(false);
  const previewPricingRef = useRef<
    ((codes: string[]) => Promise<Record<string, unknown>>) | null
  >(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [platform, setPlatform] = useState<string | null>(
    offer?.platformTag ?? null,
  );
  const [totalError, setTotalError] = useState<string | null>(null);
  const patch = (changes: Partial<OfferForm>) =>
    setForm((current) => ({ ...current, ...changes }));
  const fail = (description: string) =>
    toast({ type: 'error', title: 'Erro', description });

  const recurring = isRecurring(form);
  const hasCredit = form.methods.includes('CREDIT_CARD');
  // Admin reatribui plataforma/titular; dono de plataforma troca a plataforma ou volta para a própria conta.
  // Sem mexer no seletor, o destino é preservado.
  const isAdmin = Boolean(user?.isAdmin);
  const canReassign = Boolean(
    id &&
    (isAdmin ||
      offer?.platformTag ||
      platformCatalog.selectableTags.length > 0),
  );
  const reassigned =
    canReassign &&
    (Boolean(platformCatalog.financialOwner) ||
      (platform ?? '').toLowerCase() !==
        (offer?.platformTag ?? '').toLowerCase());
  // Fora do admin, "sem plataforma" é a própria conta do titular e dispensa escolha de proprietário.
  const personalDestination = Boolean(id && !isAdmin && !platform);
  const platformReady =
    (Boolean(id) && !reassigned) ||
    (!platformCatalog.isLoading &&
      !platformCatalog.isError &&
      (personalDestination || platformCatalog.isDestinationValid(platform)));

  const save = useMutation({
    mutationFn: async (body: Record<string, unknown>) => {
      if (id) {
        await api.patch(endpoints.ofertas.update(id), body);
        return { id, coproductionFailed: false };
      }
      const created = await api.post<Offer>(endpoints.ofertas.create, body);
      // A oferta ainda não existia: a co-produção é gravada logo depois, com o id criado.
      let coproductionFailed = false;
      if (coproduction.participants.length > 0) {
        try {
          await saveCoproduction(
            api,
            'ofertas',
            created.id,
            0,
            coproduction.participants,
          );
        } catch {
          coproductionFailed = true;
        }
      }
      return { id: created.id, coproductionFailed };
    },
    onSuccess: (result) => {
      toast({
        type: result.coproductionFailed ? 'info' : 'success',
        title: id ? 'Oferta atualizada' : 'Oferta criada',
        description: result.coproductionFailed
          ? 'A oferta foi criada, mas a co-produção não foi salva. Configure-a novamente.'
          : 'Alterações salvas com sucesso.',
      });
      void queryClient.invalidateQueries({ queryKey: [OFFERS_QUERY_KEY] });
      onSaved(result.id, { coproductionFailed: result.coproductionFailed });
    },
    onError: (error: Error) => {
      // O piso do total é validado no backend; a mensagem aparece junto dos valores.
      setTotalError(
        error?.message?.includes('valor mínimo') ? error.message : null,
      );
      fail(error?.message || 'Não foi possível salvar a oferta.');
    },
  });

  function toggleMethod(method: (typeof OFFER_METHODS)[number], on: boolean) {
    const methods = on
      ? [...new Set([...form.methods, method])]
      : form.methods.filter((item) => item !== method);
    patch({ methods });
  }

  function handleSave() {
    if (save.isPending) return;
    if (!platformReady) {
      fail('Selecione um titular ou uma plataforma válida para continuar.');
      return;
    }
    const problem = validateOfferForm(form);
    if (problem) {
      setTotalError(null);
      fail(problem);
      return;
    }
    setTotalError(null);
    save.mutate({
      ...offerPayload(
        form,
        id ? undefined : { platformTag: platform ?? undefined },
      ),
      ...(!id && !platform && platformCatalog.user?.isAdmin
        ? { ownerUserId: platformCatalog.financialOwner?.id }
        : {}),
      ...(reassigned
        ? platform
          ? { platformTag: platform }
          : {
              platformTag: null,
              ...(isAdmin
                ? { ownerUserId: platformCatalog.financialOwner?.id }
                : {}),
            }
        : {}),
    });
  }

  async function openPreview() {
    const amountCents = productsTotalCents(form.products);
    if (amountCents <= 0) {
      fail('Informe o valor dos produtos para pré-visualizar o checkout.');
      return;
    }
    if (!platformReady) {
      fail('Selecione a plataforma/usuário da oferta.');
      return;
    }
    setPreviewPending(true);
    try {
      const maxInstallments =
        recurring || !form.methods.includes('CREDIT_CARD')
          ? 1
          : Number(form.maxInstallments) || 1;
      // Só order bumps de produto existente e com valor entram na prévia de preço.
      const previewBumps = recurring
        ? []
        : form.bumps.filter(
            (bump) =>
              bump.role === 'BUMP' &&
              bump.productId !== null &&
              bump.amountCents >= 1,
          );
      const priceDraft = (selectedBumpProductIds: string[]) =>
        api.post<{
          pricing: Record<string, unknown>;
          bumps: ({ productId?: string; code: string } & Record<
            string,
            unknown
          >)[];
        }>('/ofertas/preview-pricing', {
          amountCents,
          maxInstallments,
          acceptedMethods: form.methods,
          bumpProductIds: previewBumps.map((bump) => bump.productId!),
          // Valor, chamada, preço "de" e ativo de cada order bump, para a prévia igualar o checkout.
          ...(previewBumps.length > 0
            ? {
                bumps: previewBumps.map(
                  ({
                    productId,
                    amountCents: bumpAmount,
                    headline,
                    originalAmountCents,
                    isActive,
                  }) => ({
                    productId: productId!,
                    amountCents: bumpAmount,
                    headline: headline?.trim() || null,
                    originalAmountCents: originalAmountCents ?? null,
                    isActive: isActive !== false,
                  }),
                ),
              }
            : {}),
          selectedBumpProductIds,
          ...(id
            ? { offerId: id }
            : {
                platformTag: platform ?? undefined,
                ownerUserId: platformCatalog.financialOwner?.id,
              }),
        });
      const priced = await priceDraft([]);
      const productIdByCode = new Map(
        priced.bumps.map((b) => [b.code, b.productId ?? b.code]),
      );
      // Cada marcação de bump no checkout pede o preço de novo, com a seleção atual.
      previewPricingRef.current = async (codes) =>
        (
          await priceDraft(
            codes.flatMap((code) => productIdByCode.get(code) ?? []),
          )
        ).pricing;
      setPreviewDraft({
        code: 'preview',
        name: form.name || 'Nome da oferta',
        description: form.description,
        amountCents,
        acceptedMethods: form.methods,
        maxInstallments,
        renewalMode: form.renewalMode,
        intervalType: form.intervalType,
        intervalCount: Number(form.intervalCount) || 1,
        trialDays: Number(form.trialDays) || 0,
        pricing: priced.pricing,
        // Itens e "de" da oferta, para o checkout listar cada produto como no link real.
        products: form.products.map((item) => ({
          code: item.productId,
          name: productNameOf(item, form.name) || 'Produto',
          description: null,
          amountCents: item.amountCents,
          originalAmountCents:
            item.originalAmountCents != null &&
            item.originalAmountCents > item.amountCents
              ? item.originalAmountCents
              : null,
        })),
        ...(productsOriginalTotalCents(form.products) != null
          ? {
              originalAmountCents: productsOriginalTotalCents(form.products),
            }
          : {}),
        bumps: priced.bumps.map(({ productId: _productId, ...bump }) => bump),
      });
      setPreviewOpen(true);
    } catch (error) {
      fail(
        error instanceof Error
          ? error.message
          : 'Não foi possível calcular os juros.',
      );
    } finally {
      setPreviewPending(false);
    }
  }

  const title = id ? 'Editar oferta' : 'Criar oferta';
  return (
    <ProductFormLayout path={listHref} listTitle="Ofertas" title={title}>
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={previewPending}
          onClick={() => void openPreview()}
        >
          <Eye aria-hidden className="h-4 w-4" />
          {previewPending ? 'Calculando…' : 'Pré-visualizar'}
        </Button>
        <ParticipationsButton
          product="ofertas"
          productId={id}
          draft={coproduction.participants}
          onDraftChange={coproduction.setParticipants}
          disabled={save.isPending}
        />
        {id && (
          <PixelButton
            product="ofertas"
            productId={id}
            disabled={save.isPending}
          />
        )}
      </div>
      {previewOpen && (
        <PaymentLinkPreviewModal
          offerPreview
          onClose={() => setPreviewOpen(false)}
          draft={previewDraft!}
          onPricing={(codes) => previewPricingRef.current!(codes)}
        />
      )}
      <ProductFormSection title="Básico">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <Input
              label="Nome da oferta"
              required
              theme={theme}
              variant="navbar"
              placeholder="Ex: Mentoria individual"
              value={form.name}
              onChange={(name) => patch({ name })}
            />
          </div>
          <div className="md:col-span-2">
            <Input
              label="Descrição"
              theme={theme}
              variant="navbar"
              placeholder="Breve descrição do produto"
              value={form.description}
              onChange={(description) => patch({ description })}
            />
          </div>
        </div>
        <div className="mt-5">
          {id ? (
            offer?.platformTag && !canReassign ? (
              <p className="text-sm" data-testid="offer-platform">
                Plataforma {offer.platformTag.toUpperCase()}
              </p>
            ) : null
          ) : (
            <>
              <p className="mb-2 text-sm font-medium text-zinc-700 dark:text-zinc-300">
                Modelo rápido
              </p>
              <p className="mb-3 text-xs text-zinc-500 dark:text-zinc-400">
                O modelo preenche meios de pagamento e recorrência. Você ajusta
                tudo abaixo.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {OFFER_TEMPLATE_IDS.map((template) => (
                  <button
                    key={template}
                    type="button"
                    data-testid={`preset-${template}`}
                    onClick={() => {
                      setForm((current) => applyPreset(current, template));
                      toast({
                        type: 'success',
                        title: 'Modelo aplicado com sucesso.',
                      });
                    }}
                    className="cursor-pointer rounded-xl border border-zinc-200 p-3 text-left transition-colors hover:border-emerald-600 dark:border-white/10 dark:hover:bg-white/5"
                  >
                    <span className="block text-sm font-semibold">
                      {templateLabels[template]}
                    </span>
                    <span className="mt-1 block text-xs text-zinc-500 dark:text-zinc-400">
                      {templateDescriptions[template]}
                    </span>
                    {template !== 'BOLETO' && (
                      <span className="mt-1 block text-xs text-zinc-400">
                        {OFFER_TEMPLATES[template].acceptedMethods
                          .map((method) => methodLabels[method])
                          .join(' · ')}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        {(!id || canReassign) && (
          <div className="mt-5">
            <ProductPlatformSection
              embedded
              catalog={platformCatalog}
              value={platform}
              onChange={setPlatform}
              theme={theme}
            />
          </div>
        )}
      </ProductFormSection>

      <OfferProductsSection
        products={form.products}
        offerName={form.name}
        ownerUserId={user?.isAdmin ? offer?.ownerUserId : undefined}
        theme={theme}
        totalError={totalError}
        amountCents={form.amountCents}
        onAmountChange={(amountCents) => {
          patch({ amountCents });
          if (totalError) setTotalError(null);
        }}
        onChange={(products) => {
          patch({ products });
          if (totalError) setTotalError(null);
        }}
      />

      <ProductFormSection title="Pagamento">
        <div className="grid gap-4 md:grid-cols-2">
          <Dropdown
            label="Máximo de parcelas (crédito)"
            theme={theme}
            variant="navbar"
            value={form.maxInstallments}
            onChange={(maxInstallments) => patch({ maxInstallments })}
            disabled={!hasCredit}
            options={Array.from({ length: 12 }, (_, i) => ({
              label: `${i + 1}x`,
              value: String(i + 1),
            }))}
          />
        </div>
        <p className="mb-3 mt-5 text-sm font-medium text-zinc-700 dark:text-zinc-300">
          Meios de pagamento aceitos
        </p>
        <div className="flex flex-col gap-4">
          {OFFER_METHODS.map((method) => (
            <div
              key={method}
              className="flex items-center justify-between gap-3"
            >
              <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                {methodLabels[method]}
              </span>
              <FormSwitch
                checked={form.methods.includes(method)}
                onChange={(on) => toggleMethod(method, on)}
              />
            </div>
          ))}
        </div>
        {hasBoleto(form) && (
          <div className="mt-5">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <label
                    htmlFor="offer-boleto-due-days"
                    className="text-sm font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Vencimento do boleto
                  </label>
                  <HelpTooltip label="Sobre o vencimento do boleto">
                    Prazo em dias, contado a partir da emissão de cada boleto
                    gerado para uma compra desta oferta. Não é a validade da
                    oferta. Informe de 0 a {MAX_BOLETO_DUE_DAYS} dias; zero
                    significa ausência de prazo configurado.
                  </HelpTooltip>
                </div>
                <Input
                  id="offer-boleto-due-days"
                  name="offer-boleto-due-days"
                  theme={theme}
                  variant="navbar"
                  inputMode="numeric"
                  placeholder="Ex: 3"
                  value={form.boletoDueDays}
                  onChange={(value) =>
                    patch({ boletoDueDays: digitsOnly(value) })
                  }
                />
              </div>
            </div>
            <p
              role="note"
              className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200"
            >
              {BOLETO_NOTE}
            </p>
          </div>
        )}
      </ProductFormSection>

      <ProductFormSection
        title="Recorrência"
        action={
          <FormSwitch
            aria-label="Oferta recorrente"
            aria-expanded={recurring}
            aria-controls="offer-recurrence-fields"
            checked={recurring}
            onChange={(on) =>
              patch({ renewalMode: on ? 'AUTO_CHARGE' : 'NONE' })
            }
          />
        }
      >
        {recurring && (
          <div
            id="offer-recurrence-fields"
            className="grid gap-4 md:grid-cols-2"
          >
            <Input
              label="A cada"
              theme={theme}
              variant="navbar"
              inputMode="numeric"
              value={form.intervalCount}
              onChange={(value) => patch({ intervalCount: digitsOnly(value) })}
            />
            <Dropdown
              label="Unidade"
              theme={theme}
              variant="navbar"
              value={form.intervalType}
              onChange={(value) =>
                patch({ intervalType: value as OfferInterval })
              }
              options={(Object.keys(intervalLabels) as OfferInterval[]).map(
                (interval) => ({
                  value: interval,
                  label: intervalLabels[interval],
                }),
              )}
            />
            <Input
              label="Número de cobranças"
              placeholder="Até cancelar"
              theme={theme}
              variant="navbar"
              inputMode="numeric"
              value={form.repetitions}
              onChange={(value) => patch({ repetitions: digitsOnly(value) })}
            />
            <Input
              label="Dias de teste grátis"
              theme={theme}
              variant="navbar"
              inputMode="numeric"
              placeholder="Sem teste"
              value={form.trialDays}
              onChange={(value) => patch({ trialDays: digitsOnly(value) })}
            />
            <Input
              label="Dias entre retentativas"
              theme={theme}
              variant="navbar"
              inputMode="numeric"
              placeholder="3"
              value={form.retryDays}
              onChange={(value) => patch({ retryDays: digitsOnly(value) })}
            />
            <Input
              label="Dias de carência"
              theme={theme}
              variant="navbar"
              inputMode="numeric"
              placeholder="7"
              value={form.graceDays}
              onChange={(value) => patch({ graceDays: digitsOnly(value) })}
            />
          </div>
        )}
      </ProductFormSection>

      <OfferCostsSection offerId={id} theme={theme} />

      <OfferBumpsSection
        bumps={form.bumps}
        orderProductIds={form.products.map((item) => item.productId)}
        offerCode={offer?.code ?? null}
        ownerUserId={user?.isAdmin ? offer?.ownerUserId : undefined}
        theme={theme}
        onChange={(bumps) => patch({ bumps })}
        onError={fail}
        onPreviewBumps={() => void openPreview()}
        bumpPreviewPending={previewPending}
      />

      <ProductFormSection title="Validade e limites">
        <div className="grid gap-4 md:grid-cols-2">
          <Input
            type="date"
            label="Expira em"
            theme={theme}
            variant="navbar"
            value={form.expiresAt}
            onChange={(expiresAt) => patch({ expiresAt })}
          />
          <Input
            label="Máximo de usos"
            theme={theme}
            variant="navbar"
            inputMode="numeric"
            placeholder="Ilimitado"
            value={form.maxUses}
            onChange={(value) => patch({ maxUses: digitsOnly(value) })}
          />
        </div>
      </ProductFormSection>

      <details className="group rounded-2xl border border-zinc-200/80 bg-white shadow-sm dark:border-white/10 dark:bg-white/5">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-5 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Entrega
            </span>
            <span className="mt-1 block text-sm text-zinc-500 dark:text-zinc-400">
              Configure, por produto, o e-mail, os arquivos e o redirecionamento
              enviados após o pagamento.
            </span>
          </span>
          <ChevronDown
            aria-hidden
            className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180"
          />
        </summary>
        <div className="grid gap-6 px-5 pb-5">
          {form.products.map((item) => (
            <div
              key={item.key}
              className="flex flex-col gap-3 rounded-xl border border-zinc-200 p-4 dark:border-white/10"
            >
              <p className="text-sm font-semibold">
                {item.productId
                  ? item.name
                  : item.name.trim() || form.name || 'Produto novo'}
              </p>
              {item.productId ? (
                <ProductDeliveryEditor
                  productId={item.productId}
                  offerCode={offer?.code ?? null}
                  theme={theme}
                />
              ) : (
                <p className="text-sm text-zinc-500 dark:text-zinc-400">
                  Salve a oferta para configurar o e-mail, os PDFs e a imagem
                  deste produto novo.
                </p>
              )}
            </div>
          ))}
        </div>
      </details>

      <ProductFormActions
        path={listHref}
        pending={save.isPending}
        ready={platformReady}
        onSave={handleSave}
      />
    </ProductFormLayout>
  );
}

/** Formulário de criação/edição: busca a oferta (edição) e só então monta o estado local. */
export function OfferFormScreen({
  editId,
  listHref,
  onSaved,
}: {
  editId: string | null;
  listHref: string;
  onSaved: (id: string, opts: { coproductionFailed: boolean }) => void;
}) {
  const api = useClienteApi();
  const { user } = useCurrentUser();
  const query = useQuery({
    queryKey: [OFFERS_QUERY_KEY, 'detail', user?.id, editId],
    enabled: Boolean(editId && user?.id),
    queryFn: () => api.get<Offer>(endpoints.ofertas.detail(editId!)),
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  if (editId && !query.data)
    return (
      <ProductEditState
        loading={query.isPending}
        retry={() => void query.refetch()}
      />
    );
  return (
    <FormBody
      key={editId ?? 'new'}
      offer={query.data ?? null}
      listHref={listHref}
      onSaved={onSaved}
    />
  );
}
