'use client';

import type { FormEvent, ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { cx } from '@/utils/cx';
import {
  CtaButton,
  GLASS,
  DesktopHeader,
  ErrorBox,
  Logo,
  ProductImage,
  ProtectedPill,
  Screen,
  Spinner,
  SummaryAside,
} from '@/components/checkout/ui';

/**
 * Base compartilhada dos checkouts (layout "Checkout Novo"):
 * - uma tela só: Pedido → Dados → Pagamento, sem etapas;
 * - mobile: rolagem única, com total e CTA no fim;
 * - desktop (lg): resumo e CTA fixos à direita.
 * Cada checkout só informa o conteúdo dos blocos; chamadas de API e regras ficam com ele.
 */
/** Selo numerado dos blocos (1 dados, 2 pagamento, 3 order bump). */
export function StepNumber({ n }: { n: number }) {
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-sm font-semibold">
      {n}
    </span>
  );
}

export function CheckoutFlow({
  product,
  orderExtra,
  addOns,
  dados,
  dadosSubtitle = 'Usados para emitir o pagamento e enviar seu acesso',
  pagamento,
  pagamentoTitle = 'Pagamento',
  status,
  banner,
  asideRows,
  onBeforeSubmit,
  total,
  totalCaption,
  dimTotal,
  validateDados,
  onSubmit,
  finalLabel,
  loading,
  finalDisabled,
  error,
  finalAction,
}: {
  product: {
    title: string;
    description?: string;
    image?: string | null;
    /** Preço exibido no cartão do pedido. */
    price: string;
    /** Ex.: "Pagamento único", "Mensal". */
    frequency?: string;
    itemsLabel?: string;
    /** Preço "de" total, já formatado (riscado; só apresentação). */
    originalPrice?: string;
    /** Selo de desconto do total (ex.: "−20%"). */
    discountBadge?: string;
    /** Itens da oferta (só quando há mais de um), cada um com o "de" opcional. */
    items?: { name: string; price: string; originalPrice?: string }[];
  };
  /** Conteúdo extra no bloco Pedido (ex.: order bumps). */
  orderExtra?: ReactNode;
  /** Order bumps: aparecem logo depois da forma de pagamento. */
  addOns?: ReactNode;
  dados: ReactNode;
  dadosSubtitle?: string;
  pagamento?: ReactNode;
  pagamentoTitle?: string;
  /** Checklist/estado (ex.: `CheckoutStatusCard`), mostrado junto do pagamento. */
  status?: ReactNode;
  /** Aviso no topo (ex.: prévia). */
  banner?: ReactNode;
  /** Roda a cada envio, antes da validação (ex.: limpar erro). */
  onBeforeSubmit?: () => void;
  /** Linhas extras do resumo (`SummaryRow`). */
  asideRows?: ReactNode;
  total: string;
  /** Texto abaixo do total no mobile (ex.: "Mensal"). */
  totalCaption?: string;
  dimTotal?: boolean;
  /** Roda antes de enviar. `false` barra e rola até os dados. */
  validateDados: () => boolean;
  /** Envio final, já com os dados validados. */
  onSubmit: () => void;
  finalLabel: string;
  loading?: boolean;
  finalDisabled?: boolean;
  error?: string;
  /** Substitui o botão final (ex.: "Aguardando pagamento…" depois de gerar PIX/boleto). */
  finalAction?: ReactNode;
}) {
  const dadosRef = useRef<HTMLDivElement>(null);
  const pagamentoRef = useRef<HTMLDivElement>(null);
  const waiting = Boolean(finalAction);

  // No mobile o botão fica no fim: ao gerar PIX/boleto, volta ao pagamento
  useEffect(() => {
    if (waiting && window.matchMedia('(max-width: 1023px)').matches) {
      pagamentoRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [waiting]);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    onBeforeSubmit?.();
    if (!validateDados()) {
      dadosRef.current?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (finalDisabled) return;
    onSubmit();
  }

  const cta = () =>
    finalAction ?? (
      <CtaButton type="submit" disabled={loading || finalDisabled}>
        {loading && <Spinner size={18} width={3} />}
        {finalLabel}
      </CtaButton>
    );

  const itemsLabel = product.itemsLabel ?? '1 item';

  return (
    <Screen>
      {banner}
      <DesktopHeader />
      <div className="flex items-center justify-between lg:hidden">
        <Logo />
        <ProtectedPill compact />
      </div>

      <form
        onSubmit={handleSubmit}
        noValidate
        className="flex flex-1 flex-col gap-4 lg:grid lg:flex-none lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-7"
      >
        <div className="flex flex-1 flex-col gap-4 lg:gap-5">
          <div
            className={cx(
              'flex flex-col gap-3.5 rounded-[28px] p-3 lg:p-5',
              product.image
                ? 'lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:items-center lg:gap-6'
                : 'pt-[18px]',
              GLASS,
            )}
          >
            {product.image && (
              <ProductImage
                src={product.image}
                className="h-40 w-full rounded-[20px] lg:h-[200px]"
              />
            )}
            <div className="flex items-start justify-between gap-3 px-1.5 pb-1.5 lg:flex-col lg:justify-start lg:gap-2.5 lg:p-0">
              <div className="min-w-0">
                <div className="text-[19px] font-medium lg:text-[28px]">
                  {product.title}
                </div>
                {product.description && (
                  <div className="mt-1 text-[13px] leading-[1.4] text-[#a9a3b8] lg:mt-2.5 lg:text-[15px] lg:leading-normal lg:text-[#b8b2c6]">
                    {product.description}
                  </div>
                )}
              </div>
              <div className="text-right lg:mt-1.5 lg:text-left">
                {product.originalPrice && (
                  <div className="whitespace-nowrap text-[13px] tabular-nums text-[#7d778b] line-through">
                    {product.originalPrice}
                  </div>
                )}
                <div className="whitespace-nowrap text-lg font-semibold tabular-nums lg:text-[26px]">
                  {product.price}
                </div>
                {product.discountBadge && (
                  <span className="mt-1 inline-block rounded-full bg-[linear-gradient(90deg,#a99ef8,#f6b67a)] px-2 py-0.5 text-[11px] font-semibold text-[#17131f]">
                    {product.discountBadge}
                  </span>
                )}
                {product.frequency && (
                  <div className="text-xs text-[#a9a3b8]">
                    {product.frequency}
                  </div>
                )}
              </div>
            </div>
            {product.items && product.items.length > 0 && (
              <ul className="flex flex-col gap-1.5 border-t border-dashed border-white/[0.12] px-1.5 pt-3 lg:col-span-full lg:px-0">
                {product.items.map((item, i) => (
                  <li
                    key={`${i}-${item.name}`}
                    className="flex items-baseline justify-between gap-3 text-[13px] text-[#c8c2d4] lg:text-sm"
                  >
                    <span className="min-w-0">{item.name}</span>
                    <span className="whitespace-nowrap tabular-nums">
                      {item.originalPrice && (
                        <span className="mr-1.5 text-[#7d778b] line-through">
                          {item.originalPrice}
                        </span>
                      )}
                      {item.price}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {orderExtra}

          <div
            ref={dadosRef}
            className={cx(
              'flex scroll-mt-4 flex-col gap-3.5 rounded-[28px] p-[18px] lg:gap-[22px] lg:p-7',
              GLASS,
            )}
          >
            <div className="flex items-center gap-3">
              <StepNumber n={1} />
              <div>
                <div className="text-xl font-medium lg:text-2xl">
                  Seus dados
                </div>
                <div className="mt-1 text-sm text-[#a9a3b8]">
                  {dadosSubtitle}
                </div>
              </div>
            </div>
            {dados}
            <div className="flex items-center justify-center gap-2.5 text-xs text-[#7d778b] lg:justify-start lg:text-[13px]">
              <Lock className="h-3.5 w-3.5" strokeWidth={2} />
              Dados protegidos durante sua compra
            </div>
          </div>

          <div
            ref={pagamentoRef}
            className={cx(
              'flex scroll-mt-4 flex-col gap-3.5 rounded-[28px] p-[18px] lg:gap-[22px] lg:p-7',
              GLASS,
            )}
          >
            <div className="flex items-center gap-3">
              <StepNumber n={2} />
              <div className="text-xl font-medium lg:text-2xl">
                {pagamentoTitle}
              </div>
            </div>
            {pagamento}
            {status}
          </div>
          {addOns}
        </div>

        <div className="flex flex-col gap-4 lg:hidden">
          <div className="flex items-baseline justify-between px-2">
            <span className="text-[15px] text-[#a9a3b8]">
              Total · {itemsLabel}
            </span>
            <span
              className={cx(
                'text-[26px] font-semibold tabular-nums transition-opacity',
                dimTotal && 'opacity-50',
              )}
            >
              {total}
            </span>
          </div>
          {totalCaption && (
            <div className="-mt-3 px-2 text-right text-xs text-[#a9a3b8]">
              {totalCaption}
            </div>
          )}
          {error && <ErrorBox>{error}</ErrorBox>}
          {cta()}
        </div>

        <SummaryAside
          productTitle={product.title}
          productImage={product.image}
          itemsLabel={itemsLabel}
          rows={asideRows}
          total={total}
          dimTotal={dimTotal}
          action={
            <>
              {error && <ErrorBox>{error}</ErrorBox>}
              {cta()}
            </>
          }
        />
      </form>
    </Screen>
  );
}
