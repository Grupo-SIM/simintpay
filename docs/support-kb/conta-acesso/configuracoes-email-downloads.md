---
id: configuracoes-email-downloads
titulo: Páginas Configurações E-mail e Downloads (em construção)
persona: vendedor
area: conta-acesso
palavras_chave:
  [
    configurações de e-mail,
    notificações por e-mail,
    downloads,
    baixar,
    arquivos,
    placeholder,
    página em branco,
    em construção,
  ]
fontes:
  - frontend/src/app/(dashboard)/configuracoes/email/page.tsx
  - frontend/src/app/(dashboard)/downloads/page.tsx
  - backend/src/presentation/controllers/settings.controller.ts
---

# Configurações > E-mail e Downloads

## Objetivo

Esclarecer que estas duas páginas ainda não têm funcionalidade para o usuário.

## Pré-requisitos

Estar logado.

## Passo a passo

- `/configuracoes/email` mostra o título "Configurações • E-mail" e o texto "Placeholder".
- `/downloads` mostra o título "Downloads" e o texto "Placeholder".
- Nenhuma delas aparece no menu lateral principal.

## Resultado/estados

Nada para configurar ou baixar nessas telas hoje.

## Regras e limites

- Não há opção na tela para ligar/desligar e-mails ou baixar arquivos.
- Comprovantes e relatórios são tratados em suas próprias áreas (Saques, Relatórios).

## Erros e mensagens comuns

Não há mensagens. Se o usuário vê "Placeholder", é o estado normal.

## Perguntas frequentes

**Como desligo os e-mails de notificação?** Não há opção funcional na tela atual; escale ao suporte.

**Onde baixo arquivos/materiais?** A página Downloads está vazia (placeholder).

**A página mostra "Placeholder", é erro?** Não, é uma página ainda sem conteúdo.

## Quando escalar para humano

- Pedido de parar e-mails ou receber materiais.

## Lacunas/incertezas

- A API tem preferência `emailNotifications`, mas a tela não a usa; confirmar o comportamento esperado com a equipe.
