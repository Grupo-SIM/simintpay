---
id: paginas-estado-erro
titulo: Telas de carregamento, erro e indisponibilidade do checkout
persona: comprador
area: checkout / estados e erros
palavras_chave:
  - oferta não encontrada
  - esta oferta não está disponível
  - oferta indisponível
  - não foi possível concluir
  - link expirado
  - carregando a oferta
  - checkout não carrega
  - erro inesperado
  - tentar calcular novamente
  - não foi possível calcular o preço
  - limite de usos atingido
  - oferta esgotada
fontes:
  - checkout/src/components/checkout/CheckoutStateScreens.tsx
  - checkout/src/components/ofertas/OfferCheckout.tsx
  - checkout/src/components/ofertas/OfferRenewal.tsx
  - checkout/src/components/CheckoutRouter.tsx
  - checkout/src/lib/offer-subscribe-model.ts
  - checkout/src/lib/offer-renewal-model.ts
  - backend/src/modules/offer/offer-checkout.service.ts
---

# Telas de carregamento, erro e indisponibilidade

**Objetivo**
Catalogar as telas de estado do checkout (carregando, erro, oferta indisponível) com os textos exatos e a ação recomendada.

**Pré-requisitos**

- Nenhum. Estas telas aparecem quando algo não está disponível ou deu errado.

## Passo a passo

1. Identifique o título e a mensagem da tela (tabela abaixo).
2. Siga a ação recomendada.
3. Se o problema persistir, junte: link usado (sem dados pessoais), horário, comprovante de pagamento e e-mail informado, e acione o suporte.

## Resultado/estados

| Tela (título)                  | Mensagem                                                                                                                                                       | Significado                                             | O que fazer                         |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ----------------------------------- |
| (carregando, ícone girando)    | "Carregando a oferta…" / "Carregando…" / "Carregando seu pedido…"                                                                                              | Buscando dados da oferta.                               | Aguardar alguns segundos.           |
| "Oferta não encontrada"        | "Esta oferta não está disponível."                                                                                                                             | Código inexistente, oferta desativada ou expirada.      | Pedir novo link ao vendedor.        |
| "Link de pagamento inválido"   | "Este link não contém os dados do pagamento. Solicite um novo link ao vendedor."                                                                               | Link sem código da oferta.                              | Pedir novo link completo.           |
| "Link inválido"                | "Este link é inválido ou expirou. Peça um novo aviso ao suporte."                                                                                              | Link de renovação adulterado/incompleto.                | Abrir o link do e-mail por inteiro. |
| "Não foi possível concluir"    | texto do erro (ex.: "Esta oferta não está mais disponível.", "Você já tem uma assinatura encerrada ou suspensa nesta oferta. Entre em contato com o suporte.") | Erro definitivo no pedido (não adianta tentar de novo). | Seguir a orientação da mensagem.    |
| "Tudo certo"                   | "Sua assinatura já está em dia."                                                                                                                               | Renovação sem ciclo em aberto.                          | Nada a fazer.                       |
| "Assinatura não encontrada"    | "Assinatura não encontrada."                                                                                                                                   | Contrato inexistente.                                   | Suporte.                            |
| "Não foi possível renovar"     | Motivo específico (cancelada, pausada, concluída, nunca paga, em processamento)                                                                                | Ver `renovacao-assinatura`.                             | Conforme o caso.                    |
| "Não foi possível gerar o PIX" | "Erro ao gerar o PIX de renovação. Tente novamente."                                                                                                           | Falha temporária.                                       | Tentar de novo.                     |

## Regras e limites

