# Base de conhecimento do suporte (chatbot de IA)

Fluxos do usuário da SimIntPay em pt-BR, um arquivo por fluxo, com frontmatter YAML (`id`, `titulo`, `persona`, `area`, `palavras_chave`, `fontes`) e seções fixas: Objetivo, Pré-requisitos, Passo a passo, Resultado/estados, Regras e limites, Erros comuns, Perguntas frequentes, Quando escalar e Lacunas/incertezas.

| Pasta                                                 | Público              | Conteúdo                                                                           |
| ----------------------------------------------------- | -------------------- | ---------------------------------------------------------------------------------- |
| [`conta-acesso/`](conta-acesso/README.md)             | vendedor             | cadastro, aprovação, login, senha, perfil, plataformas, notificações               |
| [`financeiro/`](financeiro/README.md)                 | vendedor             | painel, transações, estorno, extrato, saques, taxas, carteira, glossário de status |
| [`produtos-vendas/`](produtos-vendas/README.md)       | vendedor             | ofertas, assinaturas, cupons, funil, afiliados, coprodução                         |
| [`comprador-checkout/`](comprador-checkout/README.md) | comprador            | PIX, cartão, boleto, cupom, assinatura, páginas de estado                          |
| [`admin-integracoes/`](admin-integracoes/README.md)   | interno / integrador | fluxos admin, API, webhooks, glossário e `politica-do-bot.md`                      |

## Como indexar

- Use `visibilidade: interno` e `integrador` (somente em `admin-integracoes/`) para filtrar o que o bot mostra a cada público. Arquivos sem esse campo são públicos.
- Faça chunking por seção `##`; cada seção é auto-contida.
- Leia `admin-integracoes/politica-do-bot.md` como prompt de sistema.

## Lacunas conhecidas (o bot não deve afirmar além disto)

- Não há KYC nem upload de documentos: o cadastro é uma solicitação aprovada manualmente. Prazo e critérios não estão definidos.
- Não há prazo de liberação de saldo, de saque, de estorno nem de mediação definido no código.
- O usuário não cancela saque, não contesta chargeback e o comprador não tem autoatendimento de cancelamento ou reembolso (a garantia é do vendedor).
- Limites de funil (order bumps, upsell, downsell) e checkout público de assinatura têm documentação divergente do código.
- Cupom: o total exibido pode divergir do cobrado quando há order bump.
- `/configuracoes/email` e `/downloads` são placeholders; `/transferencias` e `/configuracoes/taxas` não têm link no menu.
- O canal de suporte humano e o fluxo de handoff não estão definidos: precisam de decisão do time.

Cada arquivo tem sua própria seção "Lacunas/incertezas"; revise-as antes de publicar.
