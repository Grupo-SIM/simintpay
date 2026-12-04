---
id: cobrancas-a-pagar
titulo: Cobranças geradas para a sua conta (cobranças a pagar à SimIntPay)
persona: vendedor
area: financeiro
palavras_chave:
  - cobranças
  - cobrança pendente
  - cobrança vencida
  - pagar agora
  - bolinha vermelha cobranças
  - débito na minha conta
  - fatura simintpay
  - cobrança paga
  - cobrança cancelada
  - minhas cobranças
fontes:
  - frontend/src/app/(dashboard)/cobrancas/page.tsx
  - frontend/src/components/layout/sidebar.tsx
  - backend/src/presentation/controllers/admin.controller.ts
---

# Cobranças a pagar

## Objetivo

Mostrar as cobranças que a SimIntPay (administração) gerou para a sua conta e permitir pagar pelo link de pagamento.

## Pré-requisitos

- Conta de vendedor/cliente. O item **Cobranças** não aparece para administradores (eles usam **Admin > Cobranças**).

## Passo a passo

1. Menu lateral, **Cobranças** (`/cobrancas`). Uma bolinha vermelha no menu indica cobranças pendentes.
2. Se houver pendentes, aparece o aviso: "Você tem N cobrança(s) pendente(s), totalizando R$ X.".
3. Na tabela veja **Descrição**, **Vencimento**, **Valor**, **Status** e **Pagamento**.
4. Para pagar, clique em **Pagar agora**; abre o checkout em nova aba.
5. Depois de pagar, a cobrança muda para **Paga** automaticamente (a baixa é feita ao recarregar a lista, ao detectar a transação aprovada do link).

## Resultado/estados

- **Pendente**: aguardando pagamento.
- **Vencida**: estava pendente e passou da data de vencimento.
- **Paga**: pagamento confirmado.
- **Cancelada**: cancelada pela administração.
- Sem cobranças: "Você não tem cobranças.".

## Regras e limites

- Só aparecem cobranças do tipo "a pagar" geradas para a sua conta pela administração; você não cria cobranças por esta tela.
- O botão **Pagar agora** só existe para cobranças não pagas e não canceladas que tenham link de pagamento. Cobranças antigas sem link recebem o link automaticamente ao abrir a lista.
- A marcação de paga/cancelada manual é só do administrador.
- Vencida é só um aviso visual: depende da data de vencimento e do status Pendente.
- Esta tela não é a de cobranças que você faz aos seus clientes (para isso use links de pagamento/ofertas).
- Cobranças podem estar relacionadas a débitos lançados na conta pela administração; se a sua dúvida for sobre o motivo da cobrança, a descrição é a única informação exibida.

## Erros e mensagens comuns

| Mensagem                                 | Causa                                              | Solução                                     |
| ---------------------------------------- | -------------------------------------------------- | ------------------------------------------- |
| "Você não tem cobranças."                | Nenhuma cobrança gerada.                           | Nada a fazer.                               |
| "Não autenticado"                        | Sessão expirada.                                   | Entrar novamente.                           |
| Botão "Pagar agora" ausente (mostra "—") | Cobrança sem link de pagamento, paga ou cancelada. | Recarregar; se pendente sem botão, escalar. |

## Perguntas frequentes

**P: O que é essa cobrança que apareceu na minha conta?**
R: É uma cobrança gerada pela administração SimIntPay para a sua conta. A descrição indica o motivo. Se não reconhecer, escale para humano.

**P: Paguei e continua Pendente.**
R: Aguarde alguns minutos e recarregue a página; a baixa é automática quando a transação do link é aprovada. Persistindo, escale com o comprovante.

**P: A bolinha vermelha no menu some quando?**
R: Quando a cobrança é paga (ou cancelada).

**P: Posso pagar com Pix ou cartão?**
R: Sim, o checkout aberto em "Pagar agora" apresenta as formas de pagamento disponíveis.

**P: Cobrança vencida tem multa?**
R: O código não aplica multa automática nesta tela; consulte o suporte.

## Quando escalar para humano

- Cobrança desconhecida ou considerada indevida.
- Pagamento realizado e cobrança não baixada.
- Pedido de cancelamento ou negociação de cobrança.

## Lacunas/incertezas

- Regras de multa/juros por atraso e de bloqueio de conta por cobrança vencida não aparecem no código desta tela.
- Origem (motivo) das cobranças é definida pelo admin e não é detalhada ao vendedor.
