---
id: notificacoes-venda-web-push
titulo: Notificações de venda aprovada (Web Push)
persona: vendedor
area: conta-acesso
palavras_chave:
  [
    notificações,
    notificação de venda,
    push,
    web push,
    ativar notificações,
    venda aprovada,
    aviso de venda,
    desativar notificações,
    navegador incompatível,
    permissão de notificações,
    celular,
    alerta,
  ]
fontes:
  - frontend/src/components/notifications/SalePushControl.tsx
  - frontend/src/lib/sale-push.ts
  - frontend/src/components/layout/navbar.tsx
  - backend/src/modules/sale-push/sale-push.controller.ts
  - docs/client-push.md
  - docs/business-rules.md
---

# Notificações de venda aprovada (Web Push)

## Objetivo

Receber um aviso no aparelho quando uma venda é aprovada, mesmo com o painel fechado.

## Pré-requisitos

- Conta de cliente aprovada.
- Navegador compatível com notificações em segundo plano (site em HTTPS).
- Permitir notificações quando o navegador pedir.

## Passo a passo

1. Entre no painel. No topo (barra superior) clique em **Ativar notificações de venda**.
2. O navegador pede permissão; clique em permitir (o pedido só aparece depois do seu clique).
3. Toast "Notificações de venda ativadas".
4. Para parar: clique em **Desativar notificações**. Toast "Notificações desativadas neste dispositivo".
   O botão vale por aparelho/navegador: ative em cada um que quiser usar.

## Resultado/estados

- Texto do botão: "Verificando notificações…" (carregando), "Ativar notificações de venda" ou "Desativar notificações".
- A notificação diz "Venda aprovada" e ao clicar abre `/transacoes`.
- Só a primeira aprovação de cada venda gera aviso; vendas antigas e importações históricas não avisam.
- Não contém dados pessoais do comprador, só a venda e o valor.

## Regras e limites

- Exclusivo para clientes aprovados; administradores não usam.
- Navegador e sistema precisam permitir execução em segundo plano; fechar totalmente o navegador ou bloquear permissões pode atrasar ou impedir o aviso.
- Ao sair da conta ("Sair") ou entrar em outra, o aparelho é descadastrado automaticamente.
- Se o navegador for incompatível, o botão mostra a dica "Navegador incompatível com Web Push".
- Se o serviço de notificações não estiver configurado no servidor, a ativação falha.

## Erros e mensagens comuns

- "Permissão de notificações não concedida. Revise as permissões do navegador." -> permissão negada -> libere notificações para o site nas configurações do navegador.
- "Este navegador não oferece notificações em segundo plano. Use um navegador compatível com HTTPS." -> navegador/ambiente sem suporte.
- "Não foi possível alterar notificações" + motivo -> falha na ativação/desativação; tente de novo.
- "Não foi possível consultar notificações: Tente novamente ao ativar notificações." -> falha ao ler o estado.
- "Notificações não configuradas" -> serviço indisponível no servidor -> suporte.
- "Notificações exclusivas para clientes aprovados" / "Conta precisa estar aprovada" -> conta não aprovada.
- "Não foi possível desativar este dispositivo. Tente novamente." -> falha ao remover; repita.
- Ao sair: "Não foi possível sair - Tente novamente para remover notificações deste dispositivo antes de sair."

## Perguntas frequentes

**Como ativo o aviso de venda aprovada?** Botão "Ativar notificações de venda" no topo do painel e permitir no navegador.

**Não aparece o botão no meu celular.** O texto aparece só em telas maiores; no celular o botão mostra o ícone de sino.

**Ativei e não recebo.** Verifique permissão do site no navegador, economia de bateria do celular e se o navegador não foi totalmente encerrado.

**Preciso ativar em cada aparelho?** Sim, é por dispositivo.

**Como desativo?** Clique em "Desativar notificações".

**O aviso mostra dados do comprador?** Não, só a venda e o valor.

**Recebo aviso das vendas antigas?** Não, só de novas aprovações.

## Quando escalar para humano

- "Notificações não configuradas".
- Notificações ativadas, permissões corretas, e nenhum aviso após várias vendas.

## Lacunas/incertezas

- Não há garantia de entrega (depende de navegador, sistema e provedor de push).
