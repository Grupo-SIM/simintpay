---
id: assinantes-pausar-retomar
titulo: Ver assinantes das ofertas, pausar e retomar assinaturas
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    assinantes,
    meus assinantes,
    lista de assinantes,
    pausar assinatura,
    retomar assinatura,
    assinatura em atraso,
    assinatura suspensa,
    próxima cobrança,
    ciclos pagos,
    dias guardados,
    cancelar assinatura,
    status da assinatura,
    filtrar assinantes,
    mensal anual,
  ]
fontes:
  - frontend/src/app/(dashboard)/ofertas/assinantes/page.tsx
  - frontend/src/app/(dashboard)/ofertas/assinantes/offer-subscribers.ts
  - backend/src/modules/offer/offer-subscribers.service.ts
  - backend/src/modules/offer/offer-subscribers.controller.ts
  - backend/src/modules/offer/offer-subscription-pause.ts
---

# Ver assinantes das ofertas, pausar e retomar assinaturas

**Objetivo**: acompanhar quem assina suas ofertas recorrentes e pausar/retomar uma assinatura.

## Pré-requisitos

- Ter oferta recorrente com pelo menos um assinante.
- Conta aprovada.

## Passo a passo

1. **Ofertas** > botão **Assinantes** (rota `/ofertas/assinantes`, título **Assinantes das ofertas**). Para administradores também há o item **Assinantes** no menu lateral.
2. Filtros: **Assinante ou oferta** (placeholder "Nome ou e-mail"), **Status** (Todos, Ativas, Pausadas, Desativadas), **Frequência** (Todas, Mensal, Anual) e plataforma.
3. Colunas: **Assinante**, **Oferta**, **Valor**, **Plataforma**, **Ciclos pagos**, **Início**, **Próxima cobrança**, **Status**, **Ações**.
4. **Pausar**: botão de pausa na linha; confirmação "Pausar esta assinatura? Confirme em até 3 segundos." (clique de novo no visto). Toast "Assinatura pausada".
5. **Retomar**: botão de play. Toast "Assinatura retomada".

## Resultado/estados

Coluna **Status**:

- **Ativa**: paga em dia, será cobrada na **Próxima cobrança**.
- **Em atraso**: a cobrança do ciclo falhou; o sistema tenta de novo durante a carência (ver `assinatura-ciclo-atraso-renovacao`).
- **Suspensa**: passou a carência sem pagamento; sem nova cobrança automática.
- **Encerrada**: completou o número de cobranças ou terminou o período.
- **Cancelada**: assinatura cancelada.
- **Pausada**: congelada; a coluna **Próxima cobrança** mostra "N dias guardados".
  Filtro "Ativas" inclui Ativa e Em atraso; "Desativadas" inclui Suspensa, Encerrada e Cancelada.

## Regras e limites

- **Pausar** só vale para assinatura **Ativa** (não para Em atraso, Suspensa etc.).
- Ao pausar, os **dias que faltam** no período ficam guardados; não há cobrança até retomar.
- Ao **retomar**, os dias guardados voltam a contar a partir de agora e a próxima cobrança acompanha o novo fim do período.
- Não dá para pausar assinatura vencida, nem com **cobrança em aberto** (aguarde o pagamento ou a expiração).
- O vendedor só vê/age em assinaturas das **próprias** ofertas; administrador vê todas.
- O painel não oferece botão de cancelar assinatura.
- Pausa e retomada avisam sistemas integrados (PAGATG) em segundo plano; falha do aviso não desfaz a ação.
- Listagem paginada de 20 em 20.

## Erros e mensagens comuns

- "Esta assinatura já está pausada com N dias restantes." (409)
- "Somente assinaturas ativas podem ser pausadas."
- "Esta assinatura já está vencida; não é possível pausá-la."
- "Há uma cobrança em aberto; aguarde o pagamento ou a expiração antes de pausar."
- "A assinatura mudou enquanto era pausada; tente novamente." / "...enquanto era retomada; tente novamente."
- "Nenhuma pausa encontrada para esta assinatura." (retomar sem estar pausada)
- "Os dias restantes desta pausa já foram consumidos."
- "Assinatura não encontrada" -> id inválido ou de outro vendedor.
- "Não foi possível alterar a assinatura. Tente novamente." / "Não foi possível carregar os assinantes."

## Perguntas frequentes

**Como pauso a assinatura de um cliente?** **Ofertas** > **Assinantes** > botão de pausa na linha > confirme.

**O que acontece com o tempo que o cliente já pagou ao pausar?** Os dias restantes ficam guardados e voltam a contar quando você retoma.

**Não consigo pausar, por quê?** Só assinaturas **Ativas**, não vencidas e sem cobrança em aberto podem ser pausadas.

**O cliente quer cancelar.** O painel não tem cancelamento; encaminhar para o suporte.

**Qual a diferença entre Suspensa e Encerrada?** Suspensa = parou por falta de pagamento depois da carência. Encerrada = cumpriu o total de cobranças ou terminou o período.

**Como filtro só quem paga mensal?** Filtro **Frequência** > **Mensal** (intervalo de 1 mês).

## Quando escalar para humano

- Cancelamento de assinatura.
- Reativação de assinatura suspensa/encerrada.
- Assinante cobrado enquanto pausado.
- Exclusão de histórico de assinantes (somente administrador master e para status específicos).

## Lacunas/incertezas

- O fluxo de reativar assinatura suspensa existe no checkout/renovação do comprador, mas não há ação do vendedor no painel.
