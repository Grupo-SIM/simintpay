---
id: glossario
titulo: Glossário de termos do domínio SimIntPay
persona: todos
visibilidade: interno
area: geral
palavras_chave:
  [
    glossário,
    plataforma,
    dono,
    carteira,
    adquirente,
    DOM,
    snapshot,
    taxa alvo,
    coprodução,
    mediação,
    tag,
    ledger,
    centavos,
    idempotência,
    webhook,
    INBOUND_TOKEN,
    escopo,
    líquido,
    bruto,
    MDR,
    cashback,
    offer,
    oferta,
    lead,
    admin master,
  ]
fontes:
  - docs/business-rules.md
  - docs/coproduction.md
  - docs/afiliados.md
  - docs/transaction-platform-tag.md
  - docs/guides/delivery-canonical-integration.md
---

# Glossário

Definições curtas e em linguagem simples. Cada termo é independente.

- **Plataforma**: produto/loja cadastrado na SimIntPay (ex.: um app que vende com a SimIntPay). Só existe depois de cadastro explícito e sempre tem um dono. Identificada por uma **tag** (ex.: `ZERO-GRAU`).
- **Tag**: código em maiúsculas da plataforma. `GLOBAL`, `SIMINTPAY` e `CLIENT:<email>` são reservados (contextos financeiros, não plataformas). `USER:<id>` identifica configuração por usuário.
- **Dono (owner)**: conta cliente ativa que possui a plataforma. Uma pessoa pode ter várias plataformas. A administração SimIntPay não é dona.
- **Cliente / conta cliente**: usuário aprovado que vende ou integra. Nasce de um **lead** aprovado ou criado pelo admin.
- **Lead**: pedido de cadastro pendente de aprovação (`Pendente`, `Aprovado`, `Rejeitado`).
- **Admin / admin master**: perfis internos. Algumas ações (inativar, excluir, acessar como) exigem admin master.
- **Carteira**: saldo do **usuário** (não da plataforma). Plataformas do mesmo dono compartilham a carteira. Tem saldo e saldo bloqueado.
- **Saldo disponível**: saldo menos saldo bloqueado (nunca negativo na exibição).
- **Saldo bloqueado / reserva**: valor reservado (saque pendente, mediação).
- **Saldo atribuído**: projeção do que veio das vendas de uma plataforma; não é o valor sacável.
- **Adquirente**: empresa que processa o pagamento. Hoje a principal é a **DOM**; existe também Frendz (PIX, plataformas genéricas).
- **DOM**: adquirente usada pela SimIntPay; fornece custos (MDR e juros), PIX, cartão, boleto, POS.
- **MDR**: taxa percentual cobrada pela adquirente sobre a venda.
- **Cashback DOM**: custo fixo em reais da SimIntPay para benefício ao comprador na DOM; configurável em `/admin/taxas`.
- **Taxa SimIntPay / custos e juros SimIntPay**: o que o vendedor paga à SimIntPay (cobre o custo da adquirente).
- **Taxa alvo**: total que o vendedor paga de taxas SimIntPay (ex.: 10%), com a margem calculada automaticamente. Pode ser global, por plataforma, ou desligada.
- **Modo de taxas**: `SIMINTPAY_ONLY`, `BOTH` ou `ADDITIVE_ONLY` (quem paga o quê: vendedor, comprador).
- **Taxas aditivas**: taxas extras (ex.: Sim Delivery) somadas ao total do comprador; são receita da SimIntPay.
- **Juros ao comprador / repasse**: parte dos juros que o dono repassa ao comprador (0% a 100%). Padrão: o dono absorve.
- **Bruto / líquido**: bruto é o valor da venda; líquido é o que o vendedor recebe após taxas.
- **Snapshot**: retrato congelado dos valores e regras no momento da cobrança. Recorrências, estornos e liquidação usam o snapshot, não a configuração atual.
- **Política financeira**: configuração versionada de taxas e juros (auditável).
- **Transação / ledger**: registro local de cada cobrança (`Transaction`) e lançamentos de saldo (`BalanceLog`).
- **Status de transação**: `DRAFT`, `PENDING`, `COMPLETED`, `FAILED`, `REFUNDED`, `EXPIRED`, `IN_MEDIATION`, `CHARGEBACK`, `PENDING_REFUND`.
- **Mediação**: disputa em andamento; o valor da participação fica bloqueado (`LOCKED`) até a resolução.
- **Chargeback**: contestação do titular do cartão; o valor é revertido.
- **Estorno**: devolução total ou parcial ao comprador; reverte líquido e participações proporcionalmente.
- **Coprodução**: divisão do líquido de um produto entre o dono e coprodutores por percentual fixo, em toda venda.
- **Afiliado**: pessoa que indica vendas (código `aff`) e recebe comissão sobre o líquido, sai da parte do dono.
- **Participações**: botão/tela que reúne coprodução e afiliados.
- **Oferta (Offer)**: produto vendável (avulso ou recorrente) com checkout, bumps, upsell e downsell.
- **Order bump / upsell / downsell**: ofertas adicionais no checkout / pós-compra / alternativa se o upsell for recusado.
- **Voucher/cupom**: desconto aplicado a ofertas conforme regras.
- **INBOUND_TOKEN**: token da plataforma para chamar as APIs de integração (header `x-access-token`). Secreto.
- **INBOUND_OPERATIONS (escopos)**: lista de operações permitidas ao token (ex.: `payments:create`).
- **WEBHOOK_SECRET / WEBHOOK_URL**: segredo de assinatura e URL de destino dos webhooks. Secretos/sensíveis.
- **Webhook**: aviso automático de evento (venda aprovada, estorno, etc.) enviado/recebido via HTTP.
- **Idempotência / `idempotencyKey`**: chave que impede cobrança ou saque duplicado ao repetir uma chamada.
- **Centavos**: unidade monetária das APIs novas (R$ 10,00 = 1000).
- **Sim Delivery**: sistema de delivery integrado; cada empresa tem plataforma própria e credencial delegada.
- **Credencial delegada**: token de uma empresa do Delivery, restrito aos próprios dados.
- **Maquineta / POS**: canal físico de venda (terminal); é origem, não plataforma.
- **Conciliação / reconciliação**: conferência entre status na adquirente e no sistema.
- **Web Push**: aviso "Venda aprovada" no navegador (opt-in; sem dados pessoais do comprador).
- **Conta avulsa**: conta criada diretamente pelo admin, sem plataforma.
- **Tenant (TENANT)**: marcador legado `[TENANT:x]` na descrição que originou a tag da plataforma.
- **Grupo SIM**: conta cliente separada que possui Atlas e Áreaflix.
