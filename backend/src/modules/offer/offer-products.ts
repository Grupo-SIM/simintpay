import type { Prisma } from '@prisma/client';
import {
  FULFILLMENT_ROLES,
  MAX_BUMP_HEADLINE,
  MAX_COUNTDOWN_SECONDS,
  MIN_COUNTDOWN_SECONDS,
  parseOfferFulfillment,
  type FulfillmentFile,
  type FulfillmentRole,
} from './offer-fulfillment';

/**
 * Regras puras dos itens de uma oferta: produtos vendidos (`OfferProduct`) e funil (`OfferFunnelItem`).
 * O preço da oferta (`Offer.amountCents`) é sempre a soma dos produtos principais.
 */
/** Lê `Product.files` de forma tolerante (JSON inválido vira lista vazia). */
export function readProductFiles(raw: unknown): FulfillmentFile[] {
  try {
    return parseOfferFulfillment({ files: raw }).files;
  } catch {
    return [];
  }
}

export const MAX_OFFER_PRODUCTS = 20;

export type OfferProductInput = {
  /** Produto existente do titular. Sem ele, um produto novo é criado com `name`. */
  productId?: string | null;
  name?: string | null;
  amountCents: number;
  originalAmountCents?: number | null;
};

export type FunnelItemInput = {
  productId?: string | null;
  name?: string | null;
  role: FulfillmentRole;
  amountCents: number;
  originalAmountCents?: number | null;
  headline?: string | null;
  countdownSeconds?: number | null;
  isActive?: boolean;
};

const isInt = (v: unknown, min: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min;

function priceIssues(
  label: string,
  item: Pick<OfferProductInput, 'amountCents' | 'originalAmountCents'>,
): string[] {
  const issues: string[] = [];
  // Zero is a gift item: it adds delivery without changing what the buyer pays.
  if (!isInt(item.amountCents, 0))
    issues.push(
      `${label}: o preço deve ser um inteiro igual ou maior que zero`,
    );
  else if (
    item.originalAmountCents != null &&
    !(
      isInt(item.originalAmountCents, 1) &&
      item.originalAmountCents > item.amountCents
    )
  )
    issues.push(`${label}: o valor "de" deve ser maior que o preço`);
  return issues;
}

const hasTarget = (i: { productId?: string | null; name?: string | null }) =>
  Boolean(i.productId?.trim()) || Boolean(i.name?.trim());

/** Valida os produtos principais da oferta; devolve as mensagens de problema. */
export function offerProductIssues(
  items: OfferProductInput[],
  standaloneAmountCents?: number,
): string[] {
  const issues: string[] = [];
  if (items.length === 0) {
    // Oferta sem produtos (cobrança avulsa): vale pelo preço da própria oferta.
    if (standaloneAmountCents === undefined)
      issues.push('Informe ao menos um produto');
    else if (!isInt(standaloneAmountCents, 1))
      issues.push(
        'Oferta sem produtos: o preço deve ser um inteiro maior que zero',
      );
  }
  if (items.length > MAX_OFFER_PRODUCTS)
    issues.push(`Máximo de ${MAX_OFFER_PRODUCTS} produtos por oferta`);
  items.forEach((item, index) => {
    const label = `Produto ${index + 1}`;
    if (!hasTarget(item)) issues.push(`${label}: informe productId ou name`);
    issues.push(...priceIssues(label, item));
  });
  const ids = items.flatMap((i) => (i.productId ? [i.productId] : []));
  if (new Set(ids).size !== ids.length)
    issues.push('Produto repetido na oferta');
  return issues;
}

/** Valida o funil (bump, upsell, downsell); `mainProductIds` não podem ser vendidos de novo no funil. */
export function funnelItemIssues(
  items: FunnelItemInput[],
  mainProductIds: readonly string[] = [],
): string[] {
  const issues: string[] = [];
  items.forEach((item, index) => {
    const label = `Funil ${index + 1}`;
    if (!FULFILLMENT_ROLES.includes(item.role))
      issues.push(`${label}: role deve ser BUMP, UPSELL ou DOWNSELL`);
    if (!hasTarget(item)) issues.push(`${label}: informe productId ou name`);
    issues.push(...priceIssues(label, item));
    if (
      item.headline != null &&
      item.headline.trim().length > MAX_BUMP_HEADLINE
    )
      issues.push(
        `${label}: headline deve ter até ${MAX_BUMP_HEADLINE} caracteres`,
      );
    if (item.countdownSeconds != null) {
      if (item.role === 'BUMP')
        issues.push(`${label}: cronômetro só vale para upsell e downsell`);
      else if (
        !isInt(item.countdownSeconds, MIN_COUNTDOWN_SECONDS) ||
        item.countdownSeconds > MAX_COUNTDOWN_SECONDS
      )
        issues.push(
          `${label}: countdownSeconds deve ser um inteiro entre ${MIN_COUNTDOWN_SECONDS} e ${MAX_COUNTDOWN_SECONDS}`,
        );
    }
  });
  if (
    items.some((i) => i.role === 'DOWNSELL') &&
    !items.some((i) => i.role === 'UPSELL')
  )
    issues.push('Downsell exige um upsell configurado');
  const ids = items.flatMap((i) => (i.productId ? [i.productId] : []));
  if (new Set(ids).size !== ids.length)
    issues.push('Produto repetido no funil');
  if (ids.some((id) => mainProductIds.includes(id)))
    issues.push('Um produto da oferta não pode ser vendido também no funil');
  return issues;
}

/** Soma dos preços dos produtos principais (= preço da oferta). */
export const sumAmountCents = (items: readonly { amountCents: number }[]) =>
  items.reduce((n, i) => n + i.amountCents, 0);

/**
 * Preço "de" da oferta: a soma dos "de" dos itens, usando o preço atual do item que não tem
 * "de". Só existe quando supera o preço atual; nunca altera o valor cobrado.
 */
export function offerOriginalAmountCents(
  items: readonly Pick<
    OfferProductInput,
    'amountCents' | 'originalAmountCents'
  >[],
): number | null {
  if (!items.some((i) => i.originalAmountCents != null)) return null;
  const original = items.reduce(
    (n, i) => n + (i.originalAmountCents ?? i.amountCents),
    0,
  );
  return original > sumAmountCents(items) ? original : null;
}

type MirrorDb = Pick<Prisma.TransactionClient, 'offer' | 'offerProduct'>;

/**
 * `Offer.fulfillment` segue como espelho de leitura do produto principal (o primeiro item da
 * oferta): os adaptadores legados (links, acesso) continuam lendo arquivos, texto, redirect e
 * imagem dali. A entrega nova lê `Product` direto. `bumps` não é mais gravado.
 */
export async function mirrorOfferFulfillment(
  db: MirrorDb,
  offerId: string,
): Promise<void> {
  const [offer, primary] = await Promise.all([
    db.offer.findUnique({
      where: { id: offerId },
      select: { fulfillment: true },
    }),
    db.offerProduct.findFirst({
      where: { offerId },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      include: { product: true },
    }),
  ]);
  if (!offer || !primary) return;
  const { bumps: _bumps, ...rest } = (offer.fulfillment ?? {}) as Record<
    string,
    unknown
  >;
  void _bumps;
  const p = primary.product;
  const next = {
    ...rest,
    files: Array.isArray(p.files) ? p.files : [],
    emailBody: p.emailBody,
    redirectUrl: p.redirectUrl,
    imageUrl: p.imageUrl,
  };
  await db.offer.update({
    where: { id: offerId },
    data: { fulfillment: next as unknown as Prisma.InputJsonValue },
  });
}
