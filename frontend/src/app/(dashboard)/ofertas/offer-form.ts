import {
  OFFER_TEMPLATES,
  type Offer,
  type OfferInterval,
  type OfferMethod,
  type OfferRenewal,
  type OfferTemplateId,
} from './offers';
import { MAX_PRODUCT_NAME } from './products';

export type BumpRole = 'BUMP' | 'UPSELL' | 'DOWNSELL';

let rowSeq = 0;
/** Chave estável de linha no cliente (a mesma tela pode ter vários itens de produto novo). */
export const newRowKey = () => `row-${++rowSeq}`;

/** Produto vendido pela oferta; `productId` nulo = produto novo (criado ao salvar, com `name`). */
export type FormProduct = {
  key: string;
  productId: string | null;
  name: string;
  /** Preço do item em centavos (0 = ainda não informado). */
  amountCents: number;
  /** Valor "de" (indicador de desconto), em centavos; deve superar o preço. */
  originalAmountCents: number | null;
};

/** Entrada do funil; a posição é a ordem do array. Remover a entrada é a exclusão lógica. */
export type FormBump = {
  key: string;
  /** Produto existente; nulo = produto novo, criado ao salvar com `name`. */
  productId: string | null;
  name: string;
  role: BumpRole;
  /** Preço do item no funil, em centavos. */
  amountCents: number;
  /** Chamada em destaque (até 120). */
  headline?: string | null;
  /** Preço "de" riscado, em centavos; deve ser maior que o preço do item. */
  originalAmountCents?: number | null;
  /** Só upsell/downsell: segundos de 30 a 3600. */
  countdownSeconds?: number | null;
  /** Ausente equivale a ativo. */
  isActive?: boolean;
};

export const newProductRow = (
  init: Partial<Omit<FormProduct, 'key'>> = {},
): FormProduct => ({
  key: newRowKey(),
  productId: null,
  name: '',
  amountCents: 0,
  originalAmountCents: null,
  ...init,
});

export const MAX_HEADLINE = 120;
export const MIN_COUNTDOWN_SECONDS = 30;
export const MAX_COUNTDOWN_SECONDS = 3600;

export const BUMP_ROLES: BumpRole[] = ['BUMP', 'UPSELL', 'DOWNSELL'];
export const bumpRoleLabels: Record<BumpRole, string> = {
  BUMP: 'Order bump',
  UPSELL: 'Upsell',
  DOWNSELL: 'Downsell',
};
export const MAX_BOLETO_DUE_DAYS = 90;
export const BOLETO_NOTE =
  'O comprador precisará informar o endereço completo.';

/** Estado do formulário; números e data ficam em texto até o envio. */
export type OfferForm = {
  name: string;
  description: string;
  products: FormProduct[];
  /** Valor da oferta sem produtos (cobrança avulsa), em centavos; só vale com `products` vazio. */
  amountCents: number;
  methods: OfferMethod[];
  maxInstallments: string;
  renewalMode: OfferRenewal;
  intervalType: OfferInterval;
  intervalCount: string;
  repetitions: string;
  trialDays: string;
  retryDays: string;
  graceDays: string;
  expiresAt: string;
  maxUses: string;
  /** Funil completo (order bump, upsell, downsell); vai inteiro a cada salvamento. */
  bumps: FormBump[];
  boletoDueDays: string;
  /** Partes do fulfillment/metadata que a tela não edita e que a edição deve preservar. */
  keep: {
    metadata: Record<string, unknown>;
  };
};

const emptyKeep = (): OfferForm['keep'] => ({
  metadata: {},
});

export function formFromPreset(template: OfferTemplateId): OfferForm {
  const preset = OFFER_TEMPLATES[template];
  return {
    name: '',
    description: '',
    products: [newProductRow()],
    amountCents: 0,
    methods: [...preset.acceptedMethods],
    maxInstallments: String(preset.maxInstallments),
    renewalMode: preset.renewalMode,
    intervalType: preset.intervalType ?? 'MONTH',
    intervalCount: String(preset.intervalCount ?? 1),
    repetitions: '',
    trialDays: '',
    retryDays: '',
    graceDays: '',
    expiresAt: '',
    maxUses: '',
    bumps: [],
    boletoDueDays: '',
    keep: emptyKeep(),
  };
}

