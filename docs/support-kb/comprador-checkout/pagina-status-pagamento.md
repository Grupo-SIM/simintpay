---
id: pagina-status-pagamento
titulo: Página de status do pagamento (/payment/success) e rastreamento
persona: comprador
area: checkout / status
palavras_chave:
  - acompanhar pagamento
  - status do pagamento
  - payment success
  - referência do pagamento
  - aguardando confirmação
  - pagamento falhou
  - pagamento expirado
  - pagamento reembolsado
  - reembolso em processamento
  - chargeback
  - em mediação
  - status desconhecido
  - tentar novamente
fontes:
  - checkout/src/app/payment/success/page.tsx
  - checkout/src/hooks/usePixPlanSuffix.ts
  - checkout/src/lib/text-utils.ts
  - backend/src/presentation/controllers/checkout.controller.ts
  - docs/webhook-queues.md
---

# Página de status do pagamento (/payment/success)

**Objetivo**
Explicar a página que mostra o estado de um pagamento por meio de uma referência (usada, por exemplo, após pagar com cartão em lojas parceiras) e o significado de cada status.

**Pré-requisitos**

- Endereço no formato `/payment/success?reference=ID_DO_PAGAMENTO` (pode incluir `store` e `orderId`).

## Passo a passo

1. A página consulta o status do pagamento pela referência. Enquanto isso mostra um carregamento.
2. Em seguida exibe um título, uma descrição, um selo de status e o bloco **"Detalhes do Pagamento"** com **Referência: #ID**, botão **Copiar** (muda para "Copiado"), **Descrição**, **Status**, **Método de Pagamento** (PIX ou Cartão) e **ID da Transação**.
3. Se o status é "pendente", a página fica **"Aguardando confirmação em tempo real..."** e atualiza sozinha quando muda (ver reconexão em Regras).
4. Use o botão da tela conforme o caso: **Tentar Novamente**, **Iniciar Nova Transação** ou **Voltar para a página inicial**.

## Resultado/estados

| Status               | Título da página             | O que significa                                                                                                                                                                                                                     |
| -------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| COMPLETED / APPROVED | "Pagamento Aprovado!"        | "Seu pagamento foi processado com sucesso! Você receberá um e-mail com o comprovante." Cartões: "Pagamento Aprovado", "Conteúdo Liberado - Acesse agora na sua biblioteca", "E-mail Enviado - Comprovante na sua caixa de entrada". |
| PENDING / DRAFT      | "Aguardando Pagamento"       | "Seu pagamento está sendo processado. Isso pode levar alguns minutos. Esta página será atualizada automaticamente."                                                                                                                 |
| FAILED               | "Pagamento Falhou"           | "Pagamento não foi concluído": tente novamente ou use outro método. Botão "Tentar Novamente".                                                                                                                                       |
| EXPIRED              | "Pagamento Expirado"         | "O tempo para realizar o pagamento expirou. Por favor, inicie uma nova transação." Botão "Iniciar Nova Transação".                                                                                                                  |
| REFUNDED             | "Pagamento Reembolsado"      | "O valor deste pagamento foi devolvido." "O reembolso pode levar de 5 a 10 dias úteis para aparecer na sua conta, dependendo do seu banco."                                                                                         |
| PENDING_REFUND       | "Reembolso em Processamento" | "Seu reembolso está sendo processado." "Você receberá uma confirmação assim que o reembolso for concluído."                                                                                                                         |
| CHARGEBACK           | "Chargeback"                 | "Este pagamento foi contestado pelo titular do cartão." Entre em contato com o suporte.                                                                                                                                             |
| IN_MEDIATION         | "Em Mediação"                | "Este pagamento está em processo de mediação." Aguarde a resolução ou procure o suporte.                                                                                                                                            |
| outro                | "Status Desconhecido"        | "Não foi possível verificar o status do seu pagamento. Entre em contato com o suporte."                                                                                                                                             |

## Regras e limites

