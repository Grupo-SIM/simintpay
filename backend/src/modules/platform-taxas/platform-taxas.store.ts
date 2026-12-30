import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  PLATFORM_TAXA_DEFAULTS,
  isEditablePlatformTaxaKey,
  type PlataformaTaxaKey,
} from './platform-taxas.keys';

type Overrides = Record<string, Record<string, number>>;

let prisma: PrismaClient;

function getPrisma(): PrismaClient {
  if (!prisma) {
    const connectionString = process.env.DATABASE_URL;
    if (connectionString) {
      const adapter = new PrismaPg({ connectionString });
      prisma = new PrismaClient({ adapter });
    } else {
      prisma = new PrismaClient();
    }
  }
  return prisma;
}

let overridesCache: Overrides = {};
/** Maior taxa de saque (R$) entre as adquirentes ativas, vinda da última revisão de cada uma. */
let acquirerWithdrawalMax = 0;
/** Custo sincronizado por faixa `METHOD/CHANNEL/N`: o maior entre as adquirentes ativas. */
type SyncedAcquirerFee = {
  fixedCents: number;
  ratePpm: number;
  interestPpm: number;
  base: string;
};
let acquirerFeeCache = new Map<string, SyncedAcquirerFee>();
let lastCacheUpdate = 0;
const CACHE_TTL = 30 * 1000;
let isFetching = false;