/** Modelo rápido: troca só o que o preset define e mantém nome, produtos e limites. */
export function applyPreset(
  form: OfferForm,
  template: OfferTemplateId,
): OfferForm {
  const preset = formFromPreset(template);
  return {
    ...form,
    methods: preset.methods,
    maxInstallments: preset.maxInstallments,
    renewalMode: preset.renewalMode,
    intervalType: preset.intervalType,
    intervalCount: preset.intervalCount,
  };
}

/** AAAA-MM-DD no fuso local (o input de data é local; `slice` do ISO erraria o dia). */
export function toDateInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const num = (value: number | null | undefined) =>
  value == null ? '' : String(value);

/** Itens do pedido; oferta sem produtos (cobrança avulsa) fica com a lista vazia. */
function productsFromOffer(offer: Offer): FormProduct[] {
  if (offer.products?.length)
    return offer.products.map((item) =>
      newProductRow({
        productId: item.productId,
        name: item.name,
        amountCents: item.amountCents,
        originalAmountCents: item.originalAmountCents ?? null,
      }),
    );
  return [];
}

export function formFromOffer(offer: Offer): OfferForm {
  const { boletoDueDays, ...metadata } = (offer.metadata ?? {}) as Record<
    string,
    unknown
  >;
  const bumps = (offer.funnel ?? [])
    .filter((item) => BUMP_ROLES.includes(item.role))
    .map((item) =>
      normalizeBump({
        key: newRowKey(),
        productId: item.productId,
        name: item.name,
        role: item.role,
        amountCents: item.amountCents,
        headline: item.headline,
        originalAmountCents: item.originalAmountCents,
        countdownSeconds: item.countdownSeconds,
        isActive: item.isActive,
      }),
    );
  return {
    name: offer.name,
    description: offer.description ?? '',
    products: productsFromOffer(offer),
    amountCents: offer.amountCents,
    methods: [...offer.acceptedMethods],
    maxInstallments: String(offer.maxInstallments),
    renewalMode: offer.renewalMode,
    intervalType: offer.intervalType ?? 'MONTH',
    intervalCount: String(offer.intervalCount ?? 1),
    repetitions: offer.repetitions ? String(offer.repetitions) : '',
    trialDays: num(offer.trialDays),
    retryDays: num(offer.retryDays),
    graceDays: num(offer.graceDays),
    expiresAt: toDateInput(offer.expiresAt),
    maxUses: num(offer.maxUses),
    bumps,
    boletoDueDays:
      typeof boletoDueDays === 'number' ? String(boletoDueDays) : '',
    keep: { metadata },
  };
}

export const digitsOnly = (value: string) => value.replace(/\D/g, '');
const toInt = (value: string): number | undefined =>
  value.trim() === '' ? undefined : Number(value);
const isInt = (value: number | undefined, min: number): value is number =>
  value !== undefined && Number.isInteger(value) && value >= min;

export const isRecurring = (form: Pick<OfferForm, 'renewalMode'>) =>
  form.renewalMode !== 'NONE';
/**
 * Modo de renovação gravado: com cartão aceito a renovação é automática (quem paga por PIX
 * cai no pagamento manual no backend); sem cartão, o comprador paga a cada ciclo.
 */
export function renewalModeOf(
  form: Pick<OfferForm, 'renewalMode' | 'methods'>,
): OfferRenewal {
  if (form.renewalMode === 'NONE') return 'NONE';
  return form.methods.some((m) => m === 'CREDIT_CARD' || m === 'DEBIT_CARD')
    ? 'AUTO_CHARGE'
    : 'MANUAL_PAY';
}
export const hasBoleto = (form: Pick<OfferForm, 'methods'>) =>
  form.methods.includes('BOLETO');

