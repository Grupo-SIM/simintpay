---
id: admin-gerenciar-usuarios
titulo: Gerenciar contas (inativar, reativar, excluir, acessar como, carteira, exportar)
persona: atendente-admin
visibilidade: interno
area: admin/usuarios
palavras_chave:
  [
    inativar conta,
    reativar conta,
    excluir permanentemente,
    acessar como,
    marcar empresa,
    carteira,
    saldo,
    exportar CSV,
    admin master,
    login desativado,
  ]
fontes:
  - frontend/src/app/(dashboard)/admin/contas/_components/UsuariosTab.tsx
  - frontend/src/app/(dashboard)/admin/contas/components/AccountPlatformsButton.tsx
  - frontend/src/app/(dashboard)/admin/usuarios/page.tsx
  - backend/src/presentation/controllers/admin.controller.ts
---

# Gerenciar contas no painel admin

**Objetivo**
Orientar o atendente/admin nas ações sobre contas já existentes em `/admin/contas` (a rota `/admin/usuarios` redireciona para `/admin/contas?tab=usuarios`).

**Pré-requisitos**

- Papel ADMIN. Várias ações exigem **admin master**: editar lead, inativar, excluir permanentemente, acessar como outro usuário.

## Passo a passo

1. Abra `/admin/contas`. Use a busca ("Nome, CPF ou e-mail...") e o filtro "Todas as plataformas".
2. Colunas: Nome, Contato, Empresa, Plataformas, Vinculado, Ações. Status: "Ativo" / "Inativo" / "Excluída permanentemente".
3. Ações por ícone na coluna "Ações":
   - **Excluir** (na prática inativar): diálogo "Inativar conta". Escolha o alvo: todas as plataformas do mesmo CPF/CNPJ ("O acesso sai de todas as plataformas deste CPF/CNPJ e o login é desativado.") ou só uma plataforma ("Só a plataforma escolhida é afetada. Havendo outras ativas, o login continua funcionando."). Confirmar -> toast "Conta inativada" (texto: "O saldo foi preservado."). API `DELETE /admin/usuarios/:id`.
   - **Reativar**: diálogo "Reativar conta" -> toast "Conta reativada" ("O saldo voltou intacto."). API `POST /admin/usuarios/:id/reativar`.
   - **Excluir permanente**: diálogo "Excluir permanentemente" -> "Conta excluída permanentemente". API `DELETE /admin/usuarios/:id/permanente`.
   - **Acessar como**: gera token para ver o painel como o usuário. API `POST /admin/usuarios/:userId/acessar-como`.
   - **Carteira**: abre painel "Carteira" com "Saldo total", "Disponível", "Bloqueado" e "Saldo por plataforma".
   - **Marcar como empresa**: toast "Movido para Clientes". API `PATCH /admin/usuarios/:userId/marcar-empresa` com `{ isCompany }`.
4. "Exportar CSV": diálogo "Exportar CSV" ("Escolha o escopo e o período."), escopo "Todas as plataformas" ou "Plataforma específica", período Mensal/Trimestral/Semestral/Anual; botão "Baixar CSV". Colunas incluem CPF/CNPJ, Plataformas, E-mail Simintpay, Data Cadastro, Escopo do saldo, Status do saldo, Status da carteira.
5. "Editar lead" (Nome, CPF/CNPJ, Conta Simintpay vinculada) -> "Dados atualizados" ("As informações foram salvas com sucesso."). API `PATCH /admin/usuarios/:id`.

## Resultado/estados

- Inativar é reversível e **não mexe no saldo**. O login (`User.isActive`) só cai quando nenhuma plataforma do usuário permanece ativa.
- Excluir permanentemente "inativa permanentemente" nas plataformas; não zera nem absorve valores.
- Conta direta (cliente avulso, sem entrada de plataforma) é inativada diretamente na conta.
- A ação "Carteira" mostra valor persistido; carteira de dono com várias plataformas é compartilhada (`walletScope=shared-owner`).

## Regras e limites

- Inativar/reativar/purgar/acessar-como/editar lead: somente admin master.
- Excluir permanente é bloqueado se há saldo externo não reconciliado.
- O que o cliente vê: conta inativa não consegue autenticar nem integrar (plataforma/dono inativo deixa de autenticar integrações).
- O bot nunca executa nem promete estas ações.

## Erros e mensagens comuns

- "Somente admin master pode editar leads" / "...pode excluir contas" / "...pode excluir contas permanentemente" / "...pode acessar como outro usuário" (403) -> usuário admin sem perfil master -> acionar admin master.
- "Usuário não encontrado" (404) -> id inválido/removido.
- "Conta já está inativa neste escopo" (400) -> já inativada -> nada a fazer.
- "Saldo externo não reconciliado; purga bloqueada sem absorver ou zerar valores" (409) -> há saldo em plataforma externa não conciliado -> engenharia/financeiro reconciliar antes.
- "Escolha qual plataforma será afetada" (botão desabilitado) -> selecionar o alvo.
- Toasts "Erro ao inativar", "Erro ao reativar", "Erro ao excluir", "Erro ao salvar", "Erro ao exportar" com "Tente novamente." -> falha temporária.

## Perguntas frequentes

1. **Inativei por engano; perco o saldo?** Não, o saldo é preservado e volta intacto ao reativar.
2. **Cliente com várias plataformas: inativar uma derruba o login?** Não, só se não restar nenhuma plataforma ativa.
3. **Dá para ver o painel do cliente?** Sim, "Acessar como" (admin master); é ação sensível, registre o motivo.
4. **Excluir permanente apaga transações?** O código lido não apaga histórico de transações; trata-se de inativação permanente (ver Lacunas).
5. **Como saber o saldo do cliente?** Ação "Carteira".
6. **O que é "Marcar empresa"?** Move a conta para a lista de Clientes (empresa) — classificação, não altera aprovação nem titularidade.

## Quando escalar

- Qualquer necessidade de acesso como outro usuário sem ser admin master, saldo divergente, purga bloqueada, ou pedido de exclusão de dados (LGPD): engenharia/admin master.

## Lacunas/incertezas

- Efeito exato de "Excluir permanente" sobre dados pessoais não foi detalhado no código lido.
