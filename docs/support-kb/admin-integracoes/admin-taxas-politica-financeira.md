---
id: admin-taxas-politica-financeira
titulo: Taxas, juros, taxa alvo, cashback DOM e saque (/admin/taxas)
persona: atendente-admin
visibilidade: interno
area: admin/taxas
palavras_chave:
  [
    taxas,
    política financeira,
    taxa alvo,
    targetFeePpm,
    cashback DOM,
    juros,
    repasse de juros,
    usar globais,
    personalizar,
    modo de taxas,
    SIMINTPAY_ONLY,
    ADDITIVE_ONLY,
    BOTH,
    saque mínimo,
    margem negativa,
  ]
fontes:
  - frontend/src/app/(dashboard)/admin/taxas/page.tsx
  - frontend/src/components/platforms/TaxaScopeToggle.tsx
  - frontend/src/components/platforms/CashbackDomSection.tsx
  - frontend/src/components/platforms/WithdrawalSection.tsx
  - frontend/src/components/platforms/FeeModeField.tsx
  - frontend/src/components/platforms/TargetFeeSection.tsx
  - backend/src/presentation/controllers/platforms.controller.ts
  - docs/business-rules.md
---

# Taxas e política financeira (admin)

**Objetivo**
Explicar a tela `/admin/taxas` ("Taxas e juros": "Configure taxas e juros SimIntPay, comparando custos internos das adquirentes.") e o que cada ajuste causa para o cliente.

**Pré-requisitos**

- Papel ADMIN ("Acesso exclusivo do administrador." para os demais).
- Só novas cobranças são afetadas; histórico, saldos e lançamentos não são recalculados.

## Passo a passo

1. Abra `/admin/taxas`. No topo escolha o escopo: "Padrão global" (tag `GLOBAL`), uma plataforma (por tag) ou um usuário (`USER:<id>`; texto "Configurando o usuário: ...").
2. Para plataforma/usuário, o alternador "Escopo das taxas" tem "Usar globais" e "Personalizar". Texto: "Esta conta usa as configurações globais." ou "Taxas, saque e cashback personalizados para esta conta."
   - "Usar globais" pede confirmação ("Isso remove todas as taxas personalizadas desta conta e volta a ...") e o botão "Aplicar globais". Remove overrides de saque, cashback, contratos por modalidade (taxas e juros) e taxa alvo. Não altera modo de taxa, taxas aditivas nem modalidades aceitas. Toast: "Configurações globais aplicadas" ("Somente novas cobranças usam esta versão.").
3. Seção "Cashback DOM": "Herdar do global" / ativo / desativado; campos "Custo fixo" e "Bônus em outras adquirentes". Toast "Cashback DOM salvo".
4. Seção "Saque": "Saque mínimo" (`SAQUE_MIN`) e "Extra sobre a maior taxa de saque" (`TAXA_SAQUE_EXTRA`); botão "Configurar taxas" (custos de saque por adquirente) e "Salvar saque". Toast "Condições de saque salvas".
5. Editor de política ("Taxas, juros e simulação"): "Modo de taxas" (Taxas do comprador / Taxas do vendedor / Taxas do comprador e vendedor), campo "Taxa alvo do vendedor, sem juros nem taxas do comprador (%)" (ou "Desativada"), taxas administrativas por modalidade (fixo e percentual adicionais sobre o valor original), "Desabilitar taxa alvo neste meio de pagamento", simulação, "Salvar no rascunho", "Aplicar taxas a todas", "Descartar".
6. Salve para aplicar: "Salve a configuração para aplicar estas taxas às novas cobranças. Plataformas herdam as taxas globais sem ativação adicional."
7. APIs: `GET/PATCH /platforms/:tag/financial-policy` (`tag=GLOBAL` para o padrão), `POST /platforms/:tag/financial-policy/simulation`.

## Resultado/estados