/** Espelho de unsafeUrlReason (offer-fulfillment.ts): http(s), sem credenciais nem host interno. */
export function unsafeUrlReason(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return 'URL inválida';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    return 'Use uma URL http(s)';
  if (url.username || url.password) return 'A URL não pode conter credenciais';
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const bare = host.replace(/^\[|\]$/g, '');
  const ipv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(bare);
  const ipv6 = bare.includes(':');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localdomain') ||
    (!host.includes('.') && !ipv6)
  )
    return 'Host não permitido';
  if (ipv4) {
    const [a, b] = bare.split('.').map(Number);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    )
      return 'Endereço de rede interna não permitido';
  }
  if (
    ipv6 &&
    (bare === '::' ||
      bare === '::1' ||
      bare.startsWith('::ffff:') ||
      bare.startsWith('fc') ||
      bare.startsWith('fd') ||
      /^fe[89ab]/.test(bare))
  )
    return 'Endereço de rede interna não permitido';
  return null;
}

const isFunnelRole = (role: BumpRole) => role !== 'BUMP';

/** Mantém só os campos conhecidos e válidos do tipo; os opcionais ausentes ficam fora. */
export function normalizeBump(bump: FormBump): FormBump {
  const out: FormBump = {
    key: bump.key,
    productId: bump.productId,
    name: bump.name,
    role: bump.role,
    amountCents: bump.amountCents,
  };
  if (typeof bump.headline === 'string' && bump.headline.trim() !== '')
    out.headline = bump.headline;
  if (
    typeof bump.originalAmountCents === 'number' &&
    bump.originalAmountCents > 0
  )
    out.originalAmountCents = bump.originalAmountCents;
  if (
    isFunnelRole(bump.role) &&
    typeof bump.countdownSeconds === 'number' &&
    Number.isFinite(bump.countdownSeconds)
  )
    out.countdownSeconds = bump.countdownSeconds;
  if (bump.isActive === false) out.isActive = false;
  return out;
}

/** Regras de composição do funil (repetição, conflito com o pedido, downsell sem upsell). */
export function bumpsStructureProblem(
  bumps: FormBump[],
  orderProductIds: (string | null)[] = [],
): string | null {
  const count = (role: BumpRole) =>
    bumps.filter((bump) => bump.role === role).length;
  const ids = bumps.flatMap((bump) => bump.productId ?? []);
  if (new Set(ids).size !== ids.length) return 'Produto repetido no funil.';
  const ordered = new Set(orderProductIds.flatMap((id) => id ?? []));
  if (ids.some((id) => ordered.has(id)))
    return 'Um produto do pedido não pode repetir no funil.';
  if (count('DOWNSELL') > 0 && count('UPSELL') === 0)
    return 'O downsell exige um upsell configurado.';
  return null;
}

/** Problemas do funil segundo o contrato do backend; null quando válido. */
export function bumpsProblem(
  bumps: FormBump[],
  orderProductIds: (string | null)[] = [],
): string | null {
  const structure = bumpsStructureProblem(bumps, orderProductIds);
  if (structure) return structure;
  for (const bump of bumps) {
    const problem = bumpEntryProblem(bump);
    if (problem) return problem;
  }
  return null;
}