- **Erros recuperáveis** (rede, servidor) aparecem numa caixa vermelha na própria tela de pagamento, sem trocar de tela, e permitem tentar de novo. **Erros definitivos** de assinatura trocam para a tela cheia "Não foi possível concluir".
- **Preço não calculado:** se o cálculo do total falhar, aparece "Não foi possível calcular o preço. Tente novamente." e o botão **Tentar calcular novamente**; o botão de pagamento fica bloqueado até resolver.
- **Oferta esgotada:** "Limite de usos da oferta atingido" (o vendedor limitou quantas vendas a oferta tem).
- **Oferta inativa ou expirada:** o servidor devolve "Oferta não encontrada" (ofertas com data de validade vencida deixam de vender).
- **Meio de pagamento indisponível:** "Esta oferta não aceita pagamento via X" (X = PIX, cartão de crédito, cartão de débito ou Boleto) e "O adquirente desta oferta não suporta X".
- **Meios exibidos:** PIX, Cartão de crédito, Cartão de débito e Boleto bancário aparecem só se a oferta os aceita; em assinatura, só cartão (cobrança automática) e PIX.
- **Já pago:** o checkout não tem uma tela específica de "já pago" para compra avulsa; em assinatura, o comprador que já tem assinatura ativa vê "Você já tem esta assinatura", e em renovação sem pendências vê "Sua assinatura já está em dia." Para um PIX cujo pagamento já caiu, a própria tela muda para a confirmação.
- **Cartão e pagamento:** erros de cartão aparecem em caixa vermelha (ver `pagamento-cartao-oferta`).
- **Limite de requisições:** cobranças, validação de cupom, assinatura e renovação aceitam até 20 pedidos por minuto por origem; acima disso o servidor pode recusar temporariamente.

## Erros e mensagens comuns

| Mensagem exata                                     | Causa                                                                        | Solução                      |
| -------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------- |
| "Esta oferta não está disponível."                 | Oferta desativada/expirada.                                                  | Novo link.                   |
| "Limite de usos da oferta atingido"                | Esgotada.                                                                    | Vendedor.                    |
| "Erro inesperado. Tente novamente."                | Falha de rede.                                                               | Tentar novamente.            |
| "Erro ao processar pagamento"                      | Recusa genérica do servidor.                                                 | Conferir dados; trocar meio. |
| "Meio de pagamento inválido"                       | Meio não reconhecido.                                                        | Recarregar e escolher outro. |
| "Token do gateway não configurado"                 | Gateway da oferta mal configurado (problema do lado do vendedor/plataforma). | Escalar ao suporte.          |
| "O adquirente desta oferta permite até N parcelas" | Parcelas acima do limite da adquirente.                                      | Escolher menos parcelas.     |

## Perguntas frequentes

**Pergunta:** Diz "Oferta não encontrada". Perdi a promoção?
**Resposta:** Pode ser que a oferta tenha sido desativada, expirado ou o link esteja incorreto. Peça um link novo ao vendedor.

**Pergunta:** A página fica em "Carregando a oferta…".
**Resposta:** Verifique sua conexão e recarregue. Se persistir, tente outro navegador/rede e avise o suporte.

**Pergunta:** Aparece "Não foi possível concluir". Posso tentar outra vez?
**Resposta:** Essa tela indica erro definitivo (ex.: assinatura já encerrada). Siga a mensagem e contate o suporte se for o caso.

**Pergunta:** A oferta está esgotada. Como compro?
**Resposta:** "Limite de usos da oferta atingido" significa que o vendedor limitou as vendas. Só ele pode reabrir.

**Pergunta:** Meu pedido já foi pago, mas a tela mostra erro.
**Resposta:** Não pague de novo. Procure o e-mail de confirmação e use a página de status (`pagina-status-pagamento`); se necessário, acione o suporte.

**Pergunta:** O botão de pagar está cinza.
**Resposta:** Ele só habilita quando os dados e o cartão estão completos (veja o checklist), o preço foi calculado e, em assinatura com cartão, a caixa de autorização está marcada.

## Quando escalar para humano

- Erro persistente em oferta que o vendedor garante estar ativa.
- "Token do gateway não configurado".
- Pagamento realizado e a tela segue em erro.

## Lacunas/incertezas

- Não há tela dedicada de "compra já paga" nem de "PIX expirado" no checkout de oferta avulsa; o código só trata PIX vencido na renovação de assinatura.
- Mensagens de erro vindas do servidor (`message`) são exibidas como estão e podem variar com a versão do backend.
