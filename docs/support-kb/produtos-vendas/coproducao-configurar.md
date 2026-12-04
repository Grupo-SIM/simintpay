---
id: coproducao-configurar
titulo: Configurar coprodução (dividir o líquido das vendas com coprodutores)
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    coprodução,
    co-produção,
    coprodutor,
    sócio,
    dividir lucro,
    repasse,
    percentual do coprodutor,
    porcentagem,
    Aplicar coprodutores,
    herdar da plataforma,
    configuração própria,
    padrão da plataforma,
    desativar repasse,
    quanto cada um recebe,
  ]
fontes:
  - frontend/src/components/coproduction/CoproductionDraftDialog.tsx
  - frontend/src/components/coproduction/components/CoproductionForm.tsx
  - frontend/src/components/coproduction/components/CoproducerAccountSelect.tsx
  - frontend/src/features/coproduction/coproduction.ts
  - backend/src/modules/coproduction/coproduction.ts
  - backend/src/modules/coproduction/coproduction.service.ts
  - docs/coproduction.md
---

# Configurar coprodução

**Objetivo**: definir quem divide o líquido das vendas de uma oferta ou de toda uma plataforma, e em que percentual.

## Pré-requisitos

- Dono aprovado da oferta/plataforma (ou administrador), em sessão de usuário.
- Coprodutores com conta cliente aprovada e ativa, cadastrados na SimIntPay.

## Passo a passo

1. Abra o botão **Participações** (ver `participacoes-coproducao-afiliados-visao-geral`).
2. **Adicionar pessoa** > escolha a conta em **Pessoa** (busca por nome ou e-mail; placeholder "Ex: Ana ou ana@empresa.com.br").
3. Ligue **Coprodutor · Produto** e informe o **Percentual** (ex.: 25,50 = 25,5%).
4. Confira a barra de totais ("Dono recebe X%").
5. **Salvar**. Em oferta nova, o botão é **Aplicar coprodutores** e depois **Salvar** a oferta grava a divisão junto.
6. Em oferta existente, escolha se herda a plataforma: botões **Usar padrão da plataforma** ou **Configuração própria**.

## Resultado/estados

- Cada venda nova divide o líquido (após taxas) entre o dono e os coprodutores. Cada coprodutor recebe `floor(líquido × %)` em centavos; o dono recebe o restante, inclusive sobras.
- O coprodutor vê o valor em **Relatórios** (ver `coproducao-receber-como-coprodutor`). Estados do valor: **Creditado**, **Em mediação**, **Estornado**.
- Quando há repasse, a oferta pode exibir um selo de coprodução (dono ou coprodutor) na listagem do coprodutor, somente leitura.

## Regras e limites

- Percentual por pessoa: maior que 0% e até 100%; precisão de 0,01%.
- Soma de todos os coprodutores <= 100%; somada ao afiliado (pior caso), também <= 100%.
- Sem e-mail duplicado; o dono não pode ser coprodutor ("já recebe a participação restante").
- **Oferta**: "Configuração própria" substitui a da plataforma, inclusive lista vazia (desativa o repasse); "Usar padrão da plataforma" herda a da plataforma.
- **Plataforma**: só aceita configuração própria; cada empresa Delivery precisa de plataforma própria; plataforma historicamente compartilhada bloqueia participantes até regularização.
- No Delivery, a divisão é só sobre os itens (sem frete nem taxas).
- Configuração é versionada e atômica; salvar em paralelo gera conflito (409).
- Vendas já feitas, renovações e assinaturas existentes **não** são recalculadas; a renovação usa a divisão congelada na primeira venda.
- Mediação bloqueia o valor; estorno/chargeback revertem pelo valor original.
- Dados de coprodução nunca aparecem no checkout público.

## Erros e mensagens comuns

- "Informe um e-mail válido para cada coprodutor."
- "O proprietário já recebe a participação restante."
- "O mesmo coprodutor não pode aparecer duas vezes."
- "Cada participação deve ser maior que 0% e no máximo 100%."
- "A soma das participações não pode ultrapassar 100%."
- "Co-produção herdada da plataforma: troque para configuração própria nas configurações gerais para editar."
- "Herança não permite participantes próprios" / "E-mail inválido ou duplicado" / "Participação inválida" / "Modo de co-produção inválido" (API).
- "Produto não encontrado" (404) -> produto inexistente ou funcionalidade indisponível; **não** significa lista vazia.
- "O servidor retornou participações inválidas." -> falha técnica; escalar.

## Perguntas frequentes

**Como divido 50/50 com meu sócio?** Adicione o sócio como **Coprodutor · Produto** com 50% e salve; o dono recebe os outros 50%.

**Como paro de repassar?** Remova os coprodutores e salve (ou escolha "Configuração própria" com lista vazia para não herdar a plataforma).

**A divisão vale para assinaturas já ativas?** Não; a renovação segue a divisão da primeira venda.

**Meu sócio recebe sobre o valor bruto?** Não, sobre o **líquido após taxas**.

**Quando o sócio recebe?** Quando a venda é concluída (creditado na carteira). Se estiver em mediação fica bloqueado; estorno reverte.

**Posso ter coprodutor e afiliado juntos?** Sim; a soma máxima é 100% e a mesma pessoa não recebe duas partes na mesma venda.

## Quando escalar para humano

- Pedido de repasse retroativo ou correção de divisão em venda já feita.
- Plataforma "compartilhada historicamente" com bloqueio de participantes.
- Divergência de valores entre o relatório do coprodutor e o do dono.

## Lacunas/incertezas

- Coprodução nos antigos produtos (planos, links, boletos) foi encerrada com a migração; só `ofertas` e `plataformas` são suportados (plano 0023).
