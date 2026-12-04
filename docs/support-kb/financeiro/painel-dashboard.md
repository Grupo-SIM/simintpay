---
id: painel-dashboard
titulo: Dashboard (painel): saldos, vendas do período, estornos e chargebacks
persona: vendedor
area: financeiro
palavras_chave:
  - dashboard
  - painel
  - tela inicial
  - saldo disponível
  - saldo em processamento
  - vendas hoje
  - receita líquida do período
  - gráfico de vendas
  - ocultar saldo
  - estornos no painel
  - chargeback no painel
  - transações de hoje
  - saques pendentes
  - vendas online e físicas
fontes:
  - frontend/src/app/(dashboard)/painel/page.tsx
  - frontend/src/app/(dashboard)/painel/utils/owned-dashboard.ts
  - frontend/src/app/(dashboard)/painel/renovada/page.tsx
  - frontend/src/app/(dashboard)/painel/revalida/page.tsx
  - frontend/src/components/layout/sidebar.tsx
  - docs/business-rules.md
---

# Dashboard (painel)

## Objetivo

Dar uma visão rápida do seu negócio: saldos, vendas do dia e do período, receita líquida, estornos e chargebacks.

## Pré-requisitos

- Conta logada. A tela inicial do sistema é o **Dashboard** (`/painel`). Contas de administrador veem versão com indicadores master (lucro SimIntPay).

## Passo a passo

1. Menu lateral, **Dashboard**. Aparece **"Bem vindo, <seu nome>"**.
2. O ícone de olho (**Ocultar saldos** / **Mostrar saldos**) esconde ou mostra os valores na tela.
3. Escolha o período no filtro: **Ontem**, **Hoje**, **7 dias**, **15 dias**, **30 dias**, ou use o seletor de datas para um intervalo personalizado.
4. Veja os indicadores rápidos: **Transações de hoje**, **Saques pendentes**, **Receita líquida (período)**.
5. Veja o gráfico **Vendas no período** (por hora quando o período é um único dia, por dia nos demais).
6. Role até os cartões inferiores **Estornos** (Total estornado, Qtd. estornos) e **Chargeback**.
7. Passe o mouse no ícone de ajuda (?) dos saldos para ler a explicação.

## Resultado/estados

- **Disponível**: saldo líquido liberado na sua carteira, que já pode ser usado ou sacado conforme as regras da conta.
- **Em processamento**: valores ainda bloqueados ou em liquidação (saque pendente, vendas em mediação). Quando as transações forem confirmadas, esse montante tende a integrar o disponível.
- **Transações de hoje**: número de vendas do dia.
- **Saques pendentes**: quantidade de saques aguardando análise.
- **Receita líquida (período)**: líquido das vendas do período filtrado, depois das taxas.
- **Vendas no período**: gráfico do valor bruto vendido.
- **Estornos**: total estornado e quantidade (inclui vendas parcialmente estornadas).
- **Chargeback**: quantidade/valor de contestações de cartão.
- Em contas com maquinetas (Renovada/Bosque) o gráfico diferencia **Vendas on-line** e **Vendas físicas** e há cartão **Total em Vendas**; há também os atalhos "Ofertas" e "Maquinetas".

## Regras e limites

- Os números do vendedor somam as vendas das suas plataformas mais as participações de coprodução já creditadas (estado "Creditada"). Participações em mediação ou estornadas não entram.
- Os valores seguem as regras de relatórios: estorno = líquido das vendas estornadas/chargeback mais a parte estornada das parciais, sem contar duas vezes.
- O dashboard nunca mostra ao vendedor custo da adquirente nem margens SimIntPay.
- As datas seguem o horário de Brasília.
- O saldo pertence à pessoa (carteira única). Quem tem várias plataformas vê o mesmo saldo disponível; relatórios por plataforma dividem apenas o histórico identificado.
- O "Saldo disponível" para saque é saldo menos o valor bloqueado.
- Os dados podem demorar alguns minutos para refletir pagamentos recém-confirmados.

## Erros e mensagens comuns

| Mensagem                                              | Causa                        | Solução                                    |
| ----------------------------------------------------- | ---------------------------- | ------------------------------------------ |
| "Nenhum dado de gráfico para o período selecionado"   | Sem vendas no período.       | Alterar o período.                         |
| Mensagem de erro com botão de tentar de novo (alerta) | Falha ao carregar.           | Recarregar a página; persistindo, escalar. |
| Valores aparecem borrados/ocultos                     | Modo "Ocultar saldos" ativo. | Clicar no olho (Mostrar saldos).           |

## Perguntas frequentes

**P: Qual a diferença entre Disponível e Em processamento?**
R: Disponível pode ser sacado ou transferido; Em processamento está reservado (saque pendente) ou em liquidação/mediação.

**P: Fiz uma venda agora e o dashboard não atualizou.**
R: Aguarde alguns minutos e atualize. Pix e cartão só entram depois da confirmação do pagamento.

**P: Como escondo meu saldo?**
R: Clique no ícone de olho ao lado do título (Ocultar saldos).

**P: A "Receita líquida" não bate com o total que vendi.**
R: Ela já desconta taxas SimIntPay e estornos, e conta a sua parte quando há coprodução/afiliado.

**P: O dashboard conta as vendas de coprodução?**
R: Conta as participações já creditadas. Em mediação ou estornadas não entram.

**P: Onde vejo o detalhe dos estornos?**
R: Em Transações, filtrando Status "Estornado" ou "Chargeback".

## Quando escalar para humano

- Valores do painel que divergem de Transações/Extrato por mais de algumas horas.
- Painel não carrega após recarregar.
- Dúvida sobre saldo "Em processamento" que não libera.

## Lacunas/incertezas

- O código do painel contém várias visões (admin master, Renovada, Revalida); a de vendedor comum é a descrita acima. A página `/painel/revalida` apenas redireciona para `/painel`.
- O comportamento exato do cartão "Saques pendentes" para contas não administradoras não foi detalhado no código lido.
- Não há tempo de liberação (D+) do saldo definido no código lido.
