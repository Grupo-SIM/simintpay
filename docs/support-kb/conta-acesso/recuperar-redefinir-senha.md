---
id: recuperar-redefinir-senha
titulo: Esqueci a senha e redefinir por e-mail
persona: vendedor
area: conta-acesso
palavras_chave:
  [
    esqueci a senha,
    esqueci senha,
    recuperar senha,
    redefinir senha,
    resetar senha,
    link de redefinição,
    link expirou,
    não chegou e-mail,
    nova senha,
    trocar senha esquecida,
  ]
fontes:
  - frontend/src/app/(auth)/esqueci-senha/page.tsx
  - frontend/src/app/(auth)/redefinir-senha/page.tsx
  - backend/src/application/use-cases/auth/forgot-password.use-case.ts
  - backend/src/application/use-cases/auth/reset-password.use-case.ts
  - backend/src/application/dtos/auth/reset-password.dto.ts
---

# Esqueci a senha / redefinir senha

## Objetivo

Criar uma nova senha quando a atual foi esquecida, usando um link enviado por e-mail.

## Pré-requisitos

Acesso ao e-mail cadastrado na conta.

## Passo a passo

1. No `/login`, clique em **Esqueceu a senha?** (ou acesse `/esqueci-senha`, "Recuperar senha").
2. Informe o **E-mail** cadastrado e clique em **Enviar link de redefinição**.
3. Aparece "Verifique seu e-mail". Abra o e-mail (confira o spam) e clique no link.
4. A página `/redefinir-senha` ("Nova senha") abre. Preencha **Nova senha** e **Confirmar nova senha** (ícone de olho para ver) e clique em **Redefinir senha**.
5. Aparece "Senha redefinida - Faça login com sua nova senha." e você é levado ao `/login`.

## Resultado/estados

- Mensagem após enviar: "Se o e-mail informado estiver cadastrado, enviamos um link para você redefinir sua senha. O link expira em 1 hora."
- A tela é igual exista ou não o e-mail (por segurança).
- Link usado uma vez deixa de funcionar (a troca de senha invalida o link).

## Regras e limites

- Link vale **1 hora**.
- Nova senha: mínimo de **6 caracteres**.
- Link de uso único.
- Sem o parâmetro do link, a página mostra "Link inválido" com o botão "Solicitar novo link".

## Erros e mensagens comuns

- "Informe seu e-mail." -> campo vazio.
- "Não foi possível enviar o e-mail agora. Tente novamente em instantes." -> erro do servidor ao pedir o link.
- "Link inválido. Solicite uma nova redefinição." / "Link inválido: O link de redefinição é inválido ou está incompleto." -> link cortado ou sem token -> peça outro.
- "A nova senha deve ter pelo menos 6 caracteres." -> senha curta.
- "As senhas não coincidem." -> confirmação diferente.
- "Link de redefinição inválido ou expirado. Solicite um novo." -> passou 1 hora, já usado ou link alterado -> solicite novamente.
- "Não foi possível redefinir a senha." -> falha genérica.

## Perguntas frequentes

**Não chegou o e-mail de redefinição.** Veja o spam. O e-mail só é enviado se o endereço estiver cadastrado; confira se é o mesmo do cadastro. Peça um novo após alguns minutos.

**O link diz expirado.** Vale 1 hora e só funciona uma vez; peça outro em `/esqueci-senha`.

**Quantos caracteres a senha precisa ter?** No mínimo 6.

**Posso usar essa tela se perdi a senha temporária?** Sim, é o caminho recomendado.

**Quero trocar a senha sabendo a atual.** Use Configurações > Alterar Senha (fluxo "alterar senha logado").

**Usei o link e continuo sem entrar.** Digite a nova senha no login; se falhar, peça um novo link.

## Quando escalar para humano

- E-mail correto que nunca recebe o link depois de várias tentativas.
- Cliente sem acesso ao e-mail cadastrado (troca de e-mail exige suporte).
