---
id: taxas-juros-politica-financeira
titulo: Taxas, juros, taxa alvo e simulação na sua plataforma (repasse de juros ao comprador)
persona: vendedor
area: financeiro
palavras_chave:
  - taxa alvo
  - quanto pago de taxa por venda
  - repassar juros ao comprador
  - parcelamento sem juros
  - oferecer parcelamento sem juros
  - simulação de taxas
  - simular venda
  - lucro bruto
  - taxa efetiva
  - cliente paga
  - vendedor recebe
  - taxas por parcela
  - custos SimIntPay
  - juros SimIntPay
  - taxas aditivas
  - absorver juros
fontes:
  - frontend/src/components/platforms/FinancialPolicyEditor.tsx
  - frontend/src/components/platforms/FinancialPolicyDraft.tsx
  - frontend/src/components/platforms/FinancialSimulationCard.tsx
  - frontend/src/components/platforms/FinancialContractModal.tsx
  - frontend/src/components/platforms/FinancialBulkInterestField.tsx
  - frontend/src/components/platforms/WithdrawalFeeCard.tsx
  - frontend/src/app/(dashboard)/plataformas/page.tsx
  - backend/src/modules/financial-policy
  - backend/src/modules/platform-taxas/platform-taxas.store.ts
  - docs/business-rules.md
---

# Taxas, juros, taxa alvo e simulação

## Objetivo

Entender quanto você paga de taxa, quanto o comprador paga, e como escolher quanto dos juros do parcelamento repassar ao comprador, usando a simulação da sua plataforma.

## Pré-requisitos

- Ser dono de uma plataforma cadastrada (menu **Plataformas**, rota `/plataformas`). Afiliados e coprodutores veem a tela em modo somente leitura ("Afiliação, somente leitura. Você vê apenas as suas comissões." / "Coprodução de X%, somente leitura.").

## Passo a passo

1. Menu lateral, **Plataformas**; selecione a plataforma.
2. Abra a seção **Taxas, juros e simulação**.
3. Escolha **Maquineta**: **Não (online)** ou **Sim** (venda física).
4. Informe **Valor de simulação** (valor da venda) para recalcular as simulações.
5. Veja um cartão por modalidade (Pix, boleto, débito, etc.) e **Cartão de crédito** com **Crédito 1x até 12x**. Cada cartão mostra **Cliente paga**, **Lucro bruto** e **Taxa efetiva**; o detalhamento mostra **Valor base**, **Juros do cliente**, **Custos SimIntPay**, **Vendedor recebe**.
6. Para repassar juros em uma parcela use o campo **Repassar juros (%)** do cartão. Para todas as parcelas use **Repassar juros em todas as parcelas (%)**.
7. Atalho: botão **Oferecer parcelamento sem juros** (você absorve os juros) ou **Repassar juros do parcelamento** (volta a repassar 100%).
8. Veja o cartão **Saque** com **Taxa de saque (R$)**, **Taxa de saque (%)** e **Saque mínimo (R$)**.
9. Clique em **Salvar** (aparece "Configuração salva: Somente novas cobranças usam esta versão.") ou **Descartar** ("Alterações descartadas").

## Resultado/estados

- **Cliente paga**: total que o comprador paga (valor base mais juros repassados).
- **Vendedor recebe**: líquido para você (valor pago pelo comprador menos custos SimIntPay).
- **Lucro bruto**: no painel do dono, o resultado bruto da simulação.
- **Taxa efetiva**: percentual total efetivo sobre a venda.
- Aviso "Simulação do rascunho ainda não salvo." enquanto houver alterações não salvas.
- Modalidades desmarcadas ("Aceitar <modalidade>") são recusadas na plataforma (quando o recurso está disponível).

## Regras e limites

