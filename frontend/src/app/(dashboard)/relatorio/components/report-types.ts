export type ReportPlatform = {
  id: string;
  tag: string;
  name: string;
  isActive: boolean;
};
export type ReportPage<T> = {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
};
/** Custos do vendedor nas vendas aprovadas (centavos). */
export type SaleCostsSummary = {
  costsCents: number;
  salesWithCosts: number;
  byName: { name: string; amountCents: number; salesCount: number }[];
};

export type ReportSummary = {
  unit: 'cents';
  participationOnly?: boolean;
  coproducao?: {
    count: number;
    creditedCents: number;
    lockedCents: number;
    reversedCents: number;
    /** Credited allocations only, bucketed by `YYYY-MM-DD HH` in America/Sao_Paulo. */
    creditedCount: number;
    hourly: { bucket: string; count: number; creditedCents: number }[];
  };
  /** Comissões próprias como afiliado em vendas de terceiros; já integram a carteira. */
  afiliacao?: {
    count: number;
    creditedCents: number;
    lockedCents: number;
    reversedCents: number;
  };
  /** Comissões pagas a afiliados nas vendas do dono; já descontadas do líquido. */
  afiliados?: { count: number; commissionCents: number };
  platformsCount: number;
  summary: {
    saleCosts?: SaleCostsSummary;
    salesCount: number;
    grossCents: number;
    feesCents: number;
    netCents: number;
    maquinetaCount?: number;
    maquinetaGrossCents?: number;
    refundsCents: number;
    refundsCount: number;
    withdrawalsCents: number;
    pendingWithdrawalsCents: number;
    withdrawalFeesCents?: number;
    customersCount?: number;
    interestCents?: number | null;
    missingInterestSnapshots?: number;
    refundedCents?: number;
    refundedCount?: number;
    chargebacksCents?: number;
    chargebacksCount?: number;
    pendingSalesCents?: number;
    pendingSalesCount?: number;
    failedSalesCents?: number;
    failedSalesCount?: number;
    missingNetSnapshots: number;
    historicalAttributionComplete: boolean;
  };
};
export type ReportSeries = {
  unit: 'cents';
  data: {
    key: string;
    count: number;
    grossCents: number;
    netCents: number;
    feesCents?: number;
    interestCents?: number | null;
  }[];
};
export type ReportTransaction = {
  id: string;
  platformTag: string;
  createdAt: string;
  description?: string | null;
  customerName?: string | null;
  status: string;
  paymentMethod: string;
  grossCents: number;
  feesCents: number;
  netCents: number | null;
};
export const reportMoney = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const reportStatus: Record<string, string> = {
  DRAFT: 'Rascunho',
  PENDING: 'Pendente',
  COMPLETED: 'Aprovada',
  FAILED: 'Falhou',
  REFUNDED: 'Estornada',
  EXPIRED: 'Expirada',
  IN_MEDIATION: 'Em mediação',
  CHARGEBACK: 'Contestada',
  PENDING_REFUND: 'Estorno pendente',
};
export const reportMethod: Record<string, string> = {
  PIX: 'PIX',
  CREDIT_CARD: 'Crédito',
  DEBIT_CARD: 'Débito',
  BOLETO: 'Boleto',
};