/** Problema dos campos de uma entrada (produto, preço, chamada, "de", cronômetro); null quando válida. */
export function bumpEntryProblem(bump: FormBump): string | null {
  if (!bump.productId && !bump.name.trim())
    return 'Informe o nome do produto novo do funil.';
  if (bump.name.trim().length > MAX_PRODUCT_NAME)
    return `O nome do produto deve ter no máximo ${MAX_PRODUCT_NAME} caracteres.`;
  if (!Number.isSafeInteger(bump.amountCents) || bump.amountCents < 1)
    return 'Informe o valor do item do funil.';
  if ((bump.headline ?? '').trim().length > MAX_HEADLINE)
    return `A chamada deve ter no máximo ${MAX_HEADLINE} caracteres.`;
  const original = bump.originalAmountCents;
  if (original != null) {
    if (!Number.isSafeInteger(original) || original <= 0)
      return 'O valor "de" deve ser maior que zero.';
    if (original <= bump.amountCents)
      return 'O valor "de" deve ser maior que o valor do item.';
  }
  const seconds = bump.countdownSeconds;
  if (seconds != null) {
    if (!isFunnelRole(bump.role))
      return 'O cronômetro vale só para upsell e downsell.';
    if (
      !Number.isInteger(seconds) ||
      seconds < MIN_COUNTDOWN_SECONDS ||
      seconds > MAX_COUNTDOWN_SECONDS
    )
      return `O cronômetro deve ficar entre ${MIN_COUNTDOWN_SECONDS} e ${MAX_COUNTDOWN_SECONDS} segundos.`;
  }
  return null;
}

/** Adiciona respeitando as regras do funil; devolve a mensagem quando a regra não permite. */
export function addBump(
  bumps: FormBump[],
  entry: { productId: string | null; name: string; amountCents?: number },
  role: BumpRole,
  orderProductIds: (string | null)[] = [],
): { bumps: FormBump[] } | { error: string } {
  const next = [
    ...bumps,
    {
      key: newRowKey(),
      productId: entry.productId,
      name: entry.name,
      role,
      amountCents: entry.amountCents ?? 0,
    },
  ];
  const problem = bumpsStructureProblem(next, orderProductIds);
  return problem ? { error: problem } : { bumps: next };
}

export const removeBump = (bumps: FormBump[], key: string): FormBump[] =>
  bumps.filter((bump) => bump.key !== key);

/** Troca o papel mantendo posição e demais campos (o cronômetro cai ao virar order bump). */
export function setBumpRole(
  bumps: FormBump[],
  key: string,
  role: BumpRole,
  orderProductIds: (string | null)[] = [],
): { bumps: FormBump[] } | { error: string } {
  const next = bumps.map((bump) =>
    bump.key === key ? normalizeBump({ ...bump, role }) : bump,
  );
  const problem = bumpsStructureProblem(next, orderProductIds);
  return problem ? { error: problem } : { bumps: next };
}

/** Altera campos de uma entrada sem mudar a ordem. */
export const patchBump = (
  bumps: FormBump[],
  key: string,
  patch: Partial<Omit<FormBump, 'key' | 'productId' | 'role'>>,
): FormBump[] =>
  bumps.map((bump) => (bump.key === key ? { ...bump, ...patch } : bump));

/** Move a entrada `delta` posições (a ordem do array é a posição); fora dos limites não muda. */
export function moveBump(
  bumps: FormBump[],
  key: string,
  delta: number,
): FormBump[] {
  const from = bumps.findIndex((bump) => bump.key === key);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= bumps.length) return bumps;
  const next = [...bumps];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** Corpo de cada item do funil: produto existente (`productId`) ou novo (`name`), só campos preenchidos. */
export function bumpPayload(bump: FormBump) {
  const clean = normalizeBump(bump);
  return {
    ...(clean.productId
      ? { productId: clean.productId }
      : { name: clean.name.trim() }),
    role: clean.role,
    amountCents: clean.amountCents,
    ...(clean.headline ? { headline: clean.headline.trim() } : {}),
    ...(clean.originalAmountCents != null
      ? { originalAmountCents: clean.originalAmountCents }
      : {}),
    ...(clean.countdownSeconds != null
      ? { countdownSeconds: clean.countdownSeconds }
      : {}),
    ...(clean.isActive === false ? { isActive: false } : {}),
  };
}

/** Total do pedido: soma dos preços dos produtos (derivado; o backend ignora `amountCents`). */
export const productsTotalCents = (products: FormProduct[]): number =>
  products.reduce((sum, item) => sum + (item.amountCents || 0), 0);

/**
 * Total "de" riscado: soma dos "de" (ou do preço, quando o item não tem "de"); só existe quando
 * algum item tem "de" e a soma supera o total.
 */
