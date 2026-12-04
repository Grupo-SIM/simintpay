---
id: oferta-criar-compra-unica
titulo: Criar uma oferta de compra única (link de pagamento avulso)
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    criar oferta,
    criar link de pagamento,
    link de pagamento avulso,
    vender produto,
    compra única,
    cobrança única,
    nome da oferta,
    valor da oferta,
    parcelas,
    parcelamento,
    modelo rápido,
    pré-visualizar checkout,
    novo link,
    como vender,
  ]
fontes:
  - frontend/src/app/(dashboard)/ofertas/criar/page.tsx
  - frontend/src/app/(dashboard)/ofertas/components/OfferFormScreen.tsx
  - frontend/src/app/(dashboard)/ofertas/offer-form.ts
  - frontend/src/app/(dashboard)/ofertas/offers.ts
  - backend/src/modules/offer/offer.service.ts
  - backend/src/modules/offer/offer.validator.ts
  - backend/src/application/helpers/client-rules.helper.ts
---

# Criar uma oferta de compra única

**Objetivo**: gerar um link de checkout para vender algo uma vez só (PIX, cartão de crédito ou débito). É o equivalente ao antigo "link de pagamento".

## Pré-requisitos

- Conta de cliente aprovada.
- Saber o valor e quais meios de pagamento quer aceitar.
- Opcional: escolher uma plataforma (ver `oferta-plataforma-e-titular`).

## Passo a passo

1. Menu **Ofertas** (`/ofertas`) > botão **Criar oferta** (rota `/ofertas/criar`). A tela se chama **Criar oferta**.
2. Seção **Básico**:
   - **Nome da oferta** (obrigatório, até 120 caracteres). Ex.: "Mentoria individual".
   - **Descrição** (opcional, até 1000 caracteres).
   - **Modelo rápido**: clique em um cartão para pré-preencher os campos. Opções: **Link de pagamento** (cobrança única com PIX, crédito ou débito; 12x), **Assinatura** (cartão recorrente) e **Boleto**. Aparece "Modelo aplicado com sucesso." O modelo só preenche campos; você ajusta tudo abaixo.
   - **Plataforma** (opcional para clientes comuns).
3. Seção **Preço e pagamento**:
   - **Valor** (obrigatório, em R$).
   - **Máximo de parcelas (crédito)**: 1x a 12x. Só habilita se **Cartão de crédito** estiver ligado.
   - **Meios de pagamento aceitos**: interruptores de **PIX**, **Cartão de crédito**, **Cartão de débito** e **Boleto**.
4. Seção **Recorrência**: deixe desligada (interruptor "Oferta recorrente") para compra única.
5. Seção **Funil** (opcional): order bump/upsell/downsell (ver `oferta-funil-order-bump-upsell`).
6. Seção **Validade e limites** (opcional): **Expira em** e **Máximo de usos**.
7. Bloco **Entrega** (opcional, expansível): URL de redirecionamento, mensagem do e-mail, PDFs e imagem (ver `oferta-entrega-arquivos-email`).
8. Botão **Pré-visualizar** (topo): mostra o checkout como o comprador verá, sem cobrar.
9. Botão **Participações** (topo): define coprodutores já na criação (ver `coproducao-configurar`).
10. Clique em **Salvar**. Toast "Oferta criada" e volta para a lista, onde está o **Link de checkout**.

## Resultado/estados

- A oferta nasce **Ativa**, com um código único gerado pelo sistema (não editável).
- O titular financeiro é você (ou a plataforma escolhida, se for dona dela).

## Regras e limites

- Nome: 1 a 120 caracteres. Descrição: até 1000.
- Valor mínimo: **não é fixo**. O sistema calcula o menor valor em que a venda cobre o custo da adquirente e deixa margem não negativa para a SimIntPay (ver `oferta-valor-minimo-e-meios-pagamento`).
- Parcelamento de 1x a 12x, só com cartão de crédito aceito. Com PIX, débito ou boleto a cobrança é sempre 1x. O adquirente pode limitar o máximo.
- Pelo menos um meio de pagamento é obrigatório.
- Compra única não aceita intervalo/repetições.
- Os juros do parcelamento e as taxas seguem a política financeira da plataforma/conta (ver `FAQ` de taxas na área financeira).
- Você não pode alterar código, taxas ou titular depois (titular só administrador).

## Erros e mensagens comuns

- "Informe o nome da oferta." -> nome vazio -> preencha.
- "O nome deve ter no máximo 120 caracteres." / "A descrição deve ter no máximo 1000 caracteres."
- "Informe o valor da oferta." -> valor zero ou vazio.
- "O valor mínimo é R$ X,XX" -> valor abaixo do piso calculado -> aumente o valor ou tire meios mais caros; o campo **Valor** fica marcado com o erro.
- "Selecione ao menos uma forma de pagamento." -> nenhum meio ligado.
- "O parcelamento deve ficar entre 1x e 12x." / "Parcelamento só é permitido com cartão de crédito" -> parcelas >1 sem crédito.
- "Meios não suportados pelo adquirente: ..." -> a plataforma/adquirente não aceita aquele meio.
- "Selecione um titular ou uma plataforma válida para continuar." -> falta escolher destino (administradores, ou conta com várias plataformas).
- "Sua conta está em análise. Aguarde a aprovação para criar links e planos." -> conta não aprovada.
- "Não foi possível salvar a oferta." -> falha genérica.
- "A oferta foi criada, mas a co-produção não foi salva. Configure-a novamente." -> a oferta existe; reabra **Participações** na lista e salve de novo.

## Perguntas frequentes

**Qual a diferença entre Link de pagamento, Assinatura e Boleto no "Modelo rápido"?** São só atalhos que preenchem meios de pagamento e recorrência. A oferta salva é sempre uma "oferta"; o "tipo" é consequência dos campos.

**Qual o valor mínimo para vender?** Depende dos meios aceitos e das taxas da sua plataforma; o sistema informa o valor exato na mensagem "O valor mínimo é R$ ...". Não existe um número fixo.

**Posso cobrar em 12x?** Sim, ligando **Cartão de crédito** e escolhendo até 12x em **Máximo de parcelas (crédito)**, se o adquirente permitir.

**Como testo o checkout antes de publicar?** Use **Pré-visualizar**. Não gera cobrança.

**Onde copio o link depois de criar?** Em **Ofertas**, coluna **Link de checkout**.

**Preciso escolher plataforma?** Para clientes comuns é opcional. Sem plataforma, a venda é sua, pessoal.

## Quando escalar para humano

- "Token do gateway não configurado" ou "Meios não suportados pelo adquirente" para plataformas que deveriam funcionar.
- Valor mínimo que parece incoerente com as taxas contratadas.
- Conta aprovada que continua bloqueada de criar.

## Lacunas/incertezas

- O texto do checkout público (o que o comprador vê) é de outra área (`comprador-checkout`).
