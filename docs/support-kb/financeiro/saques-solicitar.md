---
id: saques-solicitar
titulo: Como solicitar um saque (retirar saldo para a conta via PIX)
persona: vendedor
area: financeiro
palavras_chave:
  - sacar dinheiro
  - solicitar saque
  - retirar saldo
  - como saco meu saldo
  - transferir para minha conta bancária
  - saque pix
  - taxa de saque
  - valor mínimo de saque
  - saldo insuficiente para saque
  - já possuo uma solicitação de saque
  - quanto tempo demora o saque
  - usar saldo total
fontes:
  - frontend/src/app/(dashboard)/saques/page.tsx
  - frontend/src/features/saques/components/RequestSaqueModal.tsx
  - backend/src/application/use-cases/withdraw/request-withdraw.use-case.ts
  - backend/src/application/use-cases/withdraw/get-withdraw-summary.use-case.ts
  - backend/src/application/use-cases/withdraw/check-pending-withdraw.use-case.ts
  - backend/src/application/dtos/withdraw/request-withdraw.dto.ts
  - backend/src/modules/platform-taxas/platform-taxas.store.ts
  - docs/business-rules.md
---

# Como solicitar um saque

## Objetivo

Pedir a retirada do seu saldo disponível na SimIntPay para a sua conta, via PIX. O pedido fica "Pendente" até a equipe SimIntPay analisar e pagar.

## Pré-requisitos

- Conta de vendedor/cliente (administradores são redirecionados para a tela administrativa de saques e não usam esta tela).
- CPF ou CNPJ cadastrado no perfil. A chave PIX do saque é sempre o CPF/CNPJ da própria conta (o campo aparece bloqueado, não dá para trocar).
- Saldo disponível maior ou igual ao valor mínimo de saque.
- Nenhum outro saque pendente (só um pedido pendente por vez).

## Passo a passo

1. No menu lateral, clique em **Saques** (rota `/saques`).
2. Confira os cartões **Saldo disponível** e **Saldo em processamento**.
3. Clique no botão **Solicitar saque** (canto superior direito). Se ele estiver desativado, você já tem um saque pendente.
4. Na janela **Solicitar saque**, confira o campo **Chave Pix (CPF/CNPJ da conta)** (somente leitura).
5. Digite o valor em **Valor do saque** (formato 0,00, em R$) ou clique em **Usar saldo total**.
6. Veja o **Valor mínimo** e a **Estimativa de recebimento** / **Taxa de saque** mostradas na janela.
7. Clique em **Solicitar**. O botão muda para "Enviando...".
8. Aparece a mensagem **"Saque solicitado!"** com "Seu saque de R$ X foi enviado para análise.". O pedido aparece na lista com status **Pendente**.

## Resultado/estados

- **Pendente**: pedido enviado e aguardando análise. Aparece o aviso amarelo **"Saque em análise — R$ valor"** com "Solicitado em dd/mm/aaaa.".
- O valor bruto pedido é reservado: sai de "Saldo disponível" e passa a contar em "Saldo em processamento" até a aprovação ou recusa.
- Depois a equipe muda o status para **Aprovado/Pago** ou **Recusado** (ver arquivo "saques-acompanhar-status-comprovante").

## Regras e limites

- **Prazo**: o aviso da tela diz "As solicitações de saque são processadas em até 48 horas apenas em dias úteis."
- **Valor mínimo**: vem da configuração da conta/plataforma (padrão do sistema: R$ 100,00; a janela mostra o valor que vale para você).
- **Taxa**: a taxa é descontada do valor pedido. Você recebe valor pedido menos taxa. A taxa fixa é o maior custo de saque entre as adquirentes ativas somado a um valor extra configurado pela SimIntPay (pode haver também percentual). A janela mostra a taxa fixa aplicável; o cálculo final é feito no servidor.
- O valor pedido (bruto) não pode ser maior que o saldo disponível (saldo menos saldo bloqueado/em processamento).
- O valor líquido (pedido menos taxa) precisa ser maior que zero.
- **Um saque pendente por vez**: só um pedido com status Pendente é permitido. Saques já aprovados não bloqueiam novos pedidos.
- A chave PIX precisa ser CPF (000.000.000-00) ou CNPJ (00.000.000/0000-00); isso é automático, pois vem do seu cadastro.
- O saldo pertence à pessoa (carteira única), não a cada plataforma. Quem tem várias plataformas compartilha o mesmo saldo.
- Se for escolhida uma plataforma para o saque, a política (mínimo e taxa) daquela plataforma é usada; a janela de saque da tela padrão não tem seletor de plataforma.
- Para donos de e-book (Ebook) e PagaTG, a taxa é calculada sobre o valor líquido e o mínimo também incide sobre o líquido.

## Erros e mensagens comuns

