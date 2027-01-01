export type AffiliateProduct = 'plataformas' | 'ofertas';

/** Percentuais trafegam em basis points (2550 = 25,50%); null usa o global. */
export type Affiliate = {
  email: string;
  name?: string;
  code?: string;
  percentageBps: number | null;
};

export type InheritedAffiliate = {
  name: string;
  code: string;
  percentageBps: number;
};

export type AffiliateAgreement = {
  version: number;
  defaultPercentageBps: number | null;
  /** Plataforma: boolean. Oferta: null = usar a da plataforma. */
  commissionOnRenewals: boolean | null;
  /** Código padrão do dono: sem comissão, serve para vencer o último clique nos anúncios dele. */
  ownerCode?: string | null;
  linkBaseUrls?: string[];
  affiliates: Affiliate[];
  inherited?: {
    defaultPercentageBps: number | null;
    commissionOnRenewals: boolean;
    affiliates: InheritedAffiliate[];
  };
};

export type AffiliateDraftRow = {
  id: string;
  email: string;
  name?: string;
  code?: string;
  /** Texto mascarado; vazio usa o percentual global. */
  percentage: string;
};

export type AffiliateDraft = {
  rows: AffiliateDraftRow[];
  defaultPercentage: string;
  /** 'platform' só existe na oferta (null no fio). */
  renewals: 'all' | 'first' | 'platform';
  linkBaseUrls: string[];
};

export type AffiliateSaveInput = {
  defaultPercentageBps: number | null;
  commissionOnRenewals: boolean | null;
  linkBaseUrls?: string[];
  affiliates: { email: string; percentageBps: number | null }[];
};

export type AffiliateReceipts = {
  data: {
    transactionId: string;
    amountCents: number;
    state: 'AVAILABLE' | 'LOCKED' | 'REVERSED';
    createdAt: string;
    originName: string | null;
    isRenewal?: boolean;
  }[];
  summary: {
    creditedCents: number;
    lockedCents: number;
    reversedCents: number;
  };
  /** Vínculos do afiliado (código e link prontos), quando o backend os envia. */
  affiliations?: {
    code: string;
    platformName?: string | null;
    linkBaseUrls?: string[];
  }[];
  total: number;
  /** Sem filtros: o usuário já tem alguma comissão de afiliado. */
  hasAffiliation?: boolean;
  page: number;
  pageSize: number;
};

/** As participações do próprio usuário; percentuais em basis points, null sem aquele papel. */
export type MyParticipation = {
  code: string | null;
  linkBaseUrls: string[];
  shares: {
    product: AffiliateProduct;
    id: string;
    name: string;
    offerCode: string | null;
    /** Código para os links deste escopo; ausente em respostas antigas. */
    affiliateCode?: string | null;
    coproducerBps: number | null;
    affiliateBps: number | null;
    marginCoproducerBps: number | null;
    marginAffiliateBps: number | null;
    paidOnOwnLink: 'affiliate' | 'coproducer' | null;
  }[];
};