export function productsOriginalTotalCents(
  products: FormProduct[],
): number | null {
  if (!products.some((item) => item.originalAmountCents != null)) return null;
  const original = products.reduce(
    (sum, item) =>
      sum +
      (item.originalAmountCents != null &&
      item.originalAmountCents > item.amountCents
        ? item.originalAmountCents
        : item.amountCents || 0),
    0,
  );
  return original > productsTotalCents(products) ? original : null;
}

/** Produto novo sem nome herda o nome da oferta (fluxo de produto único). */
export const productNameOf = (item: FormProduct, offerName: string) =>
  item.name.trim() || offerName.trim();

/** Problemas dos produtos do pedido segundo o backend; null quando válidos. */
export function productsProblem(
  products: FormProduct[],
  offerName: string,
  standaloneCents?: number,
): string | null {
  if (products.length === 0) {
    if (standaloneCents === undefined)
      return 'Adicione ao menos um produto à oferta.';
    return Number.isSafeInteger(standaloneCents) && standaloneCents >= 1
      ? null
      : 'Informe o valor da oferta.';
  }
  const ids = products.flatMap((item) => item.productId ?? []);
  if (new Set(ids).size !== ids.length) return 'Produto repetido na oferta.';
  for (const item of products) {
    if (!item.productId) {
      const name = productNameOf(item, offerName);
      if (!name) return 'Informe o nome do produto.';
      if (name.length > MAX_PRODUCT_NAME)
        return `O nome do produto deve ter no máximo ${MAX_PRODUCT_NAME} caracteres.`;
    }
    if (!Number.isSafeInteger(item.amountCents) || item.amountCents < 1)
      return 'Informe o valor de cada produto.';
    const original = item.originalAmountCents;
    if (original != null && original <= item.amountCents)
      return 'O valor "de" deve ser maior que o valor do produto.';
  }
  return null;
}

/** Itens do pedido no corpo de POST/PATCH /ofertas. */
export const productsPayload = (products: FormProduct[], offerName: string) =>
  products.map((item) => ({
    ...(item.productId
      ? { productId: item.productId }
      : { name: productNameOf(item, offerName) }),
    amountCents: item.amountCents,
    ...(item.originalAmountCents != null
      ? { originalAmountCents: item.originalAmountCents }
      : {}),
  }));

/** Primeira mensagem de erro do formulário, ou null. Espelha offer.validator.ts e offer-fulfillment.ts. */
export function validateOfferForm(form: OfferForm): string | null {
  if (!form.name.trim()) return 'Informe o nome da oferta.';
  if (form.name.trim().length > 120)
    return 'O nome deve ter no máximo 120 caracteres.';
  if (form.description.trim().length > 1000)
    return 'A descrição deve ter no máximo 1000 caracteres.';
  // O piso do total depende do custo da adquirente e da margem; o backend valida e devolve a mensagem.
  const products = productsProblem(form.products, form.name, form.amountCents);
  if (products) return products;
  if (form.methods.length === 0)
    return 'Selecione ao menos uma forma de pagamento.';
  const installments = toInt(form.maxInstallments) ?? 1;
  if (!Number.isInteger(installments) || installments < 1 || installments > 12)
    return 'O parcelamento deve ficar entre 1x e 12x.';
  if (isRecurring(form)) {
    if (!isInt(toInt(form.intervalCount), 1))
      return 'Informe o intervalo da recorrência.';
    const repetitions = toInt(form.repetitions);
    if (repetitions !== undefined && !isInt(repetitions, 0))
      return 'O número de cobranças deve ser zero ou mais.';
    for (const [label, value] of [
      ['Dias de teste', form.trialDays],
      ['Dias de retentativa', form.retryDays],
      ['Dias de carência', form.graceDays],
    ] as const) {
      const parsed = toInt(value);
      if (parsed !== undefined && !isInt(parsed, 0))
        return `${label} deve ser zero ou mais.`;
    }
  }
  const maxUses = toInt(form.maxUses);
  if (maxUses !== undefined && !isInt(maxUses, 1))
    return 'O limite de usos deve ser no mínimo 1.';
  if (form.expiresAt && Number.isNaN(Date.parse(form.expiresAt)))
    return 'Data de validade inválida.';
  const bumps = bumpsProblem(
    form.bumps,
    form.products.map((item) => item.productId),
  );
  if (bumps) return bumps;
  if (hasBoleto(form)) {
    const due = toInt(form.boletoDueDays);
    if (due !== undefined && (!isInt(due, 0) || due > MAX_BOLETO_DUE_DAYS))
      return `O vencimento do boleto deve ficar entre 0 e ${MAX_BOLETO_DUE_DAYS} dias.`;
  }
  return null;
}

