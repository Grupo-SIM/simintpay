---
id: pagamento-cartao-oferta
titulo: Pagar com cartão de crédito ou débito (parcelas, juros, recusas)
persona: comprador
area: checkout / cartão
palavras_chave:
  - como pagar no cartão
  - parcelar compra
  - quantas parcelas
  - tem juros
  - cartão recusado
  - pagamento recusado
  - cartão de débito
  - cvv inválido
  - número de cartão inválido
  - nome do titular
  - cpf do titular
  - 3ds autenticação
  - validade do cartão
  - meu cartão foi cobrado com outro nome
fontes:
  - checkout/src/components/ofertas/OfferCheckout.tsx
  - checkout/src/components/ofertas/InstallmentSelect.tsx
  - checkout/src/components/ofertas/offer-card-token.ts
  - checkout/src/components/sdk.tsx
  - checkout/src/lib/installment-label.ts
  - checkout/src/lib/offer-checkout-model.ts
  - checkout/src/lib/input-masks.ts
  - checkout/src/lib/dom-public-key.ts
  - backend/src/modules/offer/offer-checkout.service.ts
  - docs/business-rules.md
---

# Pagar com cartão de crédito ou débito

**Objetivo**
Explicar o preenchimento do cartão, o parcelamento e os juros, as validações e o que fazer quando o pagamento é recusado.

**Pré-requisitos**

- A oferta precisa aceitar "Cartão de crédito" e/ou "Cartão de débito" (aparecem como opções em "Forma de pagamento").
- Dados pessoais completos (nome, CPF/CNPJ, celular, e-mail).
- Cartão válido, com limite, liberado para compras online.

## Passo a passo

1. Abra o link da oferta e preencha **Nome completo**, **CPF / CNPJ**, **Celular** e **E-mail** (ver `pagamento-pix-oferta` para as validações).
2. Em **Forma de pagamento**, escolha **Cartão de crédito** ou **Cartão de débito**. Aparece uma ilustração do cartão que se preenche conforme você digita.
3. Preencha:
   - **Número do cartão** (placeholder `0000 0000 0000 0000`)
   - **Mês** (`MM`) e **Ano** (`AA`, 2 dígitos)
   - **CVV** (`000 ou 0000`)
   - **Nome do titular** (placeholder "Como no cartão")
   - **CPF / CNPJ do titular** (este campo não aparece em assinaturas)
4. No crédito, se a oferta permite mais de 1 parcela, aparece o campo **Parcelas**. Toque e escolha a opção desejada.
5. Veja o checklist: "Dados pessoais completos" e "Cartão e titular preenchidos" ficam com marca de verificado quando tudo está certo.
6. Toque em **Efetuar pagamento** (em assinatura, o botão é **Assinar** ou **Começar teste grátis**).
7. O cartão é processado. Se aprovado, abre a tela de sucesso (ver `tela-sucesso-oferta`), podendo antes aparecer uma oferta extra (ver `funil-upsell-downsell`).

## Resultado/estados

- **Aprovado:** tela "Pagamento aprovado" e "R$ X pagos com sucesso", e-mail com o acesso.
- **Recusado:** caixa vermelha com "Pagamento recusado. Confira os dados ou use outro cartão." O comprador continua na mesma tela e pode corrigir os dados ou trocar de forma de pagamento.
- **Em processamento (somente assinatura):** "Seu pagamento ainda está sendo processado. Aguarde a confirmação por e-mail antes de tentar novamente."

## Regras e limites

- **Débito:** sempre à vista (1x). O total é o "valor de débito" calculado para a oferta.
- **Crédito:** o campo Parcelas só aparece se a oferta permitir mais de 1 parcela. O máximo é definido pelo vendedor e também limitado pela adquirente. O servidor recusa fora do limite: "Parcelamento permitido: de 1 a N".
- **Rótulos das parcelas** (iguais no seletor):
  - 1x sem juros: "À vista — R$ X"
  - 1x com juros: "1x de R$ X (com juros)"
  - 2x ou mais: "Nx de R$ Y", e "(com juros)" **só** quando a parcela tem juros de parcelamento de verdade. Ao abrir a lista, cada item mostra também "· Total R$ ...".
  - Enquanto o preço é calculado o campo mostra "Calculando parcelas…".
- **Juros:** os juros do parcelamento são calculados pela plataforma e repassados ao comprador conforme a configuração do vendedor/plataforma (de 0% a 100% dos juros efetivos). Não são valores fixos universais; a tela sempre mostra o total real de cada opção. Parcela única (1x) e PIX normalmente não têm juros.
- **Validações do cartão** (na tela e no módulo de tokenização):
  - Número: entre 13 e 19 dígitos, com checagem de dígito verificador (algoritmo de Luhn).
  - Mês: 01 a 12 (digitar 2 a 9 completa para 02 a 09; acima de 12 vira 12).
  - Ano: 2 dígitos; é interpretado como 20AA.
  - CVV: 3 ou 4 dígitos.
  - Nome do titular: mínimo de 3 caracteres no módulo de segurança (a tela habilita o botão com 2).
  - CPF/CNPJ do titular: 11 dígitos (CPF) ou 14 (CNPJ).