- **Status finais** (a página para de esperar): COMPLETED, FAILED, EXPIRED, REFUNDED, CHARGEBACK, IN_MEDIATION, PENDING_REFUND.
- **Atualização automática:** enquanto pendente, a página recebe o status em tempo real (SSE); se a conexão cair, tenta reconectar após 5 segundos.
- **Referência ausente:** sem `reference` no endereço, aparece **"Ops! Algo deu errado"** com "Referência do pagamento não encontrada" e o botão "Voltar para a página inicial".
- **Falha ao consultar:** "Não foi possível carregar os detalhes do pagamento".
- Se o status não puder ser consultado, a página assume "pendente" para não alarmar.
- **Descrição do pagamento:** a página limpa o nome do produto, removendo etiquetas internas, sufixos técnicos e sequências parecidas com CPF.
- **Reembolso:** o prazo mostrado de 5 a 10 dias úteis é informativo e depende do banco/emissor do cartão; a análise e a decisão do reembolso são do vendedor/SimIntPay (ver `faq-comprador-suporte`).
- O rodapé tem links "Termos de Uso", "Política de Privacidade" e "Ajuda" (sem destino configurado no código lido).

## Erros e mensagens comuns

| Mensagem exata                                                    | Causa                 | Solução                                         |
| ----------------------------------------------------------------- | --------------------- | ----------------------------------------------- |
| "Ops! Algo deu errado" + "Referência do pagamento não encontrada" | Link sem `reference`. | Usar o link completo recebido após o pagamento. |
| "Não foi possível carregar os detalhes do pagamento"              | Falha de rede.        | Recarregar.                                     |
| "Status Desconhecido"                                             | Status não mapeado.   | Contatar o suporte com a referência.            |
| "Pagamento Falhou"                                                | Recusa/falha.         | Tentar novamente com outro meio.                |
| "Pagamento Expirado"                                              | PIX/cobrança venceu.  | Fazer novo pedido.                              |

## Perguntas frequentes

**Pergunta:** Onde acompanho se meu pagamento foi aprovado?
**Resposta:** Na página `/payment/success?reference=...` (a referência vem no endereço depois do pagamento). Ela mostra o status e atualiza sozinha enquanto estiver pendente. Guarde a Referência (botão "Copiar") para falar com o suporte.

**Pergunta:** A página diz "Aguardando Pagamento", mas já paguei.
**Resposta:** Mantenha a página aberta; pode levar alguns minutos. Se passar de 30 minutos, contate o suporte com a Referência e o comprovante.

**Pergunta:** Apareceu "Pagamento Reembolsado". Quando o dinheiro volta?
**Resposta:** A página informa que o reembolso pode levar de 5 a 10 dias úteis para aparecer na conta, dependendo do banco. No cartão, pode aparecer na fatura seguinte.

**Pergunta:** Apareceu "Chargeback". O que é?
**Resposta:** Significa que o pagamento foi contestado pelo titular do cartão junto ao banco. É preciso falar com o suporte.

**Pergunta:** O que é "Em Mediação"?
**Resposta:** O pagamento está em análise por disputa/mediação. Aguarde a resolução ou procure o suporte.

**Pergunta:** Que referência é essa?
**Resposta:** É o identificador do pagamento no sistema. Use-a para qualquer consulta de suporte.

## Quando escalar para humano

- Status "Chargeback", "Em Mediação" ou "Status Desconhecido".
- Pendente há mais de 30 minutos com valor debitado.
- Reembolso concluído há mais de 10 dias úteis sem o valor retornar.

## Lacunas/incertezas

- A página consulta status em `GET /checkout/payments/:reference/status`, que só devolve COMPLETED, PENDING, FAILED, EXPIRED (DRAFT vira PENDING) e demais estados vindos do banco; REFUNDED/CHARGEBACK/etc. aparecem conforme o servidor repassar o status.
- Os links do rodapé (Termos, Privacidade, Ajuda) não têm destino no código.
- Para lojas de ebook há consulta a outro serviço para obter o título; o comportamento depende dele.