| Mensagem                                                                                                                      | Causa                                              | Solução                                                        |
| ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------- |
| "Informe um valor válido."                                                                                                    | Campo vazio, zero ou inválido.                     | Digite um valor maior que zero.                                |
| "O valor mínimo para saque é R$ X."                                                                                           | Valor abaixo do mínimo.                            | Peça um valor igual ou acima do mínimo.                        |
| "Saldo insuficiente. Seu saldo disponível é R$ X."                                                                            | Valor acima do saldo disponível.                   | Use "Usar saldo total" ou peça menos.                          |
| "Cadastre seu CPF ou CNPJ no perfil para solicitar saques."                                                                   | Conta sem documento.                               | Cadastre o CPF/CNPJ em Configurações > perfil e tente de novo. |
| "O valor mínimo para saque é de R$ X,XX" (vinda do servidor)                                                                  | Mesmo caso do mínimo.                              | Aumente o valor.                                               |
| "Você já possui uma solicitação de saque em andamento [ID..., Status..., Data...]. Aguarde a conclusão para solicitar outra." | Já existe saque Pendente.                          | Aguarde a aprovação/recusa.                                    |
| "Saldo insuficiente para realizar o saque de R$ X. Seu saldo disponível é R$ Y"                                               | Saldo mudou entre a tela e o envio (ex.: estorno). | Atualize a tela e peça um valor menor.                         |
| "O valor solicitado é insuficiente para cobrir as taxas (taxa: R$ X)"                                                         | Valor pedido menor ou igual à taxa.                | Peça um valor maior.                                           |
| "Chave PIX deve estar no formato CPF (000.000.000-00) ou CNPJ (00.000.000/0000-00)"                                           | Documento da conta mal formatado.                  | Corrija o CPF/CNPJ no perfil.                                  |
| "Plataforma não atribuída a esta conta" / "Selecione uma única plataforma por operação"                                       | Plataforma escolhida não pertence à conta.         | Use a plataforma da sua conta.                                 |
| "Wallet não encontrada"                                                                                                       | Conta sem carteira.                                | Escalar para humano.                                           |
| "Erro ao solicitar saque. Tente novamente."                                                                                   | Falha genérica.                                    | Tente novamente; se persistir, escalar.                        |

## Perguntas frequentes

**P: Por que o botão "Solicitar saque" está cinza?**
R: Você já tem um saque Pendente. Só é possível um por vez. Aguarde a análise.

**P: Quanto tempo demora para o dinheiro chegar?**
R: A própria tela informa: até 48 horas, apenas em dias úteis, contando da solicitação.

**P: Qual é a taxa do saque e o valor mínimo?**
R: Aparecem na janela "Solicitar saque" (Valor mínimo, Taxa de saque, Estimativa de recebimento). Variam conforme a configuração da sua conta/plataforma. Padrão do sistema: mínimo de R$ 100,00.

**P: Posso mandar o saque para outra chave PIX ou conta de terceiros?**
R: Não. A chave é sempre o CPF/CNPJ cadastrado na sua conta. Para mudar, o documento do perfil precisa estar correto.

**P: Pedi R$ 100 e vou receber menos. Por quê?**
R: A taxa de saque é descontada. Você recebe o valor pedido menos a taxa.

**P: Meu saldo não está todo disponível para saque.**
R: Parte pode estar em "Saldo em processamento" (saque pendente ou valores em mediação). Só o disponível pode ser sacado.

**P: Posso cancelar um saque pendente?**
R: Não há botão de cancelamento na tela. Só a equipe SimIntPay pode recusar (o que devolve o saldo). Escalar para humano se necessário.

## Quando escalar para humano

- Saque Pendente há mais de 48 horas úteis.
- Saldo disponível diferente do esperado.
- "Wallet não encontrada" ou erro persistente.
- Pedido de cancelamento de saque pendente.
- Pedido para usar outra chave PIX/conta.

## Lacunas/incertezas

- A janela usa R$ 2,00 como taxa padrão de exibição quando a informação ainda não carregou; o valor real é calculado no servidor. As regras de negócio citam padrão global de R$ 3,50 (taxa de saque padrão), mas o valor efetivo depende das adquirentes ativas e da configuração: não afirmar um valor sem consultar a janela ou o admin.
- A estimativa mostrada na janela considera só a taxa fixa; se houver taxa percentual configurada, o servidor a soma.
- Não há tela de cancelamento de saque pelo usuário.

## Notas técnicas

- Endpoint de criação: `POST /saques` (valor, chavePix, platformTag opcional). Resumo: `GET /saques/resumo` (availableBalance, config.minValor, config.taxaFixa). Pendente: `GET /saques/verificar-pendente`.
- Disponibilidade = max(0, wallet.balance - wallet.lockedBalance).
