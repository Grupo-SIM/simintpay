---
id: pagamento-boleto
titulo: Pagar com boleto bancário (endereço, vencimento, compensação, segunda via)
persona: comprador
area: checkout / boleto
palavras_chave:
  - como pagar com boleto
  - gerar boleto
  - segunda via do boleto
  - boleto venceu
  - vencimento do boleto
  - quanto tempo compensa boleto
  - linha digitável
  - endereço do pagador
  - boleto não aceita order bump
  - não gerou o boleto
fontes:
  - checkout/src/components/ofertas/OfferBoleto.tsx
  - checkout/src/components/ofertas/OfferCheckout.tsx
  - checkout/src/lib/boleto-checkout-validation.ts
  - checkout/src/lib/offer-checkout-model.ts
  - backend/src/modules/offer/offer-checkout.service.ts
  - backend/src/modules/offer/offer-boleto-address.ts
  - backend/src/infrastructure/http/api-dom.client.ts
  - docs/business-rules.md
---

# Pagar com boleto bancário

**Objetivo**
Explicar como gerar o boleto no checkout de oferta, qual endereço é exigido, vencimento, prazo de compensação e limites.

**Pré-requisitos**

- A oferta precisa listar "Boleto bancário" como forma de pagamento.
- Oferta **avulsa** (pagamento único). Assinaturas/recorrentes não aceitam boleto.
- Dados pessoais e **endereço completo do pagador**.
- Não ter marcado order bump (item extra) no pedido (ver Regras).

## Passo a passo

1. Abra o link da oferta e preencha **Nome completo**, **CPF / CNPJ**, **Celular** e **E-mail**.
2. Em **Forma de pagamento**, escolha **Boleto bancário**.
3. Aparece o bloco **"Endereço do pagador (obrigatório para boleto)"**. Preencha:
   - **CEP** (`00000-000`). Ao completar 8 dígitos a tela exibe "Buscando endereço pelo CEP…" e preenche rua, bairro, cidade e UF automaticamente (consulta ao ViaCEP). Se não achar, preencha à mão.
   - **Rua** (até 40 caracteres) e **Número**
   - **Bairro**
   - **Cidade** e **UF** (2 letras, ex.: `SP`)
   - **Complemento (opcional)**
4. O checklist mostra "Dados pessoais completos" e "Endereço do pagador" com verificado quando tudo estiver correto.
5. Toque em **Gerar boleto**.
6. Aparece **"Boleto gerado com sucesso!"**, com:
   - "Valor do boleto: R$ X"
   - Botão **Abrir / imprimir boleto** (abre o PDF em nova aba)
   - **Linha digitável** com botão de copiar
   - Aviso: "Pague até DD/MM/AAAA e você receberá a confirmação por e-mail." (se o boleto tem vencimento) ou "Pague o boleto e você receberá a confirmação por e-mail." (sem vencimento)
   - "Após o pagamento, a compensação do boleto pode levar até 2 dias úteis. Esta tela atualiza sozinha quando o pagamento for confirmado."
7. Pague no internet banking (linha digitável) ou imprima o PDF. Enquanto a página estiver aberta, aparece "Aguardando pagamento…". Quando o pagamento é compensado, a tela vira a tela de sucesso.

## Resultado/estados

- Boleto emitido: o botão final fica bloqueado (não é possível gerar outro na mesma tela) e a forma de pagamento fica travada.
- Pagamento compensado: tela de sucesso e e-mail com o acesso.
- Boleto vencido sem pagamento: a cobrança expira; é preciso fazer um novo pedido.

## Regras e limites

