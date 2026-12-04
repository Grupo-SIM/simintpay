---
id: dados-conta-documento
titulo: Meus dados, perfil e cadastro de CPF/CNPJ
persona: vendedor
area: conta-acesso
palavras_chave:
  [
    meu perfil,
    meus dados,
    perfil,
    configurações,
    alterar nome,
    alterar e-mail,
    trocar e-mail,
    cadastrar CPF,
    cadastrar CNPJ,
    documento,
    CPF não pode ser alterado,
    dados cadastrais,
    receber vendas,
    solicitar saque documento,
  ]
fontes:
  - frontend/src/app/(dashboard)/configuracoes/perfil/page.tsx
  - frontend/src/app/(dashboard)/configuracoes/meu-perfil/page.tsx
  - backend/src/application/use-cases/settings/update-document.use-case.ts
  - backend/src/presentation/controllers/settings.controller.ts
---

# Meus dados, perfil e CPF/CNPJ

## Objetivo

Consultar os dados da conta e, se ainda não houver, cadastrar o CPF ou CNPJ.

## Pré-requisitos

Estar logado.

## Passo a passo

Rota: `/configuracoes/perfil` (título "Configurações"; `/configuracoes/meu-perfil` redireciona para cá). Menu lateral: **Configurações**.

1. No cartão **Dados da Conta** ("Informações cadastradas (somente leitura)") veja **Nome**, **E-mail** e **CPF/CNPJ**.
2. Se a conta **não tem** documento, o campo CPF/CNPJ vira um formulário. Digite o número (a máscara é automática) e clique em **Salvar**.
3. Toast "Documento cadastrado - Seu CPF/CNPJ foi salvo com sucesso." e a página recarrega.

## Resultado/estados

- Com documento: aparece formatado e bloqueado.
- Sem documento: aviso "Cadastre seu CPF ou CNPJ para receber vendas e solicitar saques. Não pode ser alterado depois."

## Regras e limites

- Nome e e-mail são somente leitura na tela; "Os dados cadastrais não podem ser alterados aqui."
- O botão Salvar só habilita com 11 dígitos (CPF) ou 14 dígitos (CNPJ).
- Documento só pode ser cadastrado uma vez; depois, só o suporte altera.
- Não pode haver outra conta ativa com o mesmo CPF/CNPJ.

## Erros e mensagens comuns

- "Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido" -> quantidade de dígitos errada.
- "Sua conta já possui um documento cadastrado. Entre em contato com o suporte para alterar." -> tentativa de trocar o documento.
- "Já existe uma conta com este CPF" / "Já existe uma conta com este CNPJ" -> documento usado por outra conta ativa -> suporte.
- "Erro ao salvar documento." -> falha genérica.

## Perguntas frequentes

**Como altero meu nome ou e-mail?** A tela mostra esses dados só para leitura. Peça a alteração ao suporte.

**Posso mudar meu CPF/CNPJ?** Não, depois de salvo só o suporte altera.

**Por que preciso cadastrar CPF/CNPJ?** Para receber vendas e solicitar saques.

**Digitei o CPF e o botão Salvar não ativa.** Precisa de 11 dígitos (CPF) ou 14 (CNPJ).

**Diz que já existe conta com este CPF.** Outra conta ativa usa o documento; fale com o suporte.

**Onde fica o "Meu perfil"?** Menu lateral Configurações; abre direto em `/configuracoes/perfil`.

## Quando escalar para humano

- Alteração de nome, e-mail ou documento.
- Documento "já existente" em conta que o cliente não reconhece.

## Notas técnicas

Existe API para atualizar nome/e-mail (`PUT /configuracoes/perfil`), mas a tela atual não oferece edição.
