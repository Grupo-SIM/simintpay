---
id: oferta-plataforma-e-titular
titulo: Plataforma e titular da oferta (para quem vai o dinheiro)
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    plataforma,
    escolher plataforma,
    titular,
    dono da oferta,
    proprietário,
    destino financeiro,
    selecione uma plataforma,
    vender para si,
    conta com várias plataformas,
    dono do link,
    admin cria oferta,
    plataforma opcional,
  ]
fontes:
  - frontend/src/app/(dashboard)/cliente/components/ProductPlatformSection.tsx
  - frontend/src/components/product-platforms/PlatformSelect.tsx
  - frontend/src/app/(dashboard)/ofertas/components/OfferFormScreen.tsx
  - backend/src/modules/offer/offer.service.ts
  - docs/product-ownership.md
  - docs/business-rules.md
---

# Plataforma e titular da oferta

**Objetivo**: entender quem recebe o dinheiro de uma oferta e quando é preciso escolher uma plataforma.

## Pré-requisitos

- Criando ou editando uma oferta.

## Passo a passo

1. Na seção **Básico** do formulário aparece o bloco **Plataforma** (campo "Selecione uma plataforma").
2. **Cliente comum**: escolher plataforma é **opcional** ("Escolher uma plataforma é opcional."). Passe o mouse em "O que é uma plataforma?": "Plataforma serve para organizar vendas relacionadas. Cada uma pode ter suas próprias regras de taxas e repasse de juros, e aparece separada na tela de relatório."
3. **Administrador**: precisa escolher um proprietário ou uma plataforma: "Escolha entre um proprietário ou uma plataforma para definir o destino financeiro do produto."
4. Na edição, o seletor só aparece se você puder reatribuir (administrador, oferta já em plataforma, ou você tem plataformas selecionáveis). Se aparecer só o texto "Plataforma NOME", ela está fixa.

## Resultado/estados

- Sem plataforma: venda da própria conta do titular.
- Com plataforma: vai para o dono daquela plataforma, com as taxas e política dela, e aparece separada nos relatórios.

## Regras e limites

- O titular financeiro da oferta é quem está na oferta, não quem a criou. Permissão de operar uma plataforma não transfere os recebíveis a quem criou.
- Cliente comum pode vender para si sem plataforma, mesmo tendo várias plataformas.
- Administrador não vende "para a própria conta administrativa": deve escolher um titular não administrativo ativo ou uma plataforma cadastrada.
- Membro vinculado a uma plataforma pode **criar** ofertas para o dono, mas não vê nem edita o que criou (só o titular ou admin).
- Dono de plataforma move a oferta para outra plataforma sua ou de volta para a conta pessoal; só administrador reatribui titular.
- Cobranças passadas mantêm o titular da época; só vendas futuras seguem o novo destino.
- Afiliados exigem oferta ligada a uma plataforma ativa (ver `afiliados-configurar-oferta-plataforma`).
- O cupom sobre ofertas de plataforma pode restringir canal (`allowedChannels`).

## Erros e mensagens comuns

- "Selecione um titular ou uma plataforma válida para continuar." -> escolha vazia/inválida (admin ou conta com mais de um destino).
- "Selecione a plataforma/usuário da oferta." (ao pré-visualizar) -> mesma causa.
- "Titular não autorizado" -> tentativa de filtrar/editar oferta de outra conta.
- Criação financeira sem escolha de plataforma é rejeitada quando a conta possui vários produtos/plataformas (regra do backend).

## Perguntas frequentes

**Preciso criar uma plataforma para vender?** Não. Sem plataforma você vende como conta pessoal.

**Qual a vantagem da plataforma?** Taxas/juros próprios e relatórios separados; também é pré-requisito para afiliados.

**Criei a oferta e o dinheiro foi para outra pessoa.** O destino é o titular/plataforma escolhidos. Peça a um administrador para conferir; mudar titular depois só vale para vendas futuras.

**Meu funcionário criou ofertas e não consigo vê-las.** Ofertas criadas por membro ficam com o dono da plataforma como titular; só o titular vê/edita.

**Posso trocar a plataforma de uma oferta depois?** Sim, se for dono das plataformas.

## Quando escalar para humano

- Oferta caiu em titular/plataforma errado.
- Pedido de transferência histórica de saldo ou de produtos (exige revisão administrativa; não é feito pelo painel).
- Conta sem documento ou com pendências de titularidade.

## Lacunas/incertezas

- A tela exata para dono de plataforma com várias plataformas (rótulos do seletor) não foi totalmente mapeada.