- **Segurança dos dados do cartão:** o cartão é transformado em um "token" criptografado no navegador, usando a chave pública do gateway. O checkout não guarda número nem CVV (na compra avulsa o pedido de cobrança ainda carrega esses dados junto do token; ver `seguranca-e-comunicacoes`). Em assinatura, somente o token e metadados de exibição (últimos 4 dígitos, validade, nome) são enviados.
- **Cartão de terceiros:** o titular do cartão pode ser diferente do comprador; por isso o checkout pede CPF/CNPJ do titular.
- **3DS (autenticação extra do banco):** não há tela de 3DS no código do checkout. Se o banco exigir autenticação adicional, o comportamento não está descrito aqui (ver Lacunas).

## Erros e mensagens comuns

| Mensagem exata                                                       | Causa                                                           | Solução                                                                                                       |
| -------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| "Pagamento recusado. Confira os dados ou use outro cartão."          | Banco emissor recusou ou dados incorretos.                      | Conferir número, validade, CVV e CPF do titular; tentar outro cartão ou PIX. Ligar para o banco se persistir. |
| "Número de cartão inválido"                                          | Número com dígitos errados ou fora de 13–19 dígitos.            | Digitar de novo com atenção.                                                                                  |
| "CVV inválido"                                                       | CVV com menos de 3 dígitos.                                     | Digitar os 3 (ou 4, Amex) dígitos do verso/frente.                                                            |
| "Nome inválido"                                                      | Nome do titular com menos de 3 caracteres.                      | Informar o nome como está no cartão.                                                                          |
| "Documento inválido"                                                 | CPF/CNPJ do titular com menos de 11 dígitos.                    | Informar o CPF completo do titular.                                                                           |
| "Data de validade inválida"                                          | Mês/ano faltando.                                               | Preencher MM e AA.                                                                                            |
| "Validade do cartão inválida ou vencida."                            | (Assinatura) validade anterior ao mês atual.                    | Usar cartão dentro da validade.                                                                               |
| "Erro ao tokenizar cartão" / "Erro ao validar o cartão"              | Falha ao gerar o token no gateway (rede ou chave indisponível). | Tentar de novo; se repetir, outra forma de pagamento.                                                         |
| "Parcelamento permitido: de 1 a N"                                   | Parcelas acima do limite da oferta.                             | Escolher uma opção da lista.                                                                                  |
| "Esta oferta não aceita pagamento via cartão de crédito" (ou débito) | Meio não habilitado pelo vendedor.                              | Escolher outra forma.                                                                                         |
| "Erro inesperado. Tente novamente."                                  | Falha de rede/servidor.                                         | Aguardar e tentar de novo.                                                                                    |

## Perguntas frequentes

**Pergunta:** Meu cartão foi recusado, o que fazer?
**Resposta:** Confira número, validade, CVV, nome e CPF do titular. Verifique limite e se o banco liberou compras online/internacionais. Tente outro cartão ou pague por PIX. A SimIntPay não vê o motivo detalhado da recusa do banco: só o emissor sabe.

**Pergunta:** Posso parcelar? Tem juros?
**Resposta:** Se a oferta permitir, o campo "Parcelas" aparece no crédito. Cada opção mostra o valor da parcela e "(com juros)" quando houver. A opção "À vista" não tem juros de parcelamento. O débito é sempre à vista.

**Pergunta:** Pode ser cartão de outra pessoa?
**Resposta:** O checkout permite, porque pede o CPF/CNPJ do titular. Mas o acesso é enviado ao e-mail do comprador informado nos dados.

**Pergunta:** Na fatura apareceu um nome diferente do site. É golpe?
**Resposta:** A fatura mostra o nome definido pela adquirente/gateway de pagamento, que pode ser diferente da marca do produto ou do vendedor. O nome exato exibido na fatura não é configurado no código do checkout (ver Lacunas). Compare data e valor com sua compra; se não reconhecer, procure o suporte com data, valor e últimos 4 dígitos.

**Pergunta:** Meu dado de cartão fica salvo?
**Resposta:** Em compra avulsa, não: o cartão vira um token de uso único. Em assinatura com cobrança automática, o token do cartão é guardado de forma segura para as renovações (o número completo e o CVV não são enviados à SimIntPay).

**Pergunta:** Cobrou duas vezes. E agora?
**Resposta:** Verifique se são pedidos diferentes (por exemplo, oferta extra aceita após a compra). Se for cobrança duplicada do mesmo pedido, acione o suporte com os comprovantes.

**Pergunta:** Aparece "Aguardando confirmação" e o dinheiro saiu.
**Resposta:** Em assinatura por cartão, esse estado significa que o banco ainda não respondeu. Não tente de novo; aguarde o e-mail de confirmação.

## Quando escalar para humano

- Cobrança aparece na fatura e não há e-mail de confirmação nem acesso.
- Cobrança em duplicidade do mesmo pedido.
- Compra não reconhecida pelo titular do cartão (suspeita de fraude).
- Pedido de reembolso/estorno (ver `faq-comprador-suporte`).

## Lacunas/incertezas

- Não há tela de 3DS/autenticação do emissor no código do checkout; não se sabe se o gateway aciona 3DS.
- O descritor (nome na fatura) não é definido no checkout nem no backend consultado.
- Os códigos de motivo de recusa do banco não são exibidos ao comprador; a tela só mostra a mensagem genérica.
- O CPF/CNPJ do titular é validado apenas por quantidade de dígitos no checkout (não há conferência dos dígitos verificadores no código lido).
