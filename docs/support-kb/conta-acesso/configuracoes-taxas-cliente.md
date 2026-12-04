---
id: configuracoes-taxas-cliente
titulo: Ver as taxas da minha conta (Configurações > Taxas)
persona: vendedor
area: conta-acesso
palavras_chave:
  [
    taxas,
    minhas taxas,
    quanto cobram,
    taxa por transação,
    cashback fixo,
    resumo de deduções,
    taxa fixa,
    líquido da venda,
    MDR,
    custos,
  ]
fontes:
  - frontend/src/app/(dashboard)/configuracoes/taxas/page.tsx
  - backend/src/application/use-cases/settings/get-taxes.use-case.ts
---

# Taxas da conta (Configurações > Taxas)

## Objetivo

Mostrar as taxas fixas por transação aplicadas às vendas do cliente.

## Pré-requisitos

Estar logado. Rota: `/configuracoes/taxas` (título "Configurações • Taxas"). Esta rota não aparece no menu lateral principal; veja Lacunas.

## Passo a passo

1. Abra `/configuracoes/taxas`.
2. Leia o cartão **Taxas Fixas Operacionais**: **Taxa por Transação** ("Cobrada em todas as vendas (Pix, Débito, Crédito, Link)") e **Taxa de Cashback Fixo** ("Dedução obrigatória por transação realizada").
3. Veja o **Resumo de Deduções**: "Total de taxas fixas por transação" (soma dos dois valores).
4. O cartão **Taxa de Transação** (selo "Sim Int Pay") mostra o valor da taxa de serviço.

## Resultado/estados

Valores em reais (R$). São da plataforma do cliente; se ela não tiver taxa própria, vale o padrão.

## Regras e limites

- Líquido da venda = valor bruto menos MDR (%) mais o total fixo em reais (texto da tela: "calculado subtraindo o MDR (%) + R$ total do valor bruto").
- Taxas fixas são aplicadas a cada transação, independentemente do valor da venda ou do meio de pagamento.
- A tela é somente consulta; o cliente não edita.
- O cliente não pode alterar taxas por conta própria (o servidor recusa).

## Erros e mensagens comuns

- Sem mensagem específica. Enquanto carrega, aparece um indicador de carregamento.
- "Proprietário, taxas, código e vínculos administrativos não podem ser alterados" -> tentativa do cliente de alterar taxa em produto -> peça ao suporte/administração.

## Perguntas frequentes

**Quanto é cobrado por venda?** Veja Configurações > Taxas: taxa por transação mais cashback fixo, e o MDR do meio de pagamento.

**Posso negociar ou alterar minhas taxas?** Não pela tela; fale com o suporte.

**O que é o cashback fixo?** Dedução obrigatória por transação, listada na tela.

**Por que meu líquido é menor que o valor da venda?** Desconta MDR (%) e as taxas fixas por transação.

**Quanto são os valores?** Dependem da sua plataforma; consulte a tela.

## Quando escalar para humano

- Contestação de taxa ou pedido de condição especial.
- Valor mostrado diferente do contratado.

## Lacunas/incertezas

- O link do menu lateral "Configurações" aponta a `/configuracoes/perfil`; não há link visível para `/configuracoes/taxas` no menu lido. Confirmar como o usuário chega nela.
- A tela usa valores de reserva (R$ 4, R$ 1 e R$ 3) se a API não responder; não afirmar valores ao cliente.
- O texto do cartão "Taxa de Transação" lista cashback + processamento, mas o valor exibido vem de outra taxa (taxa de serviço); pode confundir.
- Taxas de comissão/juros do comprador estão no fluxo de plataformas.
