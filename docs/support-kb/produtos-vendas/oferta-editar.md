---
id: oferta-editar
titulo: Editar uma oferta existente
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    editar oferta,
    alterar preço,
    mudar valor,
    mudar nome,
    limpar campo,
    alterar recorrência,
    mudar parcelas,
    trocar plataforma,
    expira em,
    máximo de usos,
    o que acontece com assinantes ao mudar preço,
    atualizar oferta,
  ]
fontes:
  - frontend/src/app/(dashboard)/ofertas/[id]/editar/page.tsx
  - frontend/src/app/(dashboard)/ofertas/components/OfferFormScreen.tsx
  - frontend/src/app/(dashboard)/ofertas/offer-form.ts
  - backend/src/modules/offer/offer.service.ts
---

# Editar uma oferta existente

**Objetivo**: mudar nome, valor, meios, recorrência, validade, limites, entrega, funil ou participações de uma oferta já criada.

## Pré-requisitos

- Ser o titular da oferta (ou administrador).
- Conta aprovada.

## Passo a passo

1. **Ofertas** > lápis **Editar** na linha da oferta (rota `/ofertas/[id]/editar`). A tela se chama **Editar oferta**.
2. Altere os campos desejados (mesmas seções da criação: **Básico**, **Preço e pagamento**, **Recorrência**, **Funil**, **Validade e limites**, **Entrega**).
3. Para **limpar** um campo opcional (ex.: **Expira em**, **Máximo de usos**, dias de teste), apague o conteúdo e salve: na edição o campo vazio remove o valor salvo.
4. Em **Número de cobranças**, vazio/0 significa "Até cancelar" (é a forma de remover um limite salvo).
5. **Salvar**. Toast "Oferta atualizada" / "Alterações salvas com sucesso.".
6. **Participações** salva por conta própria (não depende do botão Salvar da oferta).

## Resultado/estados

- Código e link de checkout **não mudam** com a edição.
- Campos não exibidos no formulário (como imagem e arquivos) são preservados; arquivos e imagem só mudam pelos botões de upload.
- Para reativar ou desativar a oferta, use a lista (ver `ofertas-listar-gerenciar`).

## Regras e limites

- Mesmas validações da criação (nome 1-120, descrição até 1000, valor >= piso, meios, parcelas 1-12, recorrência...). Ver `oferta-criar-compra-unica`, `oferta-criar-assinatura-recorrente`, `oferta-valor-minimo-e-meios-pagamento`.
- Voltar uma oferta recorrente para **compra única** limpa o intervalo e as repetições.
- A edição do **valor** exige conta aprovada.
- O titular e a plataforma só mudam se: você é administrador (pode trocar titular/plataforma), ou você é dono de plataforma e move a oferta para uma plataforma sua ou de volta para a conta pessoal. Cobranças já feitas mantêm o titular original; só vendas e ciclos futuros seguem o novo destino.
- Alterar o preço vale para novas compras. (Contratos de assinatura existentes guardam o valor contratado; ver Lacunas.)
- Bumps: só ofertas avulsas, ativas, do mesmo titular, e não a própria oferta.

## Erros e mensagens comuns

- "Oferta não encontrada" -> id errado ou oferta de outro titular.
- "Selecione um titular ou uma plataforma válida para continuar." -> o seletor de plataforma ficou inválido.
- "Titular não autorizado" / assertOwnership -> tentativa de mudar titular sem ser admin.
- "Uma oferta não pode ser bump de si mesma".
- "Bump deve referenciar ofertas avulsas existentes do mesmo titular".
- "Não foi possível salvar a oferta." -> falha genérica.
- Todas as mensagens de validação de preço/recorrência (ver arquivos citados).

## Perguntas frequentes

**Posso mudar o preço de uma oferta já vendida?** Sim; vale para novas compras. Cobranças já pagas não mudam.

**Mudei o preço de uma assinatura. Quem já assina paga o novo valor?** O código guarda o valor no contrato do assinante; a confirmação de reajuste automático dos contratos existentes não foi verificada. Em caso de dúvida do cliente, escalar.

**Como tiro a data de validade?** Edite, apague **Expira em** e salve.

**Como tiro o limite de usos?** Apague **Máximo de usos** e salve.

**O link muda quando edito?** Não.

**Posso mudar a oferta de plataforma?** Sim, se você for dono das plataformas envolvidas (ver `oferta-plataforma-e-titular`).

## Quando escalar para humano

- Mudança de titular/plataforma que o cliente não consegue fazer.
- Reajuste de preço que deveria (ou não deveria) alcançar assinantes existentes.
- Edição que perde dados (ex.: funil, e-mail) sem motivo.

## Lacunas/incertezas

- O plano 0023 diz que mudanças de preço em contratos existentes não foram verificadas; `OfferService.update` não toca em `BillingContract`.