function metadataOf(form: OfferForm): Record<string, unknown> | undefined {
  const metadata: Record<string, unknown> = { ...form.keep.metadata };
  delete metadata.boletoDueDays;
  if (hasBoleto(form)) {
    metadata.requiresBuyerAddress = true;
    const due = toInt(form.boletoDueDays);
    if (due !== undefined) metadata.boletoDueDays = due;
  } else {
    delete metadata.requiresBuyerAddress;
  }
  return Object.keys(metadata).length ? metadata : undefined;
}

/**
 * Corpo de POST/PATCH /ofertas (produtos e funil completos; `amountCents` é derivado no backend).
 * A plataforma só vai na criação. Na edição, campos
 * vazios vão como `null` para limpar o valor salvo (omitido manteria o anterior).
 */
export function offerPayload(
  form: OfferForm,
  create?: { platformTag?: string },
) {
  const edit = !create;
  const recurring = isRecurring(form);
  const installments = form.methods.includes('CREDIT_CARD')
    ? (toInt(form.maxInstallments) ?? 1)
    : 1;
  const optional = (value: string, send = true) => {
    const parsed = toInt(value);
    if (parsed !== undefined && send) return parsed;
    return edit ? null : undefined;
  };
  const metadata = metadataOf(form);
  const payload: Record<string, unknown> = {
    ...(create ? { platformTag: create.platformTag } : {}),
    name: form.name.trim(),
    description: form.description.trim(),
    products: productsPayload(form.products, form.name),
    // Sem produtos o valor vem da própria oferta; com produtos é a soma deles (derivada no backend).
    ...(form.products.length === 0 ? { amountCents: form.amountCents } : {}),
    acceptedMethods: form.methods,
    maxInstallments: installments,
    renewalMode: renewalModeOf(form),
    ...(recurring
      ? {
          intervalType: form.intervalType,
          intervalCount: toInt(form.intervalCount) ?? 1,
          // 0 = até cancelar; na edição é a única forma de limpar o limite salvo.
          ...(toInt(form.repetitions) !== undefined || edit
            ? { repetitions: toInt(form.repetitions) ?? 0 }
            : {}),
        }
      : {}),
    trialDays: optional(form.trialDays, recurring),
    retryDays: optional(form.retryDays, recurring),
    graceDays: optional(form.graceDays, recurring),
    expiresAt: form.expiresAt
      ? new Date(`${form.expiresAt}T23:59:59`).toISOString()
      : edit
        ? null
        : undefined,
    maxUses: optional(form.maxUses),
    // Lista completa; na criação sem funil nada é enviado, na edição [] limpa o funil salvo.
    ...(form.bumps.length > 0 || edit
      ? { funnel: form.bumps.map(bumpPayload) }
      : {}),
    // Na edição o metadata é substituído por inteiro; {} remove chaves de boleto antigas.
    ...(metadata || edit ? { metadata: metadata ?? {} } : {}),
  };
  // Descrição vazia só interessa para limpar na edição.
  if (!payload.description && !edit) delete payload.description;
  for (const key of Object.keys(payload))
    if (payload[key] === undefined) delete payload[key];
  return payload;
}
