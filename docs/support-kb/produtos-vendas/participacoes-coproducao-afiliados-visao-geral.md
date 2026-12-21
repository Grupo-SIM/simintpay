---
id: participacoes-coproducao-afiliados-visao-geral
titulo: Botão Participações - coprodução e afiliados numa tela só
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    participações,
    dividir vendas,
    sócio,
    parceiro,
    coprodução e afiliados,
    quem recebe parte da venda,
    adicionar pessoa,
    dono recebe,
    soma 100%,
    rascunho,
    salvar participações,
    configurações gerais,
    herdado da plataforma,
    limite de 100%,
    conflito de versão,
    recarregar configuração,
  ]
fontes:
  - frontend/src/components/participations/ParticipationsButton.tsx
  - frontend/src/components/participations/ParticipationsDialog.tsx
  - frontend/src/components/participations/ParticipationsEditor.tsx
  - frontend/src/components/participations/components/PersonEditorDialog.tsx
  - frontend/src/components/participations/components/GeneralSettings.tsx
  - frontend/src/features/participations/validate.ts
  - frontend/src/features/participations/joint.ts
  - docs/afiliados.md
  - docs/coproduction.md
---

# Botão Participações: coprodução e afiliados numa tela só

**Objetivo**: dividir parte das vendas de uma oferta (ou de toda uma plataforma) com outras pessoas, como **coprodutor** (parte do líquido de toda venda) ou **afiliado** (comissão só nas vendas que ele trouxe).

## Pré-requisitos

- Ser o dono aprovado da oferta/plataforma (ou administrador). Token de integração não configura participações.
- As pessoas a incluir precisam ter **conta cliente ativa e aprovada** na SimIntPay.

## Passo a passo

1. Na lista **Ofertas**, clique no ícone **Participações** (dica: "Participações: co-produção e afiliados") da oferta; ou, dentro da edição da oferta, o botão **Participações** no topo; ou, em **Plataformas**, o botão equivalente da plataforma.
2. Abre o diálogo **Participações** ("Defina quem recebe parte das vendas desta oferta." / "...de toda a plataforma.").
3. Barra de totais: mostra o total (coprodutores mais o maior afiliado) e "Dono recebe X%". Acima de 100% o botão Salvar fica bloqueado.
4. Botão **Adicionar pessoa**: escolha a conta em **Pessoa** (busca "Pesquisar contas por nome ou e-mail") e ligue o que ela recebe: **Coprodutor · Produto** ("Parte do líquido da venda.") e/ou **Afiliado · Produto** ("Comissão sobre o líquido das vendas indicadas."). Administradores veem também **Coprodutor · SimIntPay** e **Afiliado · SimIntPay** (ver `afiliado-margem-simintpay`).
5. Em cada pessoa use **Editar** ou **Remover** (a remoção só vale depois de salvar: "Pessoa removida do rascunho - Salve as participações para aplicar.").
6. Bloco **Configurações gerais** (Expandir/Minimizar): **Percentual global dos afiliados**, **Comissão nas renovações** e, na plataforma, os **links base**. Em oferta, escolha **Usar padrão da plataforma** ou **Configuração própria** para a coprodução.
7. Clique em **Salvar**. Toast "Participações salvas". O diálogo continua aberto.

## Resultado/estados

- Cada parte (Co-produção, Afiliados, SimIntPay) é salva em sequência; se uma falhar, o aviso diz o que já foi salvo ("Já salvo: ... Falhou em ...").
- Conflito (outra pessoa salvou antes): aparece o botão **Recarregar configuração**, que troca o rascunho pela versão do servidor ("Configuração recarregada").
- Ao criar uma oferta nova, o botão só edita um rascunho de coprodutores (**Aplicar coprodutores**); afiliados ficam disponíveis depois que a oferta existe.

## Regras e limites

- Base: **líquido após taxas**. Cada beneficiário recebe a parte inteira inferior em centavos; o dono fica com o restante.
- Coprodutor + afiliado somados não podem passar de **100%** do líquido (no pior caso, contando a mesma pessoa uma vez). Vale para co-produção e afiliados em conjunto.
- A mesma pessoa não aparece duas vezes e o dono não pode ser coprodutor nem afiliado da própria venda.
- Na **plataforma**, a soma também vale para as ofertas dela que já têm coprodução ou afiliados.
- Mudanças só valem para vendas futuras; vendas e assinaturas já feitas não são recalculadas.
- Coprodução em oferta: **substitui** a da plataforma quando "Configuração própria" (inclusive lista vazia = sem repasse); "Usar padrão da plataforma" herda. Afiliados: plataforma e oferta **somam**.
- Detalhes: `coproducao-configurar` e `afiliados-configurar-oferta-plataforma`.

## Erros e mensagens comuns

- "A mesma pessoa não pode aparecer duas vezes."
- "Esta pessoa já está na lista. Edite a entrada existente."
- "Ative ao menos uma participação."
- "Coprodução e afiliação somam X% do líquido (...), Y% acima de 100%. Reduza os percentuais para salvar."
- "Afiliado somado à co-produção não pode ultrapassar 100% do líquido" / "A soma de coprodutores e afiliados chegaria a ...% do líquido, ...% acima do limite de 100%" (servidor).
- "Na plataforma, a soma também vale para as ofertas que já têm co-produção ou afiliados." (dica após erro de 100% na plataforma)
- "Configuração alterada por outra sessão. Recarregue antes de salvar." -> clique em **Recarregar configuração**.
- "Co-produção herdada da plataforma: os percentuais de coprodutor do rascunho não serão aplicados." (aviso)
- "Não foi possível carregar a co-produção." / "...os afiliados." / "Não foi possível identificar sua sessão. Entre novamente para configurar as participações."
- "Co-produção exige sessão de usuário" -> uso de token de integração.

## Perguntas frequentes

**Qual a diferença entre coprodutor e afiliado?** Coprodutor recebe em **toda** venda do produto. Afiliado só recebe nas vendas feitas com o código dele.

**Quem paga a comissão?** Sai da parte do dono da oferta; o comprador paga o mesmo.

**Posso dar 100% a alguém?** O máximo individual é 100%, mas a soma total não pode passar de 100% (o dono ficaria com 0).

**Adicionei a pessoa mas ela não aparece nas vendas antigas.** Só vale para vendas novas.

**Não encontro a conta da pessoa.** Ela precisa ter conta cliente aprovada e ativa; a busca é por nome ou e-mail.

**Perdi a edição ao fechar o diálogo.** O rascunho só vale depois de **Salvar**.

## Quando escalar para humano

- Soma ultrapassa 100% por configuração antiga e a venda foi recusada (409).
- Pessoa aprovada que não aparece na busca.
- Pedido de dividir vendas passadas (não existe repasse retroativo).

## Lacunas/incertezas

- O texto exato do botão de salvar pode ser "Salvar" (confirmado) e o ícone de Participações é só ícone na lista.
