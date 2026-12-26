export const endpoints = {
  affiliates: {
    accounts: '/comissoes/contas',
    configuration: (product: 'plataformas' | 'ofertas', id: string) =>
      `/comissoes/${product}/${encodeURIComponent(id)}`,
    marginConfiguration: (product: 'plataformas' | 'ofertas', id: string) =>
      `/comissoes/margem/${product}/${encodeURIComponent(id)}`,
    receipts: '/comissoes/recebimentos',
    /** As próprias participações (percentuais e links) em plataforma ou oferta de outro dono. */
    mine: (product: 'plataformas' | 'ofertas', id: string) =>
      `/comissoes/minhas/${product}/${encodeURIComponent(id)}`,
  },
  pixels: {
    // Caminho neutro (sem "pixel"/"afiliado"): bloqueadores de anúncio barram esses termos.
    platform: (platformId: string) =>
      `/comissoes/rastreio/plataformas/${encodeURIComponent(platformId)}`,
    /** Rastreio do checkout da plataforma: configuração e entregas recentes. */
    checkout: (platformId: string) =>
      `/comissoes/rastreio/plataformas/${encodeURIComponent(platformId)}/checkout`,
    checkoutDeliveries: (platformId: string) =>
      `/comissoes/rastreio/plataformas/${encodeURIComponent(platformId)}/checkout/entregas`,
    offerDeliveries: (offerId: string) =>
      `/comissoes/rastreio/ofertas/${encodeURIComponent(offerId)}/checkout/entregas`,
    offer: (offerId: string) =>
      `/comissoes/rastreio/ofertas/${encodeURIComponent(offerId)}`,
    /** Papéis do usuário (afiliado/coprodutor) na plataforma ou oferta. */
    minePlatform: (platformId: string) =>
      `/comissoes/rastreio/meus/${encodeURIComponent(platformId)}`,
    /** Ofertas em que o usuário consta na lista ou no acordo próprio (id, nome e papéis). */
    mineOffers: '/comissoes/rastreio/meus/ofertas',
    mineOffer: (offerId: string) =>
      `/comissoes/rastreio/meus/ofertas/${encodeURIComponent(offerId)}`,
    /** Pessoas listadas no nível (dono/admin): estado do pixel de cada afiliado e coprodutor. */
    people: (product: 'plataformas' | 'ofertas', id: string) =>
      `/comissoes/rastreio/${product}/${encodeURIComponent(id)}/pessoas`,
    /** Pixel de uma pessoa do nível, por referência opaca (`personRef`) e papel. */
    person: (
      product: 'plataformas' | 'ofertas',
      id: string,
      ref: string,
      role: 'affiliate' | 'coproducer',
    ) =>
      `/comissoes/rastreio/${product}/${encodeURIComponent(id)}/pessoas/${encodeURIComponent(ref)}/${role === 'affiliate' ? 'indicacao' : 'parceria'}`,
    /** `indicacao` = afiliado, `parceria` = coprodutor. */
    selfPlatform: (platformId: string, role: 'affiliate' | 'coproducer') =>
      `/comissoes/rastreio/meus/${encodeURIComponent(platformId)}/${role === 'affiliate' ? 'indicacao' : 'parceria'}`,
    selfOffer: (offerId: string, role: 'affiliate' | 'coproducer') =>
      `/comissoes/rastreio/meus/ofertas/${encodeURIComponent(offerId)}/${role === 'affiliate' ? 'indicacao' : 'parceria'}`,
  },
  coproduction: {
    accounts: '/coproducao/contas',
    configuration: (product: string, id: string) =>
      `/coproducao/${encodeURIComponent(product)}/${encodeURIComponent(id)}`,
    participations: '/coproducao/participacoes',
    receipts: '/coproducao/recebimentos',
  },
  auth: {
    login: '/auth/login',
    refresh: '/auth/refresh',
    logout: '/auth/logout',
    me: '/auth/me',
    forgotPassword: '/auth/forgot-password',
    resetPassword: '/auth/reset-password',
  },
  leads: {
    create: '/leads',
  },
  afiliados: {
    me: '/afiliados/me',
  },
  transacoes: {
    list: '/transacoes',
    detail: (id: string) => `/transacoes/${id}`,
    refund: (id: string) => `/transacoes/${id}/estorno`,
  },
  saque: {
    list: '/saques',
    create: '/saques',
    checkPending: '/saques/verificar-pendente',
    summary: '/saques/resumo',
    /** GET com Bearer: stream do arquivo (dono ou admin). */
    comprovante: (id: string) =>
      `/saques/${encodeURIComponent(id)}/comprovante`,
  },
  transferencias: {
    create: '/transferencias',
    recipient: '/transferencias/destinatario',
  },
  extrato: {
    list: '/extrato',
  },
  vouchers: {
    list: '/vouchers',
    create: '/vouchers',
    update: (id: string) => `/vouchers/${encodeURIComponent(id)}`,
    remove: (id: string) => `/vouchers/${encodeURIComponent(id)}`,
    usages: (id: string) => `/vouchers/${encodeURIComponent(id)}/usages`,
  },
  ofertas: {
    list: '/ofertas',
    create: '/ofertas',
    detail: (id: string) => `/ofertas/${encodeURIComponent(id)}`,
    update: (id: string) => `/ofertas/${encodeURIComponent(id)}`,
    deactivate: (id: string) => `/ofertas/${encodeURIComponent(id)}`,
    publicByCode: (code: string) =>
      `/ofertas/public/${encodeURIComponent(code)}`,
    subscribers: '/ofertas/assinantes',
    pauseSubscriber: (id: string) =>
      `/ofertas/assinantes/${encodeURIComponent(id)}/pause`,
    resumeSubscriber: (id: string) =>
      `/ofertas/assinantes/${encodeURIComponent(id)}/resume`,
    costs: (id: string) => `/ofertas/${encodeURIComponent(id)}/custos`,
  },
  produtos: {
    list: '/produtos',
    create: '/produtos',
    detail: (id: string) => `/produtos/${encodeURIComponent(id)}`,
    update: (id: string) => `/produtos/${encodeURIComponent(id)}`,
    deactivate: (id: string) => `/produtos/${encodeURIComponent(id)}`,
    files: (id: string) => `/produtos/${encodeURIComponent(id)}/arquivos`,
    file: (id: string, fileId: string) =>
      `/produtos/${encodeURIComponent(id)}/arquivos/${encodeURIComponent(fileId)}`,
    image: (id: string) => `/produtos/${encodeURIComponent(id)}/imagem`,
    publicImage: (code: string, productId: string) =>
      `/ofertas/public/${encodeURIComponent(code)}/produtos/${encodeURIComponent(productId)}/imagem`,
  },
  relatorios: {
    dashboard: '/relatorios/dashboard',
    dashboardRenovada: '/admin/plataformas/renovada/dashboard',
    dashboardRevalida: '/admin/plataformas/revalida/dashboard',
    dashboardCliente: '/admin/plataformas/cliente/dashboard',
    consolidado: '/admin/relatorios/consolidado',
    taxaSaque: '/admin/relatorios/taxa-saque',
    lucroSaque: '/admin/relatorios/lucro-saque',
    totalRepasse: '/admin/relatorios/total-repasse',
    transacoesPorStatus: '/admin/relatorios/transacoes-por-status',
    transacoesPorMetodo: '/admin/relatorios/transacoes-por-metodo',
    quantidadeUsuariosExternos:
      '/admin/relatorios/quantidade-usuarios-externos',
    mensal: '/admin/relatorios/mensal',
    atlasConsolidado: '/admin/relatorios/atlas-consolidado',
    plataformaConsolidado: '/admin/relatorios/plataforma-consolidado',
  },
  revalida: {
    sales: '/dashboard/revalida/sales',
    withdrawals: '/dashboard/revalida/withdrawals',
    summary: '/dashboard/revalida/summary',
    setup: '/dashboard/revalida/setup',
  },
  configuracoes: {
    perfil: '/configuracoes/perfil',
    documento: '/configuracoes/documento',
    senha: '/configuracoes/senha',
    taxas: '/configuracoes/taxas',
    email: '/configuracoes/email',
    cashback: '/configuracoes/cashback',
  },
  maquinetas: {
    list: '/maquinetas',
    sync: '/admin/sync/maquinetas',
    serials: (tag: string) =>
      `/platforms/${encodeURIComponent(tag)}/finance/machines/serials`,
    registry: {
      list: '/admin/maquinetas/registro',
      assign: (id: string) =>
        `/admin/maquinetas/registro/${encodeURIComponent(id)}/atribuir`,
      release: (id: string) =>
        `/admin/maquinetas/registro/${encodeURIComponent(id)}/liberar`,
      retire: (id: string) =>
        `/admin/maquinetas/registro/${encodeURIComponent(id)}/aposentar`,
      events: (id: string) =>
        `/admin/maquinetas/registro/${encodeURIComponent(id)}/eventos`,
    },
  },
  admin: {
    leads: {
      list: '/admin/leads',
      approve: (id: string) => `/admin/leads/${id}/approve`,
      reject: (id: string) => `/admin/leads/${id}/reject`,
      deleteMany: '/admin/leads',
    },
    users: {
      list: '/admin/users',
    },
    saques: {
      list: '/admin/saques',
      approve: (id: string) => `/admin/saques/${id}/aprovar`,
      reject: (id: string) => `/admin/saques/${id}/rejeitar`,
      updateReceipt: (id: string) => `/admin/saques/${id}/comprovante`,
      toggleVisibilidade: (id: string) => `/admin/saques/${id}/visibilidade`,
    },
    acquirerWithdrawals: {
      list: '/admin/acquirer-withdrawals',
      create: '/admin/acquirer-withdrawals',
      update: (id: string) =>
        `/admin/acquirer-withdrawals/${encodeURIComponent(id)}`,
      remove: (id: string) =>
        `/admin/acquirer-withdrawals/${encodeURIComponent(id)}`,
    },
    transacoesDom: '/admin/transacoes-dom',
    maquinetas: '/admin/maquinetas',
    criarConta: '/admin/criar-conta',
    cobrancas: {
      clientes: '/admin/cobrancas/clientes',
      excluirCliente: (id: string) => `/admin/cobrancas/clientes/${id}`,
      creditar: '/admin/cobrancas/creditar',
      debitar: '/admin/cobrancas/debitar',
      gerar: '/admin/cobrancas/gerar',
      historico: '/admin/cobrancas',
      minhas: '/admin/cobrancas/minhas',
      status: (id: string) => `/admin/cobrancas/${id}/status`,
    },
    plataformas: {
      list: '/admin/plataformas',
      transacoes: (tag: string) => `/admin/plataformas/${tag}/transacoes`,
      dashboard: (tag: string) => `/admin/plataformas/${tag}/dashboard`,
      saques: (tag: string) => `/admin/plataformas/${tag}/saques`,
      distribuicaoMetodo: (tag: string) =>
        `/admin/plataformas/${tag}/distribuicao-metodo`,
      atlasBreakdown: '/admin/plataformas/atlas/breakdown',
      /** Taxas por plataforma (equivalente às variáveis `{TAG}_*` do .env). */
      taxasList: '/admin/plataformas/taxas',
      taxasUpdate: (tag: string) =>
        `/admin/plataformas/taxas/${encodeURIComponent(tag)}`,
      taxasByTag: (tag: string) =>
        `/admin/plataformas/taxas/${encodeURIComponent(tag)}`,
      simintpayClientes: '/admin/plataformas/simintpay-clientes',
    },
    usuarios: {
      list: '/admin/usuarios',
      export: '/admin/usuarios/export',
      scan: '/admin/usuarios/scan',
      update: (id: string) => `/admin/usuarios/${id}`,
      delete: (id: string) => `/admin/usuarios/${id}`,
      reativar: (id: string) => `/admin/usuarios/${id}/reativar`,
      permanente: (id: string) => `/admin/usuarios/${id}/permanente`,
      acessarComo: (userId: string) => `/admin/usuarios/${userId}/acessar-como`,
      marcarEmpresa: (userId: string) =>
        `/admin/usuarios/${userId}/marcar-empresa`,
    },
    clientes: {
      list: '/admin/clientes',
    },
    areaflix: {
      orders: '/admin/areaflix/orders',
    },
  },
  internalStats: {
    sellerStats: (tag: string) => `/admin/plataformas/${tag}/seller-stats`,
    sellersAtivos: (tag: string) => `/admin/plataformas/${tag}/sellers-ativos`,
    saldosResumo: `/admin/plataformas/saldos-resumo`,
  },
} as const;
