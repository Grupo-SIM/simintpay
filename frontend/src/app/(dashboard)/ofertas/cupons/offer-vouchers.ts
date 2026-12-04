export const OFFER_VOUCHERS_QUERY_KEY = 'cliente-ofertas-cupons';

export type VoucherDiscountType = 'PERCENTAGE' | 'FIXED';

export type OfferVoucher = {
  id: string;
  code: string;
  description: string | null;
  discountType: VoucherDiscountType;
  /** Percentual (0-100) ou reais, conforme `discountType`. */
  discountValue: number;
  maxUsage: number | null;
  maxDiscountValue: number | null;
  validFrom: string | null;
  validUntil: string | null;
  minOrderValue: number | null;
  /** Ids de ofertas; vazio vale para todas. */
  applicablePlans: string[];
  /** Códigos de ofertas; vazio vale para todas. */
  allowedLinkCodes: string[];
  isActive: boolean;
  usageCount: number;
  createdAt: string;
};

export type OfferVoucherUsage = {
  id: string;
  customerEmail: string;
  originalAmount: number;
  discountAmount: number;
  finalAmount: number;
  createdAt: string;
};

export type VoucherStatus =
  'ACTIVE' | 'INACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'EXHAUSTED';

/** Rótulos dos enums do backend; o valor bruto só aparece como fallback. */
export const discountTypeLabels: Record<VoucherDiscountType, string> = {
  PERCENTAGE: 'Percentual',
  FIXED: 'Valor fixo',
};

export const voucherStatusLabels: Record<VoucherStatus, string> = {
  ACTIVE: 'Ativo',
  INACTIVE: 'Desativado',
  SCHEDULED: 'Agendado',
  EXPIRED: 'Expirado',
  EXHAUSTED: 'Esgotado',
};

export const enumLabel = <T extends string>(
  labels: Record<T, string>,
  value: string,
): string => (labels as Record<string, string>)[value] ?? value;

export function voucherStatus(
  voucher: Pick<
    OfferVoucher,
    'isActive' | 'validFrom' | 'validUntil' | 'maxUsage' | 'usageCount'
  >,
  now = new Date(),
): VoucherStatus {
  if (!voucher.isActive) return 'INACTIVE';
  if (voucher.validUntil && now > new Date(voucher.validUntil))
    return 'EXPIRED';
  if (voucher.maxUsage != null && voucher.usageCount >= voucher.maxUsage)
    return 'EXHAUSTED';
  if (voucher.validFrom && now < new Date(voucher.validFrom))
    return 'SCHEDULED';
  return 'ACTIVE';
}

export type VoucherForm = {
  code: string;
  description: string;
  discountType: VoucherDiscountType;
  discountValue: string;
  maxUsage: string;
  maxDiscountValue: string;
  minOrderValue: string;
  validFrom: Date | null;
  validUntil: Date | null;
  /** Códigos das ofertas; vazio = todas as ofertas do vendedor. */
  offerCodes: string[];
};

export const emptyVoucherForm: VoucherForm = {
  code: '',
  description: '',
  discountType: 'PERCENTAGE',
  discountValue: '',
  maxUsage: '',
  maxDiscountValue: '',
  minOrderValue: '',
  validFrom: null,
  validUntil: null,
  offerCodes: [],
};

const num = (text: string): number | null => {
  const clean = text.trim().replace(',', '.');
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : NaN;
};

const text = (n: number | null) =>
  n == null ? '' : String(n).replace('.', ',');

export function voucherToForm(voucher: OfferVoucher): VoucherForm {
  return {
    code: voucher.code,
    description: voucher.description ?? '',
    discountType: voucher.discountType,
    discountValue: text(voucher.discountValue),
    maxUsage: text(voucher.maxUsage),
    maxDiscountValue: text(voucher.maxDiscountValue),
    minOrderValue: text(voucher.minOrderValue),
    validFrom: voucher.validFrom ? new Date(voucher.validFrom) : null,
    validUntil: voucher.validUntil ? new Date(voucher.validUntil) : null,
    offerCodes: voucher.allowedLinkCodes,
  };
}

/** Mensagem do primeiro erro do formulário, ou null quando está válido. */
export function validateVoucherForm(
  form: VoucherForm,
  editing: boolean,
): string | null {
  if (!editing && !form.code.trim()) return 'Informe o código do cupom.';
  const value = num(form.discountValue);
  if (value == null || Number.isNaN(value) || value <= 0)
    return 'Informe um desconto maior que zero.';
  if (form.discountType === 'PERCENTAGE' && value > 100)
    return 'O desconto percentual não pode passar de 100%.';
  for (const [raw, min, label] of [
    [form.maxUsage, 1, 'O limite de usos'],
    [form.maxDiscountValue, 0, 'O desconto máximo'],
    [form.minOrderValue, 0, 'O valor mínimo do pedido'],
  ] as const) {
    const n = num(raw);
    if (n != null && (Number.isNaN(n) || n < min))
      return `${label} é inválido.`;
  }
  const maxUsage = num(form.maxUsage);
  if (maxUsage != null && !Number.isInteger(maxUsage))
    return 'O limite de usos deve ser um número inteiro.';
  if (form.validFrom && form.validUntil && form.validUntil < form.validFrom)
    return 'O fim da validade não pode ser anterior ao início.';
  return null;
}

const endOfDay = (date: Date) =>
  new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    23,
    59,
    59,
    999,
  );

/**
 * Corpo de criação/edição. Na edição, campos vazios viram `null` para limpar o valor salvo;
 * na criação são omitidos. `allowedChannels: []` não restringe o canal (o backend só usa o
 * canal em ofertas de plataforma) e o padrão do backend (`PAGATG`) bloquearia as demais.
 */
export function formToPayload(form: VoucherForm, editing: boolean) {
  const optional = <T>(value: T | null): T | null | undefined =>
    value == null ? (editing ? null : undefined) : value;
  const body = {
    description: form.description.trim() || (editing ? '' : undefined),
    discountType: form.discountType,
    discountValue: num(form.discountValue) ?? 0,
    maxUsage: optional(num(form.maxUsage)),
    maxDiscountValue: optional(num(form.maxDiscountValue)),
    minOrderValue: optional(num(form.minOrderValue)),
    validFrom: optional(form.validFrom ? form.validFrom.toISOString() : null),
    validUntil: optional(
      form.validUntil ? endOfDay(form.validUntil).toISOString() : null,
    ),
    allowedLinkCodes: form.offerCodes,
    applicablePlans: [] as string[],
    allowedChannels: [] as string[],
  };
  return editing ? body : { ...body, code: form.code.trim().toUpperCase() };
}

export function discountLabel(
  voucher: Pick<OfferVoucher, 'discountType' | 'discountValue'>,
  formatMoney: (value: number) => string,
): string {
  return voucher.discountType === 'PERCENTAGE'
    ? `${String(voucher.discountValue).replace('.', ',')}%`
    : formatMoney(voucher.discountValue);
}
