# 0033: Recuperação automática de carrinho

## Objetivo

Serviço da SimIntPay, ligado por padrão, que procura quem começou uma compra e não pagou, conversa por WhatsApp e tenta
fechar a venda. Na venda recuperada, o admin SimIntPay recebe uma coparticipação configurável (padrão 50%).

**Situação:** provider de WhatsApp pronto e publicado (`@hyoretsu/providers` 2.2.0). Nada foi implementado neste
repositório ainda.

## Como funciona hoje (conferido no código)

- **Comprador não é `User`.** O checkout grava nome, e-mail, documento e telefone na `Transaction`; a `Charge` repete
  todos menos o telefone. `Customer` é o cadastro de clientes de cada vendedor (único por vendedor + documento), criado
  no cadastro manual ou ao creditar acesso de oferta recorrente, não em toda compra.
- **A `Charge` já nasce com `transactionId`**, antes do pagamento. "Sem transação" não identifica abandono.
- **Quem sai antes de clicar em pagar não deixa registro.** Telefone e e-mail só existem no navegador até o envio.
- **Cartão recusado pelo adquirente pode apagar** o rascunho e a `Charge` (`discardDraftOnRejection`).
- O repasse é congelado em `financialSnapshot` na criação e liquidado por `settleCoproduction`, que já trata mediação,
  estorno, chargeback e reembolso parcial.

## Decisões

| Tema                     | Decisão                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Beneficiário             | Usuário `ADMIN` ativo mais antigo, como `systemUserId` em `acquirer-withdrawals.service.ts`; id congelado na venda |
| Telefone                 | Ler de `Transaction.customerPhone`; não duplicar na `Charge`                                                       |
| Tela                     | Só `admin/taxas`, com valor global e personalização por plataforma                                                 |
| Percentual               | `recoveryShareBps`, padrão `5000` (50%), mesma unidade da coprodução (10000 = 100%), sempre sobre o líquido        |
| Ligado para quem         | Todos os vendedores, inclusive os atuais; nasce ligado, sem período de aviso                                       |
| Desligar                 | O vendedor desliga sozinho, geral (todas as ofertas) ou por plataforma; o percentual é só do admin                 |
| Número de WhatsApp       | Configurado pelo admin (número da SimIntPay ou outro), não fixo no código nem por vendedor                         |
| WhatsApp                 | `@hyoretsu/providers/whatsapp`, escolhido por `WHATSAPP_DRIVER=waha`                                               |
| Sem WhatsApp configurado | Registra os carrinhos e não envia; o painel mostra o motivo                                                        |

## O que conta como carrinho

| Origem     | Situação                            | Abordagem                                                  |
| ---------- | ----------------------------------- | ---------------------------------------------------------- |
| Formulário | Contato válido, sem clicar em pagar | Tirar dúvida e mandar o link                               |
| PIX        | Gerado e não pago                   | Lembrar antes de vencer; depois, oferecer um novo          |
| Cartão     | Recusado                            | Oferecer PIX ou outro cartão, sem expor o motivo da recusa |
| Boleto     | Emitido e não pago                  | Lembrar na véspera e no vencimento; esperar a compensação  |

O primeiro caso exige `CheckoutCart`, gravado pelo checkout quando o contato fica válido, tanto para oferta avulsa quanto para carrinho multi-oferta (`?carrinho=`). Nunca guarda dado de cartão.

Ficam fora: renovação de assinatura (já tem lembrete), upsell/downsell, links de teste, prévia, maquininha, oferta
inativa, expirada ou esgotada e venda suspeita de fraude.

## Régua de contato (padrões configuráveis)

1. **30 min** (10 min para cartão recusado): ajuda, sem desconto.
2. **24 h:** responde à objeção mais comum e reenvia o link.
3. **72 h:** última mensagem; cria cupom de uso único (7 dias, percentual limitado pelo desconto máximo) somente se o vendedor autorizou um.

- Envio das 9h às 20h no fuso do comprador (pelo DDD); fora disso, espera a próxima janela.
- Status da venda é relido imediatamente antes de cada envio. Pagou, a sequência para.
- Uma sequência por comprador e vendedor, mesmo com vários carrinhos; intervalo de 30 dias entre sequências.
- Se comprou o mesmo produto por outra cobrança, encerra.
- Qualquer resposta do comprador pausa a régua e passa para a conversa.
- "Parar", "sair" e equivalentes bloqueiam o número em toda a SimIntPay, de forma permanente.

## O que uma operação de recuperação faz

- **Identificação:** a mensagem diz a loja e o produto; o comprador não conhece a SimIntPay.
- **Confiança:** link no domínio do checkout; nunca pede senha, código ou cartão pelo WhatsApp.
- **Link de retomada:** token opaco, com validade, que reabre a oferta com bumps, cupom e afiliado originais. Dados
  pessoais não vão na URL.
- **Afiliado original preservado:** a recuperação não toma a comissão de quem trouxe o cliente.
- **Desconto por último:** se for sempre oferecido, ensina o cliente a abandonar. Limite definido pelo vendedor.
- **Atendimento humano:** pedido explícito, reclamação, reembolso ou assunto jurídico saem do agente.
- **Quem já pagou e reclama** de não receber vai para suporte, nunca para venda.
- **Saúde do número:** aquecimento, limite por hora, variação de texto e parada automática se cair a sessão ou subirem
  bloqueios. WAHA não é a API oficial, então há risco de banimento; por isso o adapter permite trocar o driver.