- **Endereço obrigatório** (validação da tela): CEP com 8 dígitos; rua com 2 ou mais letras; número com pelo menos 1 caractere; bairro e cidade com 2 ou mais letras; UF com exatamente 2 letras. O servidor também recusa endereço incompleto.
- **Dados pessoais:** nome com 3 ou mais caracteres; CPF (11 dígitos) ou CNPJ (14); celular com 10 ou 11 dígitos nesta validação de boleto (mas o formulário principal da oferta exige 11); e-mail válido.
- **Vencimento:** definido pelo vendedor na oferta, de 0 a 90 dias. Se o vendedor não configurou, o padrão é **3 dias**. Com **0 dias** o boleto sai **sem data de vencimento** e a tela não mostra data. Se o banco/gateway devolver uma data de vencimento, essa data prevalece.
- **Compensação:** conforme a tela, "pode levar até 2 dias úteis" após o pagamento.
- **Não aceita:** order bumps nem upsell/downsell. O servidor responde "Boleto não aceita order bumps nem upsell/downsell; escolha PIX ou cartão". Para boleto, desmarque os itens extras.
- **Sem funil após o boleto:** como o boleto não confirma na hora, as ofertas pós-compra não são exibidas.
- **Valor:** o total do boleto pode incluir taxas da modalidade boleto; o valor final é o exibido em "Valor do boleto".
- **Valor mínimo:** o vendedor não consegue publicar oferta abaixo de um piso calculado; se aparecer erro de valor, é do vendedor.

## Erros e mensagens comuns

| Mensagem exata                                                                           | Causa                                            | Solução                                                                  |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------ |
| "Para boleto é obrigatório o endereço completo (CEP, rua, número, bairro, cidade e UF)." | Faltou campo do endereço.                        | Preencher todos os campos obrigatórios.                                  |
| "Boleto não aceita order bumps nem upsell/downsell; escolha PIX ou cartão"               | Há item extra marcado com boleto.                | Desmarcar o order bump (botão "✓ Adicionado") ou trocar para PIX/cartão. |
| "Não foi possível gerar o boleto agora. Tente novamente."                                | O gateway não devolveu link nem linha digitável. | Tentar de novo.                                                          |
| "Não foi possível gerar o boleto no gateway. Verifique os dados e tente novamente."      | O gateway recusou emitir o boleto.               | Conferir CPF/CNPJ, nome e endereço; tentar de novo.                      |
| "Esta oferta não aceita pagamento via Boleto"                                            | Oferta sem boleto habilitado.                    | Escolher outra forma.                                                    |
| "Limite de usos da oferta atingido"                                                      | Oferta esgotada.                                 | Falar com o vendedor.                                                    |

## Perguntas frequentes

**Pergunta:** Em quanto tempo o boleto compensa?
**Resposta:** Segundo a tela do checkout, a compensação pode levar até 2 dias úteis depois do pagamento. O acesso só é liberado após a compensação.

**Pergunta:** O boleto venceu. Posso pagar?
**Resposta:** Não pague boleto vencido. Faça um novo pedido no link da oferta para gerar outro boleto.

**Pergunta:** Como pego a segunda via do boleto?
**Resposta:** O checkout não tem uma tela de segunda via: o boleto é mostrado na hora em que é gerado. Se você ainda está na mesma página, use "Abrir / imprimir boleto" ou copie a "Linha digitável". Se já saiu, gere um novo pedido ou fale com o suporte/vendedor.

**Pergunta:** Por que o boleto pede meu endereço?
**Resposta:** O gateway exige o endereço do pagador para emitir o boleto. O CEP preenche a maior parte sozinho.

**Pergunta:** Não consigo marcar o item extra com boleto.
**Resposta:** Boleto não aceita order bump. Escolha PIX ou cartão se quiser adicionar o item.

**Pergunta:** Meu boleto não tem data de vencimento.
**Resposta:** O vendedor pode configurar a oferta com 0 dias de prazo, o que gera boleto sem vencimento. Nesse caso a tela só pede para pagar o boleto.

**Pergunta:** Paguei o boleto, mas não recebi o acesso.
**Resposta:** Aguarde até 2 dias úteis de compensação. Depois disso, se não chegar e-mail com o acesso, acione o suporte com o comprovante.

## Quando escalar para humano

- Boleto pago e compensado há mais de 2 dias úteis sem acesso.
- Erro repetido ao gerar boleto com dados corretos.
- Boleto pago após vencimento (valor debitado sem compra).
- Pedido de segunda via de boleto que o comprador já fechou.

## Lacunas/incertezas

- Não há função de segunda via/reemissão de boleto no checkout lido; a orientação acima é inferida da ausência dessa função.
- Não está claro no código se o comprador recebe por e-mail o boleto gerado (o aviso da tela fala apenas em "confirmação por e-mail" após o pagamento).
- O prazo de "até 2 dias úteis" é o texto fixo da tela, não um prazo garantido pelo backend.
