---
id: plataformas-criar-gerenciar
titulo: Criar, selecionar e excluir minhas plataformas
persona: vendedor
area: conta-acesso
palavras_chave:
  [
    plataformas,
    criar plataforma,
    nova plataforma,
    minha loja,
    excluir plataforma,
    apagar plataforma,
    trocar de plataforma,
    tag da plataforma,
    plataforma inativa,
    várias plataformas,
    dono da plataforma,
    coprodução somente leitura,
  ]
fontes:
  - frontend/src/app/(dashboard)/plataformas/page.tsx
  - frontend/src/components/platforms/PlatformManager.tsx
  - frontend/src/components/platforms/PlatformPickerModal.tsx
  - frontend/src/components/platforms/PlatformSelectionHeader.tsx
  - frontend/src/components/platforms/CreatePlatformForm.tsx
  - backend/src/presentation/controllers/platforms.controller.ts
  - backend/src/application/services/platforms.service.ts
  - docs/business-rules.md
---

# Criar, selecionar e excluir plataformas

## Objetivo

Uma plataforma é o cadastro de uma loja/produto do vendedor. Cada plataforma tem suas regras, taxas e juros ao comprador, e agrupa vendas e relatórios.

## Pré-requisitos

Conta de cliente aprovada e ativa. Rota: `/plataformas` (menu lateral **Plataformas**, visível para clientes).

## Passo a passo

**Criar**

1. Abra **Plataformas**. A página se chama "Plataformas" ("Gerencie suas plataformas e consulte plataformas compartilhadas em coprodução, somente leitura.").
2. Clique no botão de plataformas no topo (janela "Plataformas": "Selecione uma plataforma para gerenciar suas regras e taxas.").
3. Clique em **Criar plataforma**. Aparece "Nova plataforma".
4. Digite o **Nome** (ex.: "Minha loja"). O identificador (tag) é gerado automaticamente a partir do nome.
5. Clique em **Criar plataforma**. Toast: "Plataforma criada - Regras e taxas padrão aplicadas."

**Selecionar:** na janela "Plataformas", use "Pesquisar plataformas" e clique na desejada.

**Excluir:** na janela, ao lado da plataforma, clique no ícone de lixeira ("Excluir NOME") e confirme em "Excluir permanentemente esta plataforma?". Toast "Plataforma excluída".

**Configurações da plataforma:** botão **Configurações** (ver fluxo de credenciais e webhook).

## Resultado/estados

- Nova plataforma herda regras e custos padrão da SimIntPay; depois ajuste os juros cobrados dos compradores.
- Plataforma desativada aparece como "NOME (Inativa)".
- Plataformas de coprodução ou afiliação aparecem em modo **somente leitura**, sem Configurações nem exclusão.
- Sem plataformas: "Nenhuma plataforma cadastrada. Crie sua primeira plataforma para associar produtos."

## Regras e limites

- Nome obrigatório.
- Identificador: letras e números separados por hífen, começando por letra, de 2 a 50 caracteres (acentos removidos, maiúsculas). Nome que começa com número recebe prefixo "PLATAFORMA-".
- Não pode repetir identificador de plataforma já cadastrada.
- Tags reservadas (GLOBAL, SIMINTPAY, de uso interno) não podem ser usadas.
- Você pode ter várias plataformas; a carteira (saldo) é única por dono e compartilhada entre elas.
- Plataforma com histórico vinculado (vendas etc.) não pode ser excluída; deve ser desativada.
- Dono e transferência de plataforma só pela administração.

## Erros e mensagens comuns

- "Plataforma já cadastrada" -> identificador igual existente -> mude o nome.
- "Tag inválida ou reservada" / "Tag corporativa reservada ao administrador" -> nome gera tag proibida -> outro nome.
- "Nome obrigatório" -> nome vazio.
- "Plataforma possui histórico vinculado; desative-a em vez de excluir" -> há vendas -> peça desativação ao suporte.
- "Plataforma pertence a outro usuário" / "Acesso negado" -> não é sua plataforma.
- "Não foi possível carregar plataformas." + "Tentar novamente" -> falha de rede.
- Toast "Não foi possível criar" / "Não foi possível excluir" + motivo.
- Botão Criar desabilitado -> nome vazio ou tag inválida.

## Perguntas frequentes

**Como crio uma plataforma?** Plataformas > botão de seleção > Criar plataforma > informe o Nome.

**Posso ter mais de uma plataforma?** Sim.

**Por que não consigo excluir uma plataforma?** Se já tem vendas ou histórico, só pode ser desativada; fale com o suporte.

**Meu saldo é separado por plataforma?** Não, a carteira é do usuário e compartilhada entre suas plataformas.

**Vejo uma plataforma que não criei.** É coprodução ou afiliação; só leitura.

**Posso mudar o identificador depois?** A tela não oferece edição de tag.

**A plataforma aparece como Inativa.** Foi desativada; peça reativação ao suporte.

## Quando escalar para humano

- Desativar, reativar ou transferir plataforma.
- Excluir plataforma com histórico.
- Plataforma esperada não aparece na lista.

## Lacunas/incertezas

- Edição de juros ao comprador e simulações (Plataformas > editor de taxas) não estão neste arquivo; a tela mostra o editor após selecionar a plataforma.
- Quem desativa a plataforma (admin ou dono) não está claro na interface.
