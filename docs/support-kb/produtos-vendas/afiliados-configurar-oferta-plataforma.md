---
id: afiliados-configurar-oferta-plataforma
titulo: Configurar afiliados da oferta ou da plataforma (comissão por venda indicada)
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    afiliado,
    programa de afiliados,
    comissão,
    percentual global,
    comissão nas renovações,
    link base,
    código do afiliado,
    aff,
    ref,
    adicionar afiliado,
    comissão de afiliado,
    afiliados da oferta,
    afiliados da plataforma,
    percentual do afiliado,
    parceiro de vendas,
  ]
fontes:
  - frontend/src/components/participations/components/GeneralSettings.tsx
  - frontend/src/components/participations/components/RenewalsField.tsx
  - frontend/src/components/participations/components/LinkBaseField.tsx
  - frontend/src/components/participations/components/PersonEditorDialog.tsx
  - frontend/src/features/affiliates/affiliates.ts
  - backend/src/modules/affiliate/affiliate.ts
  - backend/src/modules/affiliate/affiliate.service.ts
  - backend/src/modules/affiliate/affiliate-capture.ts
  - docs/afiliados.md
  - docs/business-rules.md (Afiliados por plataforma e oferta)
---

# Configurar afiliados da oferta ou da plataforma

**Objetivo**: permitir que outras contas indiquem vendas e ganhem comissão, só quando a venda é feita com o código delas.

> Não confundir com o **programa de indicação de contas** (`/afiliados`, link `?ref=` no cadastro): veja `afiliados-indicacao-de-contas-legado`.

## Pré-requisitos

- Dono aprovado da oferta/plataforma (ou administrador), em sessão de usuário.
- A oferta precisa estar ligada a uma **plataforma ativa** (oferta pessoal, sem plataforma, não aceita afiliados).
- O afiliado precisa ter **conta cliente ativa e aprovada**.

## Passo a passo

1. Abra **Participações** (ver `participacoes-coproducao-afiliados-visao-geral`).
2. **Adicionar pessoa**, escolha a conta e ligue **Afiliado · Produto**. Informe o **Percentual**; em branco usa "Padrão global" (placeholder "Usar padrão global").
3. Em **Configurações gerais** defina:
   - **Percentual global dos afiliados**: vale para quem não tem percentual próprio ("Vale para quem não tem percentual próprio.").
   - **Comissão nas renovações**: **Todas as renovações** ("Todas as renovações geram comissão.") ou **Só a primeira compra** ("Só a primeira compra gera comissão."). Na oferta existe também **Usar a da plataforma**.
   - Na plataforma: **Links base** (ex.: `https://sualoja.com.br`, deve ser HTTPS; use **Adicionar link base** para cadastrar até 10) para gerar o link pronto com `?aff=CÓDIGO` de cada um.
4. **Salvar**. O código do afiliado é gerado ao salvar; depois aparece em **Editar pessoa** com os botões **Copiar código** e **Copiar link**.
5. Entregue ao afiliado o código ou link; ele deve ser usado na compra (`aff` na URL do checkout).

## Resultado/estados

- Venda com código válido: comissão = parte inteira inferior do líquido após taxas × percentual, paga pelo dono. Estados da comissão: **Pendente** (em mediação), **Creditada**, **Revertida** (estorno/chargeback).
- O dono vê no detalhe da venda a "Comissão paga ao afiliado" e o código (nunca o e-mail do afiliado); o líquido do dono já desconta a comissão.
- Código inválido, desconhecido, removido da lista, ou afiliado igual ao dono/comprador: a venda segue normal, **sem comissão e sem erro**.

## Regras e limites

- Percentual do mais forte ao mais fraco: pessoa na oferta, global da oferta, pessoa na plataforma, global da plataforma. Sem percentual em nenhum nível, não há comissão.
- Plataforma e oferta **somam** (união das listas); a mesma pessoa vale pelo percentual da oferta.
- Percentual de 0,01% a 100% (mínimo 1 ponto-base); 0 não vale.
- Afiliado + coprodutores <= 100% do líquido; a mesma pessoa não recebe duas partes (vence a regra mais específica; empate fica com o coprodutor).
- Máximo de 200 afiliados por configuração.
- Renovação usa a configuração da primeira venda; mudar a opção depois só vale para novas assinaturas. Com "Só a primeira compra", renovações não pagam comissão.
- Código: 3 a 40 caracteres (`A-Z a-z 0-9 _ -`), único por pessoa e plataforma, gerado pelo servidor; não é o e-mail.
- Vale em toda compra da plataforma (oferta, assinatura, renovação e API); afiliado de oferta só vale naquela oferta.
- Ebook (`EBOOK_V1`) tem acerto próprio; esta configuração não se aplica a ele.
- Nada é retroativo.

## Erros e mensagens comuns

- "Informe um e-mail válido para cada afiliado." / "O proprietário não pode ser afiliado da própria venda." / "O mesmo afiliado não pode aparecer duas vezes."
- "Cada percentual deve ser maior que 0% e no máximo 100%." / "O percentual global deve ser maior que 0% e no máximo 100%."
- "Informe o percentual do afiliado ou o percentual global." / "Afiliado sem percentual próprio exige percentual global" (servidor).
- "O link base deve ser uma URL https válida." / "Link base deve usar HTTPS" / "Link base inválido".
- "Afiliados exigem uma oferta vinculada a uma plataforma ativa" -> oferta sem plataforma.
- "Afiliado deve ter uma conta cliente ativa e aprovada" / "Conta de afiliado indisponível".
- "Proprietário ou afiliado duplicado".
- "Afiliados restritos ao proprietário aprovado ou administrador" (403).
- "Configuração alterada por outra sessão. Recarregue antes de salvar." (409)
- "Opção de renovação obrigatória na plataforma" (API).
- Soma de 100%: ver mensagens em `participacoes-coproducao-afiliados-visao-geral`.

## Perguntas frequentes

**Como o afiliado recebe o link dele?** Pelo dono: em **Editar pessoa** há **Copiar código** e **Copiar link**. O afiliado também vê o código e o link em **Relatórios** (ver `afiliado-ver-comissoes`).

**A comissão sai do meu líquido?** Sim, da sua parte; o comprador paga o mesmo.

**A comissão vale nas renovações?** Depende de **Comissão nas renovações** (Todas ou Só a primeira compra).

**Por que o afiliado não recebeu em uma venda?** Código ausente/errado, afiliado removido da lista, comprador com o mesmo e-mail do afiliado, ou afiliado igual ao dono. Nesses casos a venda segue sem comissão.

**Preciso de plataforma para ter afiliados?** Sim para ofertas; a oferta precisa estar ligada a uma plataforma ativa.

**Posso ter afiliado e coprodutor ao mesmo tempo?** Sim, até somar 100% do líquido.

**Mudei o percentual; vale para quem já assinou?** Não; assinaturas existentes mantêm a configuração da primeira venda.

## Quando escalar para humano

- Venda com código válido sem comissão e sem causa aparente.
- Soma acima de 100% por configuração legada recusando vendas (409).
- Pedido de comissão retroativa.

## Lacunas/incertezas

- A forma exata de anexar `aff` ao checkout de oferta (parâmetro de URL `aff`/`ref`) segue o contrato de tracking; o botão **Copiar link** só aparece quando há link base de plataforma configurado; com mais de um link base, ele abre um pop-up com um botão de copiar para cada link.
