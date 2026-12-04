---
id: transferencias
titulo: Transferir saldo para outra conta SimIntPay (sem taxa)
persona: vendedor
area: financeiro
palavras_chave:
  - transferir saldo
  - enviar dinheiro para outra conta
  - transferência entre contas
  - transferir para outro usuário
  - verificar conta destinatário
  - transferência sem taxa
  - conta de destino não encontrada
  - mandar saldo por email ou cpf
fontes:
  - frontend/src/app/(dashboard)/transferencias/page.tsx
  - backend/src/presentation/controllers/transfer.controller.ts
  - backend/src/application/use-cases/transfer/create-transfer.use-case.ts
  - backend/src/application/use-cases/transfer/resolve-transfer-recipient.use-case.ts
  - backend/src/application/dtos/transfer/create-transfer.dto.ts
  - docs/business-rules.md
---

# Transferir saldo para outra conta SimIntPay

## Objetivo

Mandar parte do seu saldo disponível para outra conta SimIntPay, na hora e sem taxa. Não é um saque para banco.

## Pré-requisitos

- Conta ativa.
- Saldo disponível (saldo menos o que está em processamento).
- E-mail, CPF ou CNPJ da conta que vai receber, e essa conta precisa estar ativa.

## Passo a passo

1. Acesse **Transferências** (`/transferencias`; item "Transferências" do menu quando disponível para a sua conta).
2. No campo **Destinatário (e-mail, CPF ou CNPJ)**, digite o e-mail, CPF ou CNPJ (com ou sem pontuação).
3. Clique em **Verificar conta**. Aparece o nome do destinatário parcialmente mascarado (ex.: "Maria S****") com um check verde. Se você alterar o campo, precisa verificar de novo.
4. Informe o **Valor** (R$) ou clique em **Usar saldo total**.
5. Opcional: **Descrição (opcional)** (até 140 caracteres).
6. Confira o cartão **Resumo**: **Para**, **Valor**, **Taxa** (R$ 0,00) e **Total debitado**.
7. Clique em **Transferir**. Sucesso: **"Transferência realizada!"** com "R$ X enviados para <nome>.".

## Resultado/estados

- O valor sai do seu saldo disponível e entra imediatamente no saldo do destinatário.
- Aparece no **Extrato** de ambos com a natureza **Transferência**.
- Não cria pedido de saque, não conta como saque nem como faturamento nos relatórios.

## Regras e limites

- Sem taxa e sem valor mínimo (apenas valor positivo, mínimo R$ 0,01).
- Só o saldo disponível pode ser transferido; saldo em processamento não.
- Destinatário precisa ser uma conta ativa e diferente da sua.
- A transferência afeta só o saldo da pessoa, nunca o saldo de uma plataforma específica.
- Não exige que você tenha saque pendente nem impede saque depois.
- Se a conta de destino não tiver carteira ainda, ela é criada zerada.
- Há limite de requisições para evitar descoberta de contas: a verificação aceita até 10 consultas por minuto e a transferência até 20 por minuto.
- Por segurança, contas inexistentes, inativas ou a sua própria não revelam detalhes: a resposta é genérica.
- Não há desfazer: transferência concluída não é revertida pelo usuário.

## Erros e mensagens comuns

| Mensagem                                                               | Causa                                                      | Solução                                                                                 |
| ---------------------------------------------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| "Informe o e-mail, CPF ou CNPJ do destinatário."                       | Clicou em Verificar com o campo vazio.                     | Preencha o destinatário.                                                                |
| "Conta de destino não encontrada."                                     | Conta inexistente, inativa ou dado incorreto.              | Conferir e-mail/CPF/CNPJ e pedir ao destinatário para confirmar que a conta está ativa. |
| "Confirme o destinatário antes de transferir."                         | Não clicou em Verificar conta (ou alterou o campo depois). | Clique em Verificar conta.                                                              |
| "Informe um valor válido."                                             | Valor vazio/zero.                                          | Informe um valor positivo.                                                              |
| "Saldo insuficiente. Seu saldo disponível é R$ X."                     | Valor acima do disponível.                                 | Reduza o valor.                                                                         |
| "Saldo insuficiente para transferir R$ X. Seu saldo disponível é R$ Y" | Saldo mudou na hora do envio.                              | Atualize e tente com menos.                                                             |
| "Não é possível transferir para a própria conta"                       | Destinatário é você.                                       | Use outra conta.                                                                        |
| "Conta de origem inativa"                                              | Sua conta está inativa.                                    | Escalar para humano.                                                                    |
| "Valor da transferência deve ser positivo"                             | Valor menor que R$ 0,01.                                   | Informe valor válido.                                                                   |
| "Erro ao transferir. Tente novamente."                                 | Falha genérica.                                            | Tente de novo; persistindo, escalar.                                                    |

## Perguntas frequentes

**P: Cobra taxa para transferir entre contas?**
R: Não. A tela mostra Taxa R$ 0,00 e o total debitado é igual ao valor.

**P: Posso transferir para o CPF de alguém?**
R: Sim, se existir uma conta SimIntPay ativa com esse CPF/CNPJ (ou e-mail). Use "Verificar conta" antes.

**P: Transferi para a conta errada. Dá para desfazer?**
R: Não pelo sistema. Escale para humano rapidamente com data, valor e destinatário; a devolução depende de análise e do destinatário.

**P: Por que aparece "Conta de destino não encontrada"?**
R: Pode ser digitação errada ou conta inativa. Por segurança o sistema não diz qual dos casos é.

**P: Transferência é a mesma coisa que saque?**
R: Não. Saque envia dinheiro para sua chave PIX (demora até 48h úteis e tem taxa). Transferência move saldo entre contas SimIntPay na hora, sem taxa.

**P: Onde vejo a transferência que fiz?**
R: No Extrato, natureza "Transferência" (saída para você, entrada para o destinatário).

## Quando escalar para humano

- Transferência para conta errada.
- Valor debitado mas destinatário diz que não recebeu.
- "Conta de origem inativa".
- Suspeita de fraude ou tentativas repetidas bloqueadas.

## Lacunas/incertezas

- O link "Transferências" não aparece na barra lateral do código atual (a rota existe e é permitida para clientes); acessar por `/transferencias` ou conforme o menu da conta.
- O campo Descrição é salvo no lançamento mas pode aparecer só no extrato do remetente (texto "Transferência para <nome> — <descrição>").

## Notas técnicas

- `POST /transferencias` e `GET /transferencias/destinatario?destinatario=`. Lançamentos `TRANSFER_OUT` e `TRANSFER_IN`, natureza TRANSFER, na mesma transação.
