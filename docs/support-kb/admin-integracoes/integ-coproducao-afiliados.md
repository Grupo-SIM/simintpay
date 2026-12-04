---
id: integ-coproducao-afiliados
titulo: Coprodução e afiliados (Participações) - regras e atendimento
persona: atendente-admin
visibilidade: interno
area: integracoes/participacoes
palavras_chave:
  [
    coprodução,
    coprodutor,
    afiliado,
    Participações,
    percentageBps,
    mediação,
    LOCKED,
    AVAILABLE,
    REVERSED,
    comissão,
    aff,
    código de afiliado,
    100%,
    coproducao,
  ]
fontes:
  - docs/coproduction.md
  - docs/afiliados.md
  - docs/business-rules.md
  - frontend/src/app/(dashboard)/admin/taxas/page.tsx
---

# Coprodução e afiliados

**Objetivo**
Explicar como funcionam as participações (coprodutores e afiliados) e o que dizer ao cliente.

**Pré-requisitos**

- Coprodutor/afiliado são contas clientes aprovadas, ativas e não excluídas; configuração pelo dono aprovado ou admin.

## Passo a passo

1. Na plataforma ou oferta, abra o botão "Participações": abas "Co-produção" e "Afiliados"; um indicador mostra o total e "Dono recebe X%". Acima de 100% o salvar é bloqueado.
2. Co-produção: `GET/PUT /coproducao/:product/:id` (`product`: `links-pagamento`, `links-assinatura`, `boletos`, `planos`, `planos-pix`); padrão da plataforma em `GET/PUT /coproducao/plataformas/:platformId`. PUT recebe `{ basis: "NET", version, participants: [{ email, percentageBps }] }` (`2550` = 25,50%).
3. Recebimentos do coprodutor: `GET /coproducao/recebimentos?page=1` (`creditedCents`, `lockedCents`, `reversedCents`).
4. Afiliados: adicionados por e-mail; cada pessoa recebe código estável por plataforma. Venda com `tracking.aff` (alias `ref`) atribui a comissão.
5. Em `/admin/taxas`, ao selecionar uma plataforma o botão "Participações" aparece para o admin.

## Resultado/estados

- Base: líquido após taxas, em centavos; cada beneficiário recebe a parte inteira inferior; o dono recebe o restante.
- Estados da alocação: `AVAILABLE`, `LOCKED` (mediação), `REVERSED`.
- Afiliado sai da parte do dono; plataforma e oferta somam; percentual: pessoa na oferta, global da oferta, pessoa na plataforma, global da plataforma.
- A mesma pessoa nunca recebe duas partes na venda (vale a entrada mais específica; empate fica com o coprodutor).
- Renovação usa o snapshot da primeira venda; `commissionOnRenewals` desmarcado paga só a primeira compra.
- Estorno/chargeback revertem proporcionalmente, mesmo que o coprodutor já tenha sacado (a obrigação permanece).
- Afiliado SimIntPay/coprodutor SimIntPay: só admin; pagos sobre a margem SimIntPay, não sobre o líquido do dono.

## Regras e limites

- Soma de afiliado + coprodutores <= 100% do líquido, validada em conjunto; excesso retorna 400 com total e excedente, sem expor e-mails.
- Coprodução OWN da oferta substitui o padrão da plataforma (inclusive vazio); INHERIT restaura o padrão.
- Dono ou comprador igual ao afiliado, código inválido ou removido: sem comissão e sem erro.
- Afiliado vê só a própria comissão (sem dados do comprador); dono vê comissão paga e código.
- Delivery: só itens são repartidos; frete integral à empresa.
- Configuração nova nunca altera histórico nem transfere saldo; sem repasse retroativo.

## Erros e mensagens comuns

- 400 "A soma de coprodutores e afiliados chegaria a X% do líquido, Y% acima do limite de 100%..." -> reduzir percentuais.
- 409 em PUT de coprodução -> versão obsoleta; recarregar e refazer.
- 404 no GET -> produto não encontrado ou funcionalidade indisponível (não equivale a lista vazia).
- 400 "Oferta fora de qualquer plataforma ativa não aceita afiliados".
- Venda recusada (409) quando configuração legada estoura 100%.

## Perguntas frequentes

1. **Por que meu coprodutor recebeu menos de R$ 0,01?** Arredondamento para baixo; resíduo vai ao dono.
2. **Parceiro ainda não vê o dinheiro.** Pode estar `LOCKED` (mediação) ou não creditado; ver recebimentos.
3. **Mudei o percentual, as vendas antigas mudam?** Não.
4. **Afiliado diz que não ganhou.** Verificar código `aff`, dono = afiliado, lista, percentual definido e estado da venda.
5. **Posso colocar comprador como coprodutor?** Não há bloqueio explícito para coprodutor; para afiliado, comprador igual ao afiliado não gera comissão.
6. **Coprodutor recebe notificação?** Sim, se ativou push no dispositivo.

## Quando escalar

- Divergência de valores entre participantes, comissão não creditada, conflito de versão persistente: engenharia.

## Lacunas/incertezas

- Detalhes de edge cases de deduplicação estão em `docs/afiliados.md`; aqui há apenas o resumo.
