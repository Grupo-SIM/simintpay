---
id: cupons-vouchers
titulo: Cupons de desconto (vouchers) das ofertas
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    cupom,
    cupom de desconto,
    voucher,
    código promocional,
    desconto,
    criar cupom,
    limite de usos,
    desconto máximo,
    valor mínimo do pedido,
    válido até,
    cupom expirado,
    cupom não funciona,
    usos do cupom,
    excluir cupom,
    BEMVINDO10,
  ]
fontes:
  - frontend/src/app/(dashboard)/ofertas/cupons/page.tsx
  - frontend/src/app/(dashboard)/ofertas/cupons/offer-vouchers.ts
  - backend/src/application/use-cases/voucher/voucher-offer.ts
  - backend/src/application/use-cases/voucher/voucher.service.ts
  - backend/src/modules/offer/offer-checkout.service.ts
  - backend/src/modules/offer/offer-subscribe.service.ts
  - docs/business-rules.md (Cupom (voucher) em oferta)
---

# Cupons de desconto (vouchers) das ofertas

**Objetivo**: criar códigos de desconto que o comprador digita no checkout.

## Pré-requisitos

- Conta aprovada com pelo menos uma oferta.

## Passo a passo

1. **Ofertas** > botão **Cupons** (rota `/ofertas/cupons`, título **Cupons das ofertas**).
2. Clique em **Criar cupom** (diálogo **Criar cupom**; há também o botão **Ofertas** para voltar à lista) e preencha:
   - **Código** (ex.: BEMVINDO10). Fica em maiúsculas. Não pode ser alterado depois.
   - **Descrição (opcional)**.
   - **Tipo de desconto**: **Percentual** ou **Valor fixo**.
   - **Desconto (%)** ou **Desconto (R$)**.
   - **Limite de usos (opcional)**.
   - **Desconto máximo em R$ (opcional)** (vale para desconto percentual).
   - **Valor mínimo do pedido em R$ (opcional)**.
   - **Válido a partir de** / **Válido até** (opcionais).
   - **Ofertas (nenhuma marcada vale para todas)**: interruptores "Aplicar a NOME".
3. **Salvar**. Toast "Cupom salvo".
4. Na tabela (**Cupom**, **Desconto**, **Ofertas**, **Usos**, **Validade**, **Status**, **Ativo**, **Ações**):
   - Interruptor **Ativo** liga/desliga.
   - **Usos** abre "Usos do cupom CÓDIGO" (Data, Cliente, Original, Desconto, Final).
   - **Editar**.
   - **Excluir**: "Excluir o cupom CÓDIGO? O histórico de usos também será apagado." Toast "Cupom excluído".

## Resultado/estados

Status do cupom: **Ativo**, **Desativado**, **Agendado** (ainda não começou), **Expirado**, **Esgotado**. Prioridade: desativado > expirado > esgotado > agendado > ativo.

- "Ofertas" mostra "Todas" ou as ofertas escolhidas; "Validade" mostra "Sem prazo" quando vazio.

## Regras e limites

- O cupom pertence a quem o criou e só vale em ofertas dessa pessoa.
- O desconto incide sobre o valor da venda (oferta mais bumps) **antes** das taxas e da divisão de coprodução.
- Em **assinatura**, vale só para o **primeiro ciclo**; **não vale** com período de teste.
- **Não vale** em upsell/downsell.
- Desconto que **zera** a cobrança é recusado.
- Percentual: máximo 100%. O "Desconto máximo em R$" limita o desconto percentual.
- O uso só é contado quando a cobrança é **paga**, uma vez por transação. Cobrança recusada, pendente ou com falha não consome o limite.
- Ofertas de plataforma podem limitar canal; o painel envia sem restrição de canal.
- O cupom vale só dentro da validade (**Válido a partir de** / **Válido até**; o fim vale até 23:59:59 do dia).

## Erros e mensagens comuns

Painel:

- "Informe o código do cupom." / "Informe um desconto maior que zero." / "O desconto percentual não pode passar de 100%."
- "O limite de usos é inválido." / "O desconto máximo é inválido." / "O valor mínimo do pedido é inválido." / "O limite de usos deve ser um número inteiro."
- "O fim da validade não pode ser anterior ao início."
- "Não foi possível salvar o cupom." / "Não foi possível excluir o cupom." / "Não foi possível carregar os cupons." / "Não foi possível carregar os usos."
- "Código de voucher já existe" -> escolha outro código.
- "Desconto percentual não pode passar de 100%".

Comprador no checkout:

- "Voucher não encontrado ou inválido" -> código errado ou cupom desativado.
- "Voucher ainda não está válido" -> antes de "Válido a partir de".
- "Voucher expirado" -> depois de "Válido até".
- "Voucher atingiu o limite de uso" -> esgotado.
- "Valor mínimo do pedido para este voucher é R$ X" -> pedido abaixo do mínimo.
- "Voucher não é válido para esta oferta" -> cupom restrito a outras ofertas.
- "Voucher não válido para este canal".
- "Cupom não vale para upsell/downsell"; "Cupom não vale para ofertas com período de teste"; "O cupom não pode zerar a cobrança; use um desconto menor"; "Código do voucher não informado".

## Perguntas frequentes

**O cupom não funciona, o que verifico?** Está **Ativo**? Dentro da validade? Não esgotou? A oferta está marcada em **Ofertas** (ou nenhuma marcada)? O valor atinge o mínimo? É assinatura com teste grátis ou upsell (não vale)?

**Posso fazer um cupom de 100%?** Não: desconto que zera a cobrança é recusado.

**O cupom vale para toda a assinatura?** Só para o primeiro ciclo.

**O limite de usos conta quando o comprador só gera o PIX?** Não, só conta quando o pagamento é aprovado.

**Posso mudar o código do cupom?** Não. Crie outro.

**Excluir o cupom apaga o histórico?** Sim. Prefira desativar pelo interruptor **Ativo** se quiser guardar o histórico.

**O comprador vê o desconto antes de pagar?** Sim, o checkout valida e mostra o novo valor sem consumir o uso.

## Quando escalar para humano

- Cupom válido recusado repetidamente no checkout.
- Uso contado sem pagamento aprovado (ou não contado após aprovação).
- Cupom em oferta de plataforma bloqueado por canal.

## Lacunas/incertezas

- Existe uma capacidade de integração (PAGATG) que cria cupons por API com `offerCodes`; não é fluxo do painel e não foi detalhada.