async function loadAcquirerWithdrawalMax(): Promise<number> {
  const client = getPrisma();
  const active =
    (await client.acquirerCatalogue?.findMany({
      where: { active: true },
      select: { code: true },
    })) ?? [];
  if (!active.length) return 0;
  const rows =
    (await client.acquirerWithdrawalFee?.findMany({
      where: { acquirerCode: { in: active.map((a) => a.code) } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    })) ?? [];
  const latest = new Map<string, number>();
  for (const row of rows)
    if (!latest.has(row.acquirerCode))
      latest.set(row.acquirerCode, row.feeCents);
  return Math.max(0, ...latest.values()) / 100;
}

async function loadAcquirerFees(): Promise<Map<string, SyncedAcquirerFee>> {
  const client = getPrisma();
  const active =
    (await client.acquirerCatalogue?.findMany({
      where: { active: true },
      select: { code: true },
    })) ?? [];
  const result = new Map<string, SyncedAcquirerFee>();
  if (!active.length) return result;
  const rows =
    (await client.acquirerFeeSchedule?.findMany({
      where: { acquirerCode: { in: active.map((a) => a.code) } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    })) ?? [];
  const latest = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const key = `${row.acquirerCode}/${row.method}/${row.channel}/${row.installments}`;
    if (!latest.has(key)) latest.set(key, row);
  }
  for (const row of latest.values()) {
    const key = `${row.method}/${row.channel}/${row.installments}`;
    const current = result.get(key);
    if (
      !current ||
      row.ratePpm + row.interestPpm > current.ratePpm + current.interestPpm
    )
      result.set(key, {
        fixedCents: row.fixedCents,
        ratePpm: row.ratePpm,
        interestPpm: row.interestPpm,
        base: row.base,
      });
  }
  return result;
}

/** Taxa percentual (decimal) da adquirente para a faixa, só da tabela sincronizada; 0 sem linha. */
export function syncedAcquirerRate(
  method: 'PIX' | 'BOLETO' | 'DEBIT_CARD' | 'CREDIT_CARD',
  channel: 'ONLINE' | 'POS',
  installments: number,
): number {
  readOverridesRaw();
  const fee = acquirerFeeCache.get(`${method}/${channel}/${installments}`);
  return fee ? (fee.ratePpm + fee.interestPpm) / 1_000_000 : 0;
}

/**
 * Custo (R$) da adquirente para a faixa, lido só da tabela sincronizada.
 * Sem linha sincronizada devolve 0 (custo desconhecido, nunca um valor presumido).
 */
export function syncedAcquirerCostReais(
  method: 'PIX' | 'BOLETO' | 'DEBIT_CARD' | 'CREDIT_CARD',
  channel: 'ONLINE' | 'POS',
  installments: number,
  amountReais: number,
): { pct: number; fixa: number; total: number } {
  readOverridesRaw();
  const fee = acquirerFeeCache.get(`${method}/${channel}/${installments}`);
  if (!fee) return { pct: 0, fixa: 0, total: 0 };
  const pct = (amountReais * (fee.ratePpm + fee.interestPpm)) / 1_000_000;
  const fixa = fee.fixedCents / 100;
  return { pct, fixa, total: pct + fixa };
}

export async function initializePlatformTaxasCache(
  client?: PrismaClient,
): Promise<void> {
  if (client) prisma = client;
  try {
    const records = await getPrisma().platformTaxaOverride.findMany();
    const newCache: Overrides = {};
    for (const req of records) {
      if (!isEditablePlatformTaxaKey(req.key) || isLegacyClientTaxaTag(req.tag))
        continue;
      if (!newCache[req.tag]) {
        newCache[req.tag] = {};
      }
      newCache[req.tag][req.key] = req.value;
    }

    acquirerWithdrawalMax = await loadAcquirerWithdrawalMax();
    acquirerFeeCache = await loadAcquirerFees();
    overridesCache = newCache;
    lastCacheUpdate = Date.now();
  } catch (err: unknown) {
    console.error('Failed to initialize platform taxa overrides from DB', err);
  }
}

function refreshCacheAsync(): void {
  if (isFetching) return;
  isFetching = true;
  initializePlatformTaxasCache().finally(() => {
    isFetching = false;
  });
}

/** Mesma normalização de tags de plataforma usada no registro e nas transações (caixa alta, `_` → `-`). */
export function canonicalPlatformTaxaTag(tag: string): string {
  const u = String(tag || '')
    .trim()
    .toUpperCase();
  if (u === 'EBOOKSIM') return 'EBOOK';
  // Escopos de cliente/usuário carregam e-mail/UUID e não são plataformas.
  if (/^(CLIENT|USER):/.test(u)) return u;
  return u.replace(/_/g, '-');
}

/** Prefixo de tag para taxa personalizada por cliente (e-mail) na SIM INT PAY (GLOBAL). */
export const CLIENT_TAXA_TAG_PREFIX = 'CLIENT:';
export function buildUserTaxaTag(id: string): string {
  return `USER:${id.toUpperCase()}`;
}

/** Monta a tag canônica de um cliente personalizado a partir do e-mail (ex.: CLIENT:JOAO@X.COM). */
export function buildClientTaxaTag(email: string): string {
  return `${CLIENT_TAXA_TAG_PREFIX}${String(email || '')
    .trim()
    .toUpperCase()}`;
}

/** Tag de usuário (USER:<id>): overrides próprios, com herança do GLOBAL. */
export function isUserTaxaTag(tag: string): boolean {
  return /^USER:/.test(String(tag || '').toUpperCase());
}

/** Tag legada por e-mail (CLIENT:<email>): sem overrides próprios, sempre herda do GLOBAL. */
export function isLegacyClientTaxaTag(tag: string): boolean {
  return /^CLIENT:/.test(String(tag || '').toUpperCase());
}

/** True se a tag representa um cliente personalizado (CLIENT:<email>). */
export function isClientTaxaTag(tag: string): boolean {
  return /^(CLIENT:|USER:)/.test(String(tag || '').toUpperCase());
}

export function readOverridesRaw(): Overrides {
  const now = Date.now();
  if (now - lastCacheUpdate > CACHE_TTL) {
    refreshCacheAsync();
  }
  return overridesCache;
}

/** Taxa cobrada no saque: maior custo ativo da adquirente mais o extra configurado. */
export function resolveWithdrawalFixedFee(tag: string): number {
  readOverridesRaw();
  return (
    Math.round(
      (acquirerWithdrawalMax +
        getPlatformTaxaEffective(
          tag,
          'TAXA_SAQUE_EXTRA',
          PLATFORM_TAXA_DEFAULTS.TAXA_SAQUE_EXTRA,
        )) *
        100,
    ) / 100
  );
}

export function getPlatformTaxaEffective(
  listOrModuleTag: string,
  keySuffix: string,
  fallback: number,
): number {
  // Legacy constants support historical projections only; no legacy override is applied.
  if (!isEditablePlatformTaxaKey(keySuffix))
    return PLATFORM_TAXA_DEFAULTS[keySuffix as PlataformaTaxaKey] ?? fallback;
  if (isLegacyClientTaxaTag(listOrModuleTag))
    return getPlatformTaxaEffective('GLOBAL', keySuffix, fallback);

  const canonical = canonicalPlatformTaxaTag(listOrModuleTag);
  const overrides = readOverridesRaw();

  // 1º: override específico da plataforma
  const platformRow = overrides[canonical];
  const platformOverride = platformRow?.[keySuffix];
  if (
    platformOverride !== undefined &&
    Number.isFinite(Number(platformOverride))
  ) {
    return Number(platformOverride);
  }

  // 2º: override global (tag GLOBAL)
  if (canonical !== 'GLOBAL') {
    const globalRow = overrides['GLOBAL'];
    const globalOverride = globalRow?.[keySuffix];
    if (
      globalOverride !== undefined &&
      Number.isFinite(Number(globalOverride))
    ) {
      return Number(globalOverride);
    }
  }

  // 3º: padrão único para todos os consumidores.
  return PLATFORM_TAXA_DEFAULTS[keySuffix as PlataformaTaxaKey] ?? fallback;
}

/** Plataforma cadastrada: não é GLOBAL, SIMINTPAY nem tag de cliente/usuário. */
function isPlatformCashbackTag(tag: string): boolean {
  const canonical = canonicalPlatformTaxaTag(tag);
  return (
    canonical !== 'GLOBAL' &&
    canonical !== 'SIMINTPAY' &&
    !isClientTaxaTag(canonical)
  );
}

/**
 * Cashback DOM: chave global manual, com override por plataforma ou usuário (`tag`).
 * Desligado, não é cobrado nem gerado. O padrão é desativado. Usuários sem override herdam do GLOBAL (desativado até o admin ativar); plataformas só
 * têm cashback quando o override próprio o ativa (padrão desativado, optam manualmente).
 */
export function isDomCashbackActive(tag = 'GLOBAL'): boolean {
  if (isPlatformCashbackTag(tag))
    return (
      getPlatformTaxaSource(tag, 'CASHBACK_DOM_ATIVO') === 'override' &&
      getPlatformTaxaEffective(tag, 'CASHBACK_DOM_ATIVO', 0) !== 0
    );
  return (
    getPlatformTaxaEffective(
      tag,
      'CASHBACK_DOM_ATIVO',
      PLATFORM_TAXA_DEFAULTS.CASHBACK_DOM_ATIVO,
    ) !== 0
  );
}

/** Custo fixo (R$) do cashback DOM por transação online; 0 quando desativado para a tag. */
export function domCashbackReais(tag = 'GLOBAL'): number {
  return isDomCashbackActive(tag)
    ? getPlatformTaxaEffective(
        tag,
        'CASHBACK_DOM_CUSTO',
        PLATFORM_TAXA_DEFAULTS.CASHBACK_DOM_CUSTO,
      )
    : 0;
}

/** Bônus em centavos concedido ao comprador de outra adquirente; 0 quando desativado para a tag. */
export function domCashbackGrantCents(tag = 'GLOBAL'): number {
  return isDomCashbackActive(tag)
    ? Math.round(
        getPlatformTaxaEffective(
          tag,
          'CASHBACK_DOM_VALOR',
          PLATFORM_TAXA_DEFAULTS.CASHBACK_DOM_VALOR,
        ) * 100,
      )
    : 0;
}

export function domCashbackCents(tag = 'GLOBAL'): number {
  return Math.round(domCashbackReais(tag) * 100);
}

/**
 * Cashback DOM entra no preço apenas nas tabelas online da DOM. Em outras adquirentes o custo
 * (cashback avulso) é da SimIntPay e aparece só nos relatórios como taxa de cashback DOM.
 */
export function domCashbackFixedCents(
  acquirer: string,
  channel: string,
  tag = 'GLOBAL',
) {
  return acquirer === 'DOM' && channel === 'ONLINE' ? domCashbackCents(tag) : 0;
}

export function getPlatformTaxaSource(
  listOrModuleTag: string,
  keySuffix: string,
): 'override' | 'global' | 'default' {
  if (!isEditablePlatformTaxaKey(keySuffix)) return 'default';
  if (isLegacyClientTaxaTag(listOrModuleTag))
    return getPlatformTaxaSource('GLOBAL', keySuffix);

  const canonical = canonicalPlatformTaxaTag(listOrModuleTag);
  const overrides = readOverridesRaw();

  const platformRow = overrides[canonical];
  if (
    platformRow &&
    Object.prototype.hasOwnProperty.call(platformRow, keySuffix)
  ) {
    return 'override';
  }

  if (canonical !== 'GLOBAL') {
    const globalRow = overrides['GLOBAL'];
    if (
      globalRow &&
      Object.prototype.hasOwnProperty.call(globalRow, keySuffix)
    ) {
      return 'global';
    }
  }

  return 'default';
}

export function defaultTaxaValue(key: PlataformaTaxaKey): number {
  return PLATFORM_TAXA_DEFAULTS[key];
}

/** Força recarga do cache na próxima leitura (use após deletar overrides direto no banco). */
export function invalidatePlatformTaxaCache(): void {
  lastCacheUpdate = 0;
}

/** Update only requested keys, preserving concurrent changes to other platforms. */
export async function patchPlatformOverrides(
  tag: string,
  patch: Record<string, number | null>,
): Promise<void> {
  const canonical = canonicalPlatformTaxaTag(tag);
  if (isLegacyClientTaxaTag(canonical))
    throw new Error(
      'Configure taxas por plataforma ou usuário em /admin/taxas',
    );
  if (Object.keys(patch).some((key) => !isEditablePlatformTaxaKey(key)))
    throw new Error(
      'Taxa legada: configure a política financeira em /admin/taxas',
    );
  if (isUserTaxaTag(canonical)) {
    const exists = await getPrisma().user.findUnique({
      where: { id: canonical.slice(5).toLowerCase() },
      select: { id: true },
    });
    if (!exists) throw new Error('Usuário não encontrado');
  }
  const operations = Object.entries(patch).map(([key, value]) =>
    value === null
      ? getPrisma().platformTaxaOverride.deleteMany({
          where: { tag: canonical, key },
        })
      : getPrisma().platformTaxaOverride.upsert({
          where: { tag_key: { tag: canonical, key } },
          create: { tag: canonical, key, value },
          update: { value },
        }),
  );
  await getPrisma().$transaction(operations);
  await initializePlatformTaxasCache();
}