- **O que é taxa alvo**: valor total de taxas que o vendedor paga (por exemplo 10% do valor da compra, sem juros), com a margem SimIntPay calculada automaticamente. Pode ser global ou por plataforma; só o administrador define. Se o custo da adquirente já passar do alvo, o vendedor paga exatamente o alvo e a SimIntPay absorve a diferença. A taxa alvo vale quando o vendedor paga taxas e não vale no modo "somente aditivas".
- **O que o dono controla**: apenas a proporção dos juros SimIntPay repassada ao comprador (0% a 100%) e a opção "sem juros". Custos internos e margem são exclusivos do administrador.
- **Repasse zero ou "sem juros"** elimina apenas o juro cobrado do comprador; custos e juros SimIntPay continuam descontados do seu líquido. Repasse de juros em 1 parcela e Pix é sempre zero.
- Padrão para novas plataformas: absorver os custos (repasse 0%).
- Juros incidem sobre o valor original; o valor informado no checkout das plataformas cadastradas já é o total final do comprador, sem juros extras implícitos.
- Custos e juros da SimIntPay são percentuais/fixos por modalidade, canal (online/maquineta) e parcela; para crédito existem as 12 parcelas.
- Nenhum custo da adquirente (MDR, margem interna) é exibido ao dono: ele vê custos e juros SimIntPay.
- **Taxas aditivas** (modo Sim Delivery): total somado ao que o comprador paga; não saem do vendedor.
- **Simulação**: é uma estimativa do cálculo, não a liquidação do gateway. Margem negativa é possível para a SimIntPay quando o custo supera a taxa alvo.
- **Valor mínimo de oferta**: não é fixo; é o menor valor à vista em que o líquido do vendedor é positivo, arredondado para reais inteiros.
- **Saque**: a taxa fixa efetiva é o maior custo de saque entre as adquirentes ativas somado ao extra configurado; saque mínimo vem da configuração (padrão do sistema R$ 100,00).
- Alterações valem só para novas cobranças; cobranças e assinaturas já criadas mantêm a versão antiga. Saldos e lançamentos não são recalculados.
- Só admin e dono alteram; a escrita exige a versão atual da configuração (se outra pessoa salvou antes, recarregue).

## Erros e mensagens comuns

| Mensagem                                                                                           | Causa                                                    | Solução                      |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ---------------------------- |
| "Falha ao carregar configuração." (botão "Tentar novamente")                                       | Erro ao buscar a política.                               | Clicar em Tentar novamente.  |
| "Simulação indisponível: taxas desta modalidade e canal não cadastradas."                          | Admin ainda não configurou taxas dessa modalidade/canal. | Escalar para o admin.        |
| "Confira valor original e campos financeiros. Resultados anteriores mantidos até corrigir campos." | Campo inválido.                                          | Corrigir o valor digitado.   |
| "Não foi possível salvar"                                                                          | Falha ao salvar (por exemplo versão desatualizada).      | Recarregar e salvar de novo. |
| "Falha ao carregar adquirentes." / "Nenhuma adquirente cadastrada."                                | Visão do admin sem adquirentes.                          | Escalar.                     |
| Cobrança bloqueada: sem política da modalidade                                                     | Plataforma sem taxas configuradas para a modalidade.     | Admin precisa configurar.    |

## Perguntas frequentes

**P: Como ofereço parcelamento sem juros ao comprador?**
R: Em Plataformas > Taxas, juros e simulação > Cartão de crédito, clique em "Oferecer parcelamento sem juros" e Salve. Os juros passam a ser descontados do seu líquido.

**P: Quem paga os juros do parcelamento?**
R: Por padrão a plataforma absorve. Você pode repassar de 0% a 100% dos juros SimIntPay ao comprador pelo campo "Repassar juros (%)".

**P: Quanto vou receber em uma venda de R$ 100 no crédito em 6x?**
R: Digite 100 em "Valor de simulação" e veja o cartão "Crédito 6x": "Cliente paga", "Vendedor recebe" e "Taxa efetiva".

**P: O que é taxa alvo?**
R: A taxa total combinada que você paga por venda (ex.: 10%). É definida pelo administrador; você não altera.

**P: Por que não consigo editar as taxas?**
R: Custos e margem só o admin edita. O dono edita apenas o repasse de juros ao comprador.

**P: Se eu mudar o repasse de juros, as vendas antigas mudam?**
R: Não. Só valem para novas cobranças.

**P: A simulação garante o valor que vou receber?**
R: É uma estimativa; o líquido final fica registrado na venda.

## Quando escalar para humano

- Pedido de taxa menor, taxa alvo ou taxas personalizadas.
- Modalidade sem taxa cadastrada (cobrança bloqueada).
- Divergência entre simulação e líquido da venda.
- Dúvida sobre taxas aditivas ou cashback.

## Lacunas/incertezas

- Valores efetivos de taxa por modalidade variam por conta; nunca citar valores fixos sem consultar a simulação.
- Taxa alvo e taxas aditivas não são editáveis pelo dono; o texto da tela do dono não explica a taxa alvo.
- Disponibilidade do seletor "Aceitar <modalidade>" depende da configuração da plataforma.
- A documentação de negócio ainda menciona que custo de adquirente e cashback podem ser absorvidos pela SimIntPay conforme o modo (SIMINTPAY_ONLY, BOTH, ADDITIVE_ONLY) definido pelo admin.