- **Medição honesta:** 10% dos carrinhos ficam sem contato (grupo de controle), para saber quantos comprariam sozinhos.
- **Relatório:** carrinhos, contatados, respondidos, recuperados, valor, coparticipação, opt-outs e motivos de perda.

## Quando a venda é "recuperada"

Todas as condições: uma mensagem foi aceita pelo WAHA **antes** do pagamento; o pagamento veio pela mesma cobrança ou
pelo link de retomada; e ocorreu até 7 dias após a última mensagem. Pagar antes do contato, ou voltar por conta própria
em outra cobrança, não gera coparticipação. Botão "Entrar em contato" (manual) também não gera, pois foi o vendedor
quem trabalhou a venda.

## Coparticipação

Percentual do **líquido que caberia ao vendedor**, depois de taxas, afiliado e coprodutores — todas as participações são
sobre o líquido. Exemplo: venda de R$ 100, R$ 10 de taxas e R$ 20 de afiliado; sobram R$ 70, e com 50% o admin recebe
R$ 35 e o vendedor R$ 35. As taxas normais da SimIntPay continuam iguais.

- `RecoveryAllocation` (`transactionId`, `userId`, `amount`, `state`, `reversedAmount`), no formato das outras
  alocações. `MarginAffiliateAllocation` não serve: ela divide a margem que já é da SimIntPay, não o líquido do vendedor.
- Percentual e beneficiário congelados no primeiro envio. Mudar a taxa não altera sequências em andamento.
- Liquidação dentro de `settleCoproduction`, na mesma transação do banco, com arredondamento para baixo.
- Estorno, chargeback, mediação e reembolso parcial revertem pelo valor gravado, sem recalcular.
- Se o admin for o próprio vendedor, não há alocação.
- Assinatura: só o primeiro pagamento; renovações não.
- Extrato e detalhe da venda mostram a linha "Recuperação de carrinho".

## Dados

- `CartRecoverySettings`: por escopo (`GLOBAL`, plataforma, vendedor ou vendedor + plataforma), nulo herda o escopo
  mais geral: `enabled` (padrão true), `autoContact` (padrão true), `recoveryShareBps` (só admin), régua, janela, valor
  mínimo, cupom e limite de desconto. O vendedor altera só `enabled` no seu escopo geral e no de cada plataforma.
- `CartRecoveryChannel`: número de WhatsApp do admin que envia as mensagens (ligado ao sessão do WAHA), com estado.
- `CheckoutCart`: oferta, contato, itens, afiliado, etapa, `transactionId?`, `recoveredTransactionId?`, hash do token.
- `RecoverySequence`: carrinho, estado, próximo passo, termos congelados, motivo de encerramento, controle ou não.
- `RecoveryMessage`: direção, passo, texto, estado, tentativas, erro; chave única por sequência e passo.
- `ContactOptOut`: hash do telefone, origem e data.
- `RecoveryAllocation`: acima.

Retenção proposta: contato e mensagens por 90 dias; opt-out permanente; alocações como os demais registros financeiros.
A exclusão LGPD existente do checkout passa a cobrir estas tabelas.

## Envio e agente

- Worker `@Interval` com `FOR UPDATE SKIP LOCKED`, no padrão de `PixelEventWorker`.
- Timeout é ambíguo (a mensagem pode ter saído): fica como `unknown` e não é reenviada sozinha.
- Webhook do WAHA com HMAC e deduplicação por id para respostas e opt-out.
- Interface `SalesAgent.reply(context)`. Agora: textos fixos por origem e passo, e resposta vai para humano. Depois: o
  backend unificado de agentes implementa a mesma interface.
- O agente recebe só produto, preço, itens e conversa; não recebe documento. O texto do comprador é dado não confiável.
- Preço, desconto e link saem do backend, nunca do modelo. Fora do ar, o agente cai nos textos fixos.

## Telas

- `admin/taxas`: seção com ligar/desligar, contato automático, percentual, régua e cupom.
- Painel de carrinhos: filtros, histórico, "Entrar em contato" (abre `wa.me` com texto pronto), assumir e encerrar.
- Checkout: aviso de contato junto ao telefone.

Desligar encerra as sequências pendentes. Vendas já contatadas mantêm os termos congelados até o fim da janela.

## Passos

- [x] Provider WhatsApp/WAHA em `@hyoretsu/providers`, com testes, e catálogo atualizado.
- [x] Publicar o pacote (usuário) e instalar a nova versão aqui.
- [x] Migration, configuração e seção em `admin/taxas` (com liga/desliga do vendedor no perfil e número no admin).
- [x] `CheckoutCart`, link de retomada e aviso no checkout; preservar cartão recusado.
- [x] Régua, worker, limites, opt-out e webhook do WAHA.
- [x] Atribuição, `RecoveryAllocation`, reversões, extrato e relatórios.
- [x] Painel de carrinhos e contato manual.
- [x] `SalesAgent` com textos fixos; depois, ligação ao backend de agentes.
- [x] `docs/business-rules.md` e documentação de operação do WAHA.

Testes de integração: corrida entre pagamento e envio, dois workers, timeout, opt-out, janela de horário, herança da
configuração, atribuição antes/depois do contato, soma exata dos repasses, reembolso parcial, chargeback e renovação.

## Em aberto

1. **Jurídico:** base legal do contato, texto do aviso e termos da coparticipação, antes de ligar em produção.
