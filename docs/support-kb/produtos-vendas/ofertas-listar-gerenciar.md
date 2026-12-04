---
id: ofertas-listar-gerenciar
titulo: Ver, filtrar, ativar e desativar suas ofertas
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    ofertas,
    minhas ofertas,
    listar ofertas,
    link de pagamento,
    link de checkout,
    copiar link,
    desativar oferta,
    ativar oferta,
    pausar venda,
    status da oferta,
    esgotada,
    expirada,
    onde fica meu link,
    filtro de ofertas,
  ]
fontes:
  - frontend/src/app/(dashboard)/ofertas/page.tsx
  - frontend/src/app/(dashboard)/ofertas/components/OfferListing.tsx
  - frontend/src/app/(dashboard)/ofertas/components/OfferFiltersBar.tsx
  - frontend/src/app/(dashboard)/ofertas/offers.ts
  - frontend/src/app/(dashboard)/ofertas/offer-filters.ts
  - backend/src/modules/offer/offer-list.ts
  - backend/src/modules/offer/offer.service.ts
---

# Ver, filtrar, ativar e desativar suas ofertas

**Objetivo**: encontrar uma oferta (o que antes eram "links de pagamento", "links de assinatura", "boletos" e "planos"), copiar o link de checkout, ver quantas vezes foi usada e ativar ou desativar a venda.

> Hoje tudo o que o vendedor vende é uma **oferta**. Links de pagamento, links de assinatura, boleto e plano PIX viraram tipos de oferta (ver `links-legados-e-plano-pix`).

## Pré-requisitos

- Conta de cliente **aprovada**. Conta em análise não consegue listar nem criar ofertas.
- Estar logado no painel.

## Passo a passo

1. No menu lateral, clique em **Ofertas** (rota `/ofertas`).
2. Use os filtros acima da tabela:
   - **Nome ou código**: busca por parte do nome ou do código da oferta.
   - **Status**: Todos, Ativa, Inativa, Esgotada, Expirada.
   - **Meio de pagamento**: Todos, PIX, Cartão de crédito, Cartão de débito, Boleto.
   - **Recorrência**: Todas, Compra única, Automática no cartão, PIX a cada ciclo.
   - Plataforma (filtro por plataforma, quando você tem plataformas).
   - **Dono do link**: aparece só para administradores.
3. Na tabela, as colunas são: **Nome** (com o código embaixo), **Data de criação**, **Preço**, **Recorrência**, **Meios**, **Plataforma**, **Status**, **Usos**, **Link de checkout** e **Ações**.
4. Em **Link de checkout**, use o botão de abrir (abre o checkout em nova aba e copia o link) ou o botão de copiar. Aparece o aviso "Link copiado".
5. Em **Ações**:
   - Lápis (**Editar**): abre a edição da oferta.
   - **Participações**: abre coprodução e afiliados (ver `participacoes-coproducao-afiliados-visao-geral`).
   - Botão de energia **Desativar**: o primeiro clique pede confirmação ("Desativar esta oferta? Confirme em até 3 segundos."); clique de novo (ícone de visto) para confirmar.
   - Botão de energia **Ativar**: reativa uma oferta desativada, sem confirmação.
6. Botões do topo: **Cupons**, **Assinantes** e **Criar oferta**.

## Resultado/estados

Status mostrado na coluna **Status** (a ordem de prioridade é desativada > expirada > esgotada > ativa):

- **Ativa**: o link de checkout vende normalmente.
- **Inativa**: você desativou. O checkout deixa de mostrar a oferta ("Oferta não encontrada").
- **Expirada**: a data "Expira em" já passou.
- **Esgotada**: o número de usos chegou ao "Máximo de usos".
- Coluna **Usos**: mostra "usos / limite" (ex.: 3 / 10) ou só o número quando é ilimitado.
- Toasts: "Oferta desativada" e "Oferta ativada".

## Regras e limites

- Cliente só vê as próprias ofertas. Administrador vê todas (e a coluna **Dono do link**).
- A lista é paginada de 20 em 20, da mais nova para a mais antiga.
- Desativar **não apaga** a oferta nem cancela assinaturas já existentes; só impede novas compras. Compras e entregas já feitas continuam.
- O link de checkout tem o formato `https://checkout.simintermediacoes.com/?oferta=CÓDIGO` (domínio configurável no ambiente). O código da oferta nunca muda.

## Erros e mensagens comuns

- "Não foi possível carregar as ofertas." -> falha temporária de rede/servidor -> clique em **Tentar novamente**.
- "Não foi possível alterar o status. Tente novamente." -> falha ao ativar/desativar -> tente de novo; se persistir, escalar.
- "Nenhuma oferta encontrada" (tabela vazia) -> filtros aplicados demais ou ainda não criou ofertas -> limpe os filtros.
- "Sua conta está em análise. Aguarde a aprovação para criar links e planos." -> conta ainda não aprovada.

## Perguntas frequentes

**Onde estão meus links de pagamento?** Em **Ofertas**. Cada linha tem o **Link de checkout** para copiar.

**Como pauso as vendas de um produto?** Clique no botão de energia (**Desativar**) na linha da oferta e confirme. Para voltar a vender, clique em **Ativar**.

**Desativei a oferta. Quem já comprou perde o acesso?** Não. Desativar só bloqueia novas compras. Assinaturas existentes seguem o ciclo delas (veja `assinantes-pausar-retomar`).

**Minha oferta aparece como "Esgotada". Como vender de novo?** Edite a oferta e aumente (ou limpe) o **Máximo de usos**.

**Minha oferta aparece como "Expirada".** Edite e altere ou limpe o campo **Expira em**.

**Posso excluir uma oferta?** Não existe exclusão no painel; só desativar.

## Quando escalar para humano

- Oferta ativa que o comprador vê como "não encontrada" sem motivo aparente (status, validade e usos ok).
- Conta aprovada mas o painel diz que está em análise.
- Oferta que sumiu da lista (pode ter sido movida de titular/plataforma por administrador).

## Lacunas/incertezas

- O filtro por plataforma existe no código (`plataforma`), mas o rótulo exato da UI não foi confirmado.
