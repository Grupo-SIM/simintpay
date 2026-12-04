---
id: pagamento-direto-parceiro
titulo: Pagamento direto de loja parceira (ebook e outros) por PIX ou cartão
persona: comprador
area: checkout / pagamento direto
palavras_chave:
  - pagamento ebook
  - finalizar pagamento
  - checkout da loja
  - importante sobre o e-mail
  - use o mesmo e-mail
  - número de parcelas ebook
  - pix da loja
  - não mostrar novamente e-mail
  - biblioteca ebook acessar
fontes:
  - checkout/src/components/card/creditCardForm.tsx
  - checkout/src/components/checkout/EmailNoticeModal.tsx
  - checkout/src/components/CheckoutRouter.tsx
  - checkout/DESIGN.md
  - backend/src/presentation/controllers/checkout.controller.ts
---

# Pagamento direto de loja parceira (PIX ou cartão)

**Objetivo**
Orientar compradores que chegam ao checkout por um link de uma loja parceira (por exemplo EbookSIM ou outros sistemas vizinhos), em que o valor e a descrição vêm no próprio link (`?value=...&description=...&orderId=...`).

**Pré-requisitos**

- Link gerado pela loja parceira com o valor do pedido.
- Dados pessoais e, para cartão, dados do cartão e do titular.

## Passo a passo

1. Ao abrir, pode aparecer (uma vez, após 1 segundo) o aviso **"Importante sobre o e-mail"** com o subtítulo "Use o e-mail correto para continuar" e o quadro **"E-mail obrigatório"**: "Use o **mesmo e-mail** que você utilizou para se cadastrar na plataforma." (para planos de grupo/canal: "Use o mesmo e-mail vinculado à sua assinatura do canal/grupo."). Ele explica "Por que isso é importante?": "Recebimento da confirmação" e "Acesso aos produtos comprados". Toque em **Entendi, vou continuar**. A caixa **Não mostrar novamente** guarda sua escolha no navegador.
2. Preencha **Nome completo**, **CPF / CNPJ**, **E-mail** (com a dica de usar o mesmo e-mail do cadastro) e **Telefone**.
3. Escolha **PIX** ou **cartão**.
4. **PIX:** toque em **Finalizar Pagamento**. Aparece o QR Code e o botão **Copiar código PIX** (vira "Copiado!"). Aguarde em "Aguardando pagamento…".
5. **Cartão:** preencha **Número do cartão**, **Mês**, **Ano**, **CVV**, **Nome do titular** ("Nome como está no cartão"), **CPF / CNPJ do titular** e, se disponível, **Número de parcelas**. Toque em **Finalizar Pagamento**.
6. Concluído o pagamento, você é levado à página `/payment/success?reference=...` (ver `pagina-status-pagamento`).

## Resultado/estados

- Aprovação: tela "Pagamento Aprovado!" com o comprovante por e-mail e, em compras de ebook, o cartão "Ebook adquirido" com botão **Acessar** para a biblioteca.
- Checklist da tela: "Dados pessoais completos", "Forma: PIX selecionada" ou "Cartão e titular completos".

## Regras e limites

- **Validações de dados:** nome obrigatório; CPF com 11 dígitos ou CNPJ com 14; e-mail no formato válido; telefone com pelo menos 10 dígitos.
- **Validações do cartão:** número com 13 ou mais dígitos (e conferência de dígito verificador no módulo de tokenização), mês e ano preenchidos, CVV com pelo menos 3 dígitos, nome e CPF/CNPJ do titular.
- **Parcelas:** disponíveis conforme a loja informar no link (máximo de parcelas); as opções com total (incluindo juros) são calculadas pela política financeira do servidor. Se o cálculo falhar, o seletor de parcelas simplesmente não aparece.
- **E-mail igual ao do cadastro:** é essencial para o acesso ao produto (na loja) ser liberado na conta certa.
- Valor e descrição vêm do link; não são editáveis pelo comprador no fluxo de ofertas desta linha.

## Erros e mensagens comuns

| Mensagem exata                                                                                                                                                                                  | Causa                                      | Solução                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------- |
| "Nome é obrigatório"                                                                                                                                                                            | Campo vazio.                               | Preencher.                                  |
| "CPF/CNPJ é obrigatório" / "CPF/CNPJ inválido"                                                                                                                                                  | Vazio ou com quantidade de dígitos errada. | Digitar CPF (11) ou CNPJ (14).              |
| "E-mail é obrigatório" / "E-mail inválido"                                                                                                                                                      | Vazio ou formato inválido.                 | Corrigir.                                   |
| "Telefone é obrigatório" / "Telefone inválido"                                                                                                                                                  | Vazio ou menos de 10 dígitos.              | Informar com DDD.                           |
| "Nome do titular é obrigatório", "CPF/CNPJ do titular é obrigatório", "Número do cartão é obrigatório" / "inválido", "Mês é obrigatório", "Ano é obrigatório", "CVV é obrigatório" / "inválido" | Campos do cartão faltando ou inválidos.    | Corrigir os campos indicados.               |
| "Erro ao criar pagamento PIX" / "Erro ao criar pagamento PIX. Tente novamente."                                                                                                                 | Falha ao gerar o PIX.                      | Tentar novamente.                           |
| "Erro ao processar pagamento" / "Erro ao processar pagamento. Tente novamente."                                                                                                                 | Recusa ou falha no cartão.                 | Conferir dados; tentar outro cartão ou PIX. |

## Perguntas frequentes

**Pergunta:** Por que pedem para usar o mesmo e-mail do cadastro?
**Resposta:** Porque a confirmação e o acesso ao produto são ligados a esse e-mail. Com outro e-mail, o produto pode não aparecer na sua conta.

**Pergunta:** Fechei a janela do e-mail. Como vejo de novo?
**Resposta:** Marque "Não mostrar novamente" apenas se não quiser rever. Sem marcar, o aviso volta em novas visitas ao checkout (limpar os dados do navegador também o traz de volta).

**Pergunta:** Paguei o PIX da loja e não liberou o produto.
**Resposta:** Aguarde a confirmação (tela atualiza sozinha). Depois, entre na loja com o mesmo e-mail. Se não liberou, contate o suporte com comprovante e o número do pedido.

**Pergunta:** Posso parcelar o ebook?
**Resposta:** Se a loja permitiu, aparece "Número de parcelas". Cada opção mostra o total.

**Pergunta:** Onde baixo meu ebook?
**Resposta:** Na tela de sucesso, pelo botão "Acessar" no cartão "Ebook adquirido", que leva à biblioteca EbookSIM, ou diretamente na biblioteca da loja.

## Quando escalar para humano

- Pagamento aprovado e produto não liberado na loja após conferir o e-mail.
- Divergência de valor entre o link da loja e o cobrado.

## Lacunas/incertezas

- Este fluxo é de integração com sistemas vizinhos (ebook/pagatg) e usa endpoints diferentes do checkout de ofertas; regras de liberação de produto são da loja parceira.
- Mensagens específicas de recusa do cartão neste fluxo vêm do servidor ("message") e podem variar.
