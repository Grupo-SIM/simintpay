---
id: admin-criar-conta
titulo: Criar conta de cliente diretamente (admin)
persona: atendente-admin
visibilidade: interno
area: admin/contas
palavras_chave:
  [
    criar conta,
    criar-conta,
    conta avulsa,
    CPF,
    CNPJ,
    senha gerada,
    cliente SimIntPay,
    admin master,
  ]
fontes:
  - frontend/src/app/(dashboard)/admin/criar-conta/page.tsx
  - frontend/src/app/(dashboard)/admin/contas/page.tsx
  - frontend/src/app/(dashboard)/admin/contas/_components/CriarContaTab.tsx
  - frontend/src/app/(dashboard)/admin/contas/components/CreateAccountDialog.tsx
  - backend/src/presentation/controllers/admin.controller.ts
---

# Criar conta de cliente diretamente (admin)

**Objetivo**
Abrir uma conta de cliente sem passar pela solicitação de cadastro. A conta nasce já aprovada, com carteira zerada.

**Pré-requisitos**

- Papel ADMIN.
- E-mail do cliente e CPF (11 dígitos) ou CNPJ (14 dígitos), ainda não cadastrados.

## Passo a passo

1. Acesse `/admin/contas` e clique no botão "Criar conta" (a rota `/admin/criar-conta` redireciona para `/admin/contas?tab=criar-conta`, que abre o diálogo). O diálogo diz "Cadastre credenciais e documento do novo cliente."
2. Preencha "E-mail" (obrigatório).
3. Digite uma senha ou use "Gerar senha"; "Copiar" copia a senha ("Senha copiada"). O botão de olho mostra/oculta.
4. Escolha "CPF" ou "CNPJ" e informe o documento (máscara 000.000.000-00 ou 00.000.000/0000-00).
5. Clique em "Criar conta agora". Toast: "Conta criada!" com "Conta criada para <e-mail>."
6. A API usada é `POST /admin/criar-conta` com `{ email, password, cpf | cnpj }`.

## Resultado/estados

- Usuário criado com nome provisório igual à parte do e-mail antes do `@`, `clientStatus = APPROVED`, carteira com saldo 0 e saldo bloqueado 0.
- A conta é vinculada às contas de plataformas externas que tenham o mesmo CPF/CNPJ.
- Resposta: mensagem "Conta do cliente criada com sucesso (Conta Avulsa)".
- A senha definida pelo admin precisa ser repassada ao cliente por canal seguro; o chatbot nunca deve pedir ou repetir senhas.

## Regras e limites

- Obrigatório informar CPF ou CNPJ.
- E-mail, CPF e CNPJ devem ser únicos.
- A conta nasce como cliente SimIntPay APROVADO para que taxas individuais (`CLIENT:<email>`/`USER:<id>`) possam ser aplicadas.
- Conta de administração não é dona de plataformas; para o cliente ter plataforma, criar a plataforma depois (ver `admin-plataformas-donos`).

## Erros e mensagens comuns

- "Informe o e-mail." -> campo vazio -> preencher.
- "Gere ou informe uma senha." -> senha vazia -> usar "Gerar senha".
- "CPF inválido. Informe os 11 dígitos." / "CNPJ inválido. Informe os 14 dígitos." -> documento com quantidade errada de dígitos.
- "Informe CPF ou CNPJ" (400) -> API sem documento.
- "Já existe um usuário com este e-mail" (409) -> conta existente.
- "Já existe um usuário com este CPF" / "...com este CNPJ" (409) -> documento duplicado; localizar a conta existente em `/admin/contas`.
- "Erro ao criar conta. Tente novamente." -> falha genérica.

## Perguntas frequentes

1. **Preciso aprovar depois?** Não, já nasce aprovada.
2. **O cliente já tem saldo?** Não, zero.
3. **Posso criar com CPF e CNPJ juntos?** O formulário usa um ou outro.
4. **O cliente precisa trocar a senha?** O código não força troca; recomende que ele a altere (ver Lacunas).
5. **Dá para criar conta administrativa por aqui?** Não; a conta nasce como cliente.

## Quando escalar

- Conflito de documento entre contas diferentes, erro persistente de criação ou necessidade de mesclar contas: engenharia.

## Lacunas/incertezas

- Não foi verificado se há fluxo de troca obrigatória de senha no primeiro acesso.
