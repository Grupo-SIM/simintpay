---
id: admin-plataformas-donos
titulo: Plataformas e donos (criar, transferir, desativar, excluir) - visão admin
persona: atendente-admin
visibilidade: interno
area: admin/plataformas
palavras_chave:
  [
    plataforma,
    dono,
    owner,
    transferir plataforma,
    tag,
    desativar plataforma,
    excluir plataforma,
    tag reservada,
    tag corporativa,
    carteira compartilhada,
    ownedPlatforms,
  ]
fontes:
  - backend/src/presentation/controllers/platforms.controller.ts
  - backend/src/application/services/platforms.service.ts
  - frontend/src/components/platforms/CreatePlatformForm.tsx
  - frontend/src/components/platforms/PlatformManager.tsx
  - docs/business-rules.md
  - docs/product-ownership.md
---

# Plataformas e donos (visão admin)

**Objetivo**
Cadastrar e manter plataformas (produtos) e seus donos. Plataforma só existe após cadastro explícito, sempre com um dono (conta cliente ativa).

**Pré-requisitos**

- Dono: conta cliente ativa, separada da administração. Admin cria para qualquer dono; cliente cria só para si.

## Passo a passo

1. Cliente ou admin abre o gerenciador de plataformas e usa "Criar plataforma" (dialog "Nova plataforma"; "Nova plataforma herda regras e custos padrão da SimIntPay."), com "Nome" e tag.
2. API `POST /platforms` com `{ tag, name, ownerUserId? }` (`ownerUserId` só admin; admin deve informá-lo).
3. Editar: `PATCH /platforms/:tag` (nome, `isActive`, adquirente `DOM`, `absorbCustomerInterest`; transferir dono só admin com `ownerUserId`).
4. Excluir: `DELETE /platforms/:tag` (dono ou admin). Com histórico vinculado dá conflito; **desative** via PATCH.
5. Listagens: `GET /platforms` (admin vê todas; cliente só as suas), `GET /platforms/owned` (sempre as do usuário), `GET /platforms/acquirers`.
6. Taxas/juros da plataforma: ver `admin-taxas-politica-financeira`. Participações: botão "Participações".

## Resultado/estados

- Tags reservadas: `GLOBAL`, `SIMINTPAY`, `CLIENT:<email>` (contextos financeiros, não plataformas). Tags corporativas exigem admin.
- Tags de plataformas Delivery são derivadas do nome (ex.: "Zero Grau" -> `ZERO-GRAU`), sem sufixo; colisão com outro dono retorna conflito.
- Uma pessoa pode ter várias plataformas e todas compartilham a **mesma carteira** (`walletScope=shared-owner`).
- Plataforma/dono inativo deixa de autenticar integrações.
- Transferir dono não reemite token nem transfere histórico: transações antigas ficam com o titular original.

## Regras e limites

- Administração SimIntPay não possui plataformas; dono administrativo é rejeitado.
- Atlas e Áreaflix pertencem ao Grupo SIM (conta cliente separada).
- Nome, e-mail, documento, webhook ou posse de token não criam plataforma, dono ou usuário.
- Exclusão não altera carteiras nem lançamentos.
- Sessão de integração (token) não cria, edita nem exclui plataforma.

## Erros e mensagens comuns

- "Tag inválida ou reservada" (400) -> usar outra tag.
- "Tag corporativa reservada ao administrador" (403).
- "Nome obrigatório" (400).
- "Somente administrador pode atribuir outro dono" (403) / "Somente administrador pode transferir plataforma" (403).
- "Informe a conta cliente proprietária da plataforma" (400) -> admin esqueceu o dono.
- "Dono deve ser uma conta cliente ativa, separada da administração" (400).
- "Plataforma já cadastrada" (409).
- "Plataforma possui histórico vinculado; desative-a em vez de excluir" (409).
- "Plataforma não cadastrada" (404). "Plataforma pertence a outro usuário" (403). "Conta inativa" (403). "Exige sessão de usuário" (403).

## Perguntas frequentes

1. **Posso mudar a tag depois?** Não há edição de tag no PATCH; plataformas já vinculadas preservam tag.
2. **Transferi a plataforma; o novo dono vê as vendas antigas?** Não, histórico fica com o titular original.
3. **Cliente quer excluir plataforma com vendas.** Desativar.
4. **Saldo é por plataforma?** Não; a carteira é do usuário. Relatórios mostram saldo atribuído por plataforma (projeção).
5. **Quem pode ser dono?** Cliente ativo não administrativo.

## Quando escalar

- Transferência, associação retroativa de histórico, tag errada ou plataformas corporativas: admin master/engenharia.

## Lacunas/incertezas

- Edição de tag não foi encontrada no código lido.