- **Taxa alvo**: quanto o vendedor paga no total das taxas SimIntPay (ex.: 10% do valor, sem juros). Valor global em `targetFeePpm` (milionésimos). Por plataforma: `null` herda o global, `-1` desliga, `>=0` substitui (0 = taxa alvo de 0%). Se a adquirente mais cara custar mais que o alvo, a SimIntPay absorve a diferença (margem negativa) e o vendedor paga exatamente o alvo.
- **Modo de taxas** (`feeMode`): `SIMINTPAY_ONLY` (vendedor paga adquirente + adicional SimIntPay; comprador paga base + juros repassados), `BOTH` (idem + taxas aditivas no comprador), `ADDITIVE_ONLY` (vendedor não paga; taxa alvo ignorada; SimIntPay paga adquirente e juros não repassados com as aditivas).
- Novas plataformas absorvem os custos por padrão (`absorbCustomerInterest=true`): comprador não paga juros, a menos que o dono configure repasse de 0% a 100% dos juros SimIntPay efetivos.
- Padrões: taxa de link 9% (`TAXA_LINK_PERCENT`), saque global R$ 3,50. Override com zero é válido; `null` remove override.
- Cashback DOM (global): padrão ativo e custo R$ 0,00 até o admin definir; custo é fixo em reais. Desativado: nada cobrado e cada transação enviada à DOM leva `cashback_disabled: true`.
- Política é versionada e auditada (`FinancialPolicyRevision`); crédito exige as 12 parcelas ativas.

## Regras e limites

- Custos da adquirente vêm da tabela sincronizada da DOM, nunca de constante; sem linha sincronizada o custo é zero.
- Sem política configurada para a modalidade, a cobrança é bloqueada antes do gateway.
- Dono da plataforma só altera o repasse de juros e a opção "sem juros"; custos internos e margem são exclusivos do admin. O cliente nunca vê custo da adquirente nem margem.
- Margem negativa é permitida e exibida com sinal; simulações mostram `negativeMargin` por parcela.
- Link avulso 1x e PIX não têm juros.
- Taxa alvo vale só para modos em que o vendedor paga taxas e exige tabela de custo da adquirente.

## Erros e mensagens comuns

- "Taxas da plataforma não configuradas para esta modalidade" (400) -> falta política -> admin configurar.
- "Falha ao carregar plataformas." -> botão "Tentar novamente".
- "Falha ao aplicar configurações globais" / "Falha ao salvar cashback DOM" / "Falha ao salvar saque" -> erro de API; repetir.
- 410 "Edite e simule as taxas em /admin/taxas" -> endpoints antigos de juros desativados após ativação da política.
- Conflito de versão ao salvar -> recarregar (escrita exige versão atual).
- `FEE_POLICY_UNAVAILABLE` (422 em integrações) -> política/modalidade sem configuração para saque/taxas -> admin conferir.

## Perguntas frequentes

1. **Mudei a taxa; as vendas antigas mudam?** Não, só novas cobranças.
2. **Cliente reclama de taxa diferente do combinado.** Verificar escopo (global, plataforma, usuário) e modo de taxa; precedência: plataforma, titular, GLOBAL, padrão.
3. **O que é taxa alvo 0?** Vendedor não paga taxa SimIntPay (SimIntPay absorve custo).
4. **Por que a margem ficou negativa?** Taxa alvo menor que o custo da adquirente; permitido.
5. **O dono vê o custo da DOM?** Não.
6. **Cashback DOM aparece para o cliente?** Não como taxa; é custo da SimIntPay.
7. **Como desfazer uma personalização?** "Usar globais" > "Aplicar globais".

## Quando escalar

- Pedido de taxa por cliente ou condição comercial especial, margem negativa recorrente, erro de salvamento, ou cobrança bloqueada por política ausente: admin master/engenharia.

## Lacunas/incertezas

- Valores percentuais exatos por adquirente variam e vêm da DOM; não citar números ao cliente.
