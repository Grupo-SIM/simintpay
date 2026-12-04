---
id: integ-transacoes-e-tag-plataforma
titulo: Listagem de transações, tag da plataforma e relatórios (para atendimento)
persona: atendente-admin
visibilidade: interno
area: admin/transacoes
palavras_chave:
  [
    transações,
    GET /transacoes,
    platformTag,
    TENANT,
    relatórios,
    saldo por plataforma,
    histórico sem marca,
    carteira compartilhada,
    ledger,
    status,
    sincronização,
    Transferência de saldo,
    transferencias,
  ]
fontes:
  - docs/transaction-platform-tag.md
  - docs/guides/admin-dom-transactions-frontend.md
  - docs/business-rules.md
  - backend/src/presentation/controllers/transactions.controller.ts
---

# Transações, tag da plataforma e relatórios

**Objetivo**
Ajudar o atendente a localizar uma transação e entender por que ela aparece (ou não) em determinada plataforma/relatório.

**Pré-requisitos**

- Admin vê todo o ledger; cliente vê só as próprias transações.

## Passo a passo

1. Listar: `GET /transacoes` (`page`, `limit` 1-100, `begin_date`, `end_date` no fuso America/Sao_Paulo, `status`, `payment_method`, `acquirer`, `q`). Ordenação por data de criação decrescente; consulta o ledger local, nunca a adquirente na hora.
2. Detalhe: `GET /transacoes/:id` com o UUID interno (`Transaction.id`), nunca um id da adquirente.
3. Alterar a plataforma de uma transação: `PATCH /transacoes/:id/plataforma` (admin).
4. Relatórios por plataforma (cliente): `/relatorios/plataformas`, `/relatorios/financeiro`; admin: `/admin/relatorios/saldos-plataformas`.
5. Transferência entre contas: `POST /transferencias` e confirmação do destinatário em `GET /transferencias/destinatario?destinatario=` (ver abaixo).

## Resultado/estados

- Status: `DRAFT`, `PENDING`, `COMPLETED`, `FAILED`, `REFUNDED`, `EXPIRED`, `IN_MEDIATION`, `CHARGEBACK`, `PENDING_REFUND`.
- Uma venda nova aparece após a sincronização do ledger (webhook/cron), não instantaneamente.
- `Transaction.platformTag` é a **única** fonte para decidir a plataforma da venda em relatórios. É preenchida pelo marcador `[TENANT:x]` da descrição ou pelo gravador; editar a descrição depois não muda a tag.
- Forma canônica: maiúsculas, `_` vira `-`, `EBOOKSIM` vira `EBOOK`.
- Terminais/maquinetas (`[ORIGEM:MAQUINETA]`) indicam canal físico, não plataforma.
- Transferência de saldo (`POST /transferencias`): sem taxa, entre contas ativas (destino por e-mail, CPF ou CNPJ), lançamentos `TRANSFER_OUT`/`TRANSFER_IN`; não é saque; respostas genéricas para não revelar existência de contas; há limite de requisições.

## Regras e limites

- Histórico sem tag não entra em relatórios de plataforma; marcas conflitantes são excluídas; líquido ausente nunca é estimado.
- Detalhe para cliente não traz MDR/taxa da adquirente, 3DS, lucro master nem campos crus do gateway.
- Troca de dono não transfere receitas antigas: o histórico pertence ao beneficiário original.
- Valores monetários de listagens antigas são decimais (reais); APIs canônicas novas usam centavos.
- "Quantidade de clientes" conta CPFs únicos (11 dígitos) nas vendas aprovadas.
- Saldo atribuído a plataforma é projeção; a carteira é do usuário.

## Erros e mensagens comuns

- Transação "não aparece" -> ainda não sincronizada, sem tag, filtro de data/status ou plataforma de outro dono.
- 404 no detalhe -> id não é o UUID interno.
- Saldo da plataforma diferente da carteira -> carteira compartilhada entre plataformas do dono (`shared-owner`).
- Cliente vendo menos do que esperado -> líquido já desconta coprodução/afiliado e taxas.

## Perguntas frequentes

1. **Venda não aparece no relatório da plataforma.** Verificar `platformTag` da transação.
2. **Cliente pede para mover venda de plataforma.** Só admin via PATCH; não altera carteiras nem histórico financeiro.
3. **Por que o líquido é menor que o bruto?** Taxas e participações; o dono não vê custo da adquirente.
4. **Posso ver dados do comprador?** Apenas conforme perfil; chatbot não exibe CPF completo.
5. **Transferência para outra conta tem taxa?** Não.
6. **Datas dos relatórios.** Fuso America/Sao_Paulo; início inclusivo e fim exclusivo no dia seguinte.

## Quando escalar

- Divergência entre carteira e log de saldo (a conciliação horária alerta), tag errada em massa, backfill: engenharia.

## Lacunas/incertezas

- Comportamento do `PATCH /transacoes/:id/plataforma` não foi detalhado nas docs lidas.
