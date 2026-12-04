# Base de conhecimento: comprador (checkout)

Persona: comprador, cliente final de quem vende. Cobre o app `/checkout` da SimIntPay. Cada arquivo é um fluxo auto-contido, em pt-BR, com frontmatter YAML.

| id                        | Título                                          | Resumo                                                                                   |
| ------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------- |
| pagamento-pix-oferta      | Pagar uma oferta ou link por PIX                | QR Code, copia e cola, validade de cerca de 24 h, confirmação automática e PIX expirado. |
| pagamento-cartao-oferta   | Pagar com cartão de crédito ou débito           | Campos do cartão, parcelas e juros, validações, recusas e segurança do cartão.           |
| pagamento-boleto          | Pagar com boleto bancário                       | Endereço obrigatório, vencimento de 0 a 90 dias, compensação até 2 dias úteis, limites.  |
| cupom-voucher             | Usar cupom de desconto                          | Onde aplicar, regras de validade e uso, mensagens de erro do cupom.                      |
| order-bump                | Order bump                                      | Itens extras "Adicione ao seu pedido": adicionar, remover e restrições.                  |
| funil-upsell-downsell     | Oferta pós-compra com contagem regressiva       | Upsell e downsell, cobrança em 1 clique, timer e recusa automática.                      |
| assinatura-contratacao    | Contratar assinatura                            | Cartão com cobrança automática, PIX, teste grátis, falhas de cobrança e cancelamento.    |
| renovacao-assinatura      | Renovar ou reativar por link do e-mail          | Link assinado, "Gerar PIX para renovar", lembretes e mensagens de erro.                  |
| plano-pix-telegram        | Plano PIX com grupo do Telegram                 | Convite do Telegram, e-mail correto, sufixo interno oculto e avisos de vencimento.       |
| pre-preenchimento-e-links | Links, dados pré-preenchidos e rastreamento     | Links antigos redirecionados, campos pré-preenchidos, utm/afiliado e prévias.            |
| pagamento-direto-parceiro | Pagamento direto de loja parceira               | Fluxo `?value=` (ebook e afins), aviso "Importante sobre o e-mail".                      |
| tela-sucesso-oferta       | Tela de sucesso do checkout                     | "R$ X pagos com sucesso", botão de acesso e entrega por e-mail.                          |
| pagina-status-pagamento   | Página `/payment/success`                       | Status de pagamento por referência (aprovado, pendente, reembolsado, chargeback etc.).   |
| paginas-estado-erro       | Telas de carregamento, erro e indisponibilidade | Oferta não encontrada, link inválido, limites e mensagens do servidor.                   |
| seguranca-e-comunicacoes  | Segurança e e-mails recebidos                   | Selos "Pagamento 100% seguro", tratamento do cartão, LGPD e e-mails legítimos.           |
| faq-comprador-suporte     | Perguntas típicas do comprador                  | Acesso, reembolso, cancelamento, fatura, boleto, PIX expirado; SimIntPay x vendedor.     |
