---
id: saques-acompanhar-status-comprovante
titulo: Acompanhar saques, entender status (Pendente, Aprovado, Recusado) e ver comprovante ou motivo da recusa
persona: vendedor
area: financeiro
palavras_chave:
  - meu saque está pendente
  - saque recusado
  - motivo da recusa do saque
  - saque aprovado mas não caiu
  - comprovante do saque
  - nota fiscal do saque
  - baixar comprovante
  - histórico de saques
  - filtrar saques
  - saldo devolvido após recusa
  - status do saque
  - saque pago
fontes:
  - frontend/src/app/(dashboard)/saques/page.tsx
  - frontend/src/features/saques/utils/saques-format.ts
  - frontend/src/features/saques/components/ViewRejectionModal.tsx
  - frontend/src/features/saques/components/RejectionTooltip.tsx
  - frontend/src/features/saques/components/ViewReceiptModal.tsx
  - backend/src/application/use-cases/withdraw/list-withdrawals.use-case.ts
  - backend/src/application/use-cases/withdraw/get-withdraw-receipt.use-case.ts
  - backend/src/application/use-cases/admin/approve-withdrawal.use-case.ts
  - backend/src/application/use-cases/admin/reject-withdrawal.use-case.ts
  - docs/business-rules.md
---

# Acompanhar saques, status e comprovante

## Objetivo

Ver o histórico dos seus saques, saber em que etapa cada um está e consultar o comprovante (aprovado) ou o motivo (recusado).

## Pré-requisitos

- Conta de vendedor/cliente logada.

## Passo a passo

1. Menu lateral, **Saques** (`/saques`).
2. Use os filtros: **Data inicial e final:** (seletor de período) e **Status:** (Todos, Pendente, Aprovado, Recusado). Para limpar, clique em **Limpar filtros**.
3. A tabela mostra as colunas: **Data**, **Nome/Plataforma**, **Email**, **Valor solicitado**, **Valor a receber**, **Chave PIX**, **Status**, **Nota Fiscal**.
4. Saque aprovado: na coluna **Nota Fiscal**, clique no olho (**Visualizar Nota Fiscal**) para abrir a janela "Visualizar Comprovante", ou na seta (**Baixar Nota Fiscal**) para baixar o arquivo (`nota_fiscal_<id>.pdf` ou `.png`).
5. Saque recusado: passe o mouse no status para ver o motivo, ou clique no olho (**Ver motivo da recusa**) para abrir a janela **Motivo da recusa**.
6. A lista tem 20 itens por página.

## Resultado/estados

| Status na tela             | Significado                                                                                                          |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| **Pendente**               | Pedido enviado, aguardando a equipe SimIntPay. O valor está reservado (Saldo em processamento).                      |
| **Aprovado** (ou **Pago**) | A equipe aprovou e pagou o saque via PIX. O valor foi debitado do seu saldo. O comprovante pode ser disponibilizado. |
| **Recusado**               | A equipe recusou. O valor reservado é devolvido ao Saldo disponível e o motivo fica registrado.                      |

- **Valor solicitado** = quanto você pediu (bruto). **Valor a receber** = valor pedido menos a taxa de saque.
- Coluna **Nota Fiscal** de saque aprovado sem arquivo ou com arquivo oculto: mostra **Não disponível**.
- Saques pendentes mostram **Não disponível** na coluna Nota Fiscal.

## Regras e limites

- Prazo anunciado na tela: até 48 horas, apenas dias úteis.
- O usuário não aprova, recusa nem cancela saques: isso é só da administração. Para recusar, o admin precisa informar o motivo ("Informe o motivo da recusa.").
- Recusa devolve o saldo reservado ao disponível; aprovação debita o saldo.
- Só é possível aprovar/recusar saque Pendente; saque já decidido não muda.
- O comprovante só pode ser visto pelo dono do saque ou por administrador. O comprovante pode ser ocultado pela administração (aí aparece "Não disponível").
- Na aprovação, toda a taxa cobrada no saque é receita da SimIntPay.
- O saldo restante após o saque (quando exibido) é um registro fixo do momento da aprovação; não muda com movimentações posteriores. Saques recusados e históricos antigos não têm esse dado.
- Saques de quem tem várias plataformas continuam saindo da mesma carteira compartilhada.

## Erros e mensagens comuns

| Mensagem                                                                                             | Causa                                       | Solução                                  |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------- | ---------------------------------------- |
| "Não disponível" na coluna Nota Fiscal                                                               | Sem comprovante anexado ainda, ou ocultado. | Aguardar; se aprovado há dias, escalar.  |
| "Nenhum motivo foi registrado." (janela Motivo da recusa)                                            | Recusa sem justificativa preenchida.        | Escalar para humano para saber o motivo. |
| "Comprovante não disponível para este saque"                                                         | Saque sem arquivo.                          | Aguardar ou escalar.                     |
| "Sem permissão para visualizar este comprovante"                                                     | Tentou ver comprovante de outra conta.      | Entrar na conta correta.                 |
| "Comprovante indisponível. Verifique se o arquivo existe no armazenamento ou se a URL está correta." | Arquivo não encontrado no armazenamento.    | Escalar para humano.                     |
| "Saque não encontrado"                                                                               | ID inexistente.                             | Conferir o ID.                           |

## Perguntas frequentes

**P: Meu saque está Pendente há dias, o que faço?**
R: O prazo é de até 48 horas úteis. Passando disso (fins de semana e feriados não contam), fale com o suporte informando a data do pedido.

**P: Meu saque foi recusado. E o meu dinheiro?**
R: O valor volta para o Saldo disponível automaticamente. A janela "Motivo da recusa" mostra o motivo e informa que o saldo foi devolvido.

**P: Onde vejo o motivo da recusa?**
R: Na tela Saques, passe o mouse sobre o status "Recusado" ou clique no ícone de olho na coluna Nota Fiscal ("Ver motivo da recusa").

**P: Onde está o comprovante do meu saque?**
R: Em Saques > coluna Nota Fiscal > ícone de olho (visualizar) ou seta (baixar). Só aparece para saques aprovados e quando a administração anexou/liberou o arquivo.

**P: Apareceu "Aprovado" mas o dinheiro não chegou.**
R: Verifique a chave PIX (é o CPF/CNPJ da conta) e o banco. Se já passou de 1 dia útil da aprovação, escale para humano com o comprovante.

**P: Qual a diferença entre "Valor solicitado" e "Valor a receber"?**
R: O solicitado é o que você pediu; o a receber já desconta a taxa de saque.

**P: Por que "Pago" e "Aprovado" aparecem?**
R: Ambos indicam saque concluído; são nomes diferentes do mesmo estado final positivo.

## Quando escalar para humano

- Pendente além de 48 horas úteis.
- Aprovado sem dinheiro recebido.
- Recusa sem motivo, ou discordância do motivo.
- Comprovante ausente ou que não abre.

## Lacunas/incertezas

- O filtro "Aprovado" da tela busca o status interno de aprovado; saques com estado interno "concluído" (Pago) podem aparecer apenas em "Todos". Não confirmado em teste.
- Não há tela do usuário para solicitar nota fiscal; a coluna chama "Nota Fiscal" mas a janela chama "Visualizar Comprovante".

## Notas técnicas

- Status internos de saque: PENDING, APPROVED, COMPLETED, REJECTED. A API do usuário os devolve como PENDENTE, APROVADA (para APPROVED e COMPLETED) e RECUSADA.
- Comprovante: `GET /saques/:id/comprovante`.
