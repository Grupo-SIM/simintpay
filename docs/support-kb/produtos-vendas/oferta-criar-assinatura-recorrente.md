---
id: oferta-criar-assinatura-recorrente
titulo: Criar uma oferta de assinatura (cobrança recorrente)
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    assinatura,
    recorrência,
    cobrança recorrente,
    plano mensal,
    plano anual,
    renovação automática,
    cartão recorrente,
    PIX a cada ciclo,
    dias de teste,
    trial,
    teste grátis,
    número de cobranças,
    retentativa,
    carência,
    link de assinatura,
    mensalidade,
    assinar,
  ]
fontes:
  - frontend/src/app/(dashboard)/ofertas/components/OfferFormScreen.tsx
  - frontend/src/app/(dashboard)/ofertas/offer-form.ts
  - frontend/src/app/(dashboard)/ofertas/offers.ts
  - backend/src/modules/offer/offer.validator.ts
  - backend/src/modules/offer/offer-subscribe.service.ts
  - backend/src/modules/billing-core/cycle-policy.ts
  - backend/src/modules/billing-core/effective-renewal-mode.ts
---

# Criar uma oferta de assinatura (recorrente)

**Objetivo**: vender algo que se repete (semanal, mensal, anual...), com cobrança automática no cartão ou renovação por PIX a cada ciclo.

## Pré-requisitos

- Conta aprovada.
- Decidir o intervalo (ex.: a cada 1 mês) e se haverá teste grátis.

## Passo a passo

1. **Ofertas** > **Criar oferta** (`/ofertas/criar`). Dica: no **Modelo rápido**, clique em **Assinatura** (preenche cartão de crédito e débito, 1x, mensal).
2. Preencha **Nome da oferta** e **Valor** (valor de cada ciclo).
3. Em **Meios de pagamento aceitos**, deixe **Cartão de crédito** e/ou **Cartão de débito** ligados para cobrança automática. Sem cartão aceito (apenas PIX), a oferta vira "PIX a cada ciclo".
4. Seção **Recorrência**: ligue o interruptor "Oferta recorrente". Campos:
   - **A cada** (número) e **Unidade**: Dia(s), Semana(s), Mês(es), Ano(s).
   - **Número de cobranças**: vazio = "Até cancelar"; um número = total de ciclos (ao completar, a assinatura é encerrada).
   - **Dias de teste grátis**: vazio = "Sem teste".
   - **Dias entre retentativas**: se o cartão falhar, tenta de novo depois desses dias (padrão 3).
   - **Dias de carência**: quanto tempo a assinatura fica "Em atraso" antes de ser suspensa (padrão 7).
5. Preencha opcionais (validade, usos, entrega) e clique em **Salvar**.

## Resultado/estados

- O modo salvo é automático: com cartão aceito, **Automática no cartão** (`AUTO_CHARGE`); sem cartão, **PIX a cada ciclo** (`MANUAL_PAY`). Compra única aparece como **Compra única**.
- Na lista, a coluna **Recorrência** mostra, por exemplo, "A cada 1 mês(es) · Automática no cartão".
- Cada assinante vira um contrato visível em **Assinantes** (ver `assinantes-pausar-retomar`).
- Comprador que paga a primeira vez por PIX numa oferta "Automática no cartão" cai no pagamento manual a cada ciclo (recebe link para pagar).

## Regras e limites

- Recorrente exige **A cada** >= 1; **Número de cobranças**, dias de teste, retentativa e carência devem ser inteiros >= 0.
- Cobrança automática exige cartão aceito e adquirente que permita cobrar cartão salvo.
- **Boleto não é aceito em oferta recorrente** (mensagem no checkout: "Ofertas recorrentes não aceitam boleto; use cartão (cobrança automática) ou PIX (renovação por link)").
- Oferta com **dias de teste** exige cobrança automática com cartão tokenizado no navegador; cupom não vale com período de teste. No fim do teste, a primeira cobrança sai com o mesmo valor dos demais ciclos.
- Cupom em assinatura vale só no primeiro ciclo.
- Order bump/upsell/downsell só existem em oferta de compra única.
- O ciclo seguinte começa onde o anterior terminou: pagar atrasado não encurta nem estende o acesso contratado.
- Mudar preço/recorrência depois vale para novas assinaturas; contratos existentes mantêm o que foi contratado (ver `oferta-editar`).

## Erros e mensagens comuns

- "Informe o intervalo da recorrência." -> campo **A cada** vazio/zero.
- "O número de cobranças deve ser zero ou mais." / "Dias de teste deve ser zero ou mais." (idem retentativa, carência).
- "Cobrança automática exige cartão como meio aceito" -> ligue crédito ou débito.
- "O adquirente não permite cobrança automática em cartão salvo" -> adquirente da plataforma não suporta; usar PIX a cada ciclo ou falar com suporte.
- "Oferta sem renovação não aceita intervalo ou repetições" -> erro de API ao mandar recorrência numa compra única.
- No checkout: "Esta oferta não é recorrente; use a cobrança avulsa" e "Ofertas de assinatura ainda não têm checkout público; use uma oferta avulsa" (ver Lacunas).
- "Já existe uma assinatura encerrada para este e-mail nesta oferta; fale com o suporte para reativá-la" (comprador).

## Perguntas frequentes

**Como faço uma assinatura mensal?** Ligue **Oferta recorrente**, **A cada** 1, **Unidade** Mês(es), deixe **Número de cobranças** vazio.

**Como ofereço teste grátis?** Preencha **Dias de teste grátis**. O comprador cadastra o cartão e só é cobrado no fim do teste.

**Posso aceitar só PIX na assinatura?** Sim: desligue os cartões. Cada ciclo o comprador recebe um link para pagar por PIX, com lembretes por e-mail.

**O que acontece se o cartão do assinante recusar?** A assinatura fica "Em atraso", o sistema tenta de novo a cada "Dias entre retentativas" até acabar a carência; depois fica "Suspensa" (ver `assinatura-ciclo-atraso-renovacao`).

**Posso limitar o número de meses?** Sim, em **Número de cobranças**. Depois do último ciclo pago a assinatura é encerrada.

**Posso oferecer boleto em assinatura?** Não.

## Quando escalar para humano

- Assinante cobrado em duplicidade ou fora do ciclo.
- Adquirente que "não permite cobrança automática" quando o vendedor esperava que permitisse.
- Pedido de reativar assinatura encerrada.

## Lacunas/incertezas

- O backend de `POST /ofertas/public/:code/charge` responde "Ofertas de assinatura ainda não têm checkout público", mas existe a rota própria `.../subscribe` para assinaturas. Não foi confirmado até que ponto o checkout público de assinatura está liberado para todos os compradores.
- Pelo plano 0023, recorrência por cartão nunca foi validada na DOM real (nota de plano; pode estar desatualizada).
