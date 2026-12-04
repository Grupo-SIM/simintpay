---
id: cadastro-solicitar-acesso
titulo: Solicitar acesso (cadastro) na SimIntPay
persona: vendedor
area: conta-acesso
palavras_chave:
  [
    cadastro,
    criar conta,
    abrir conta,
    solicitar acesso,
    me cadastrar,
    quero vender,
    como começo,
    registrar,
    cadastro CPF,
    cadastro CNPJ,
    solicitação de cadastro,
    link de indicação,
    ref,
  ]
fontes:
  - frontend/src/app/(auth)/cadastro/page.tsx
  - backend/src/presentation/controllers/lead.controller.ts
  - backend/src/application/use-cases/lead/create-lead.use-case.ts
  - backend/src/application/dtos/lead/create-lead.dto.ts
---

# Solicitar acesso (cadastro)

## Objetivo

Pedir a criação de uma conta de vendedor na SimIntPay. O cadastro é uma **solicitação**: a conta só passa a existir depois que a equipe SimIntPay aprova. Não existe criação automática de conta com senha própria nesta tela.

## Pré-requisitos

- CPF (pessoa física) ou CNPJ (empresa) válido, que ainda não esteja em outra conta ou solicitação.
- E-mail ao qual você tenha acesso (as credenciais chegam por ele).
- Telefone com DDD.

## Passo a passo

Rota: `/cadastro` (título da página: "Solicitar acesso").

1. Acesse `/cadastro` (ou clique em "Cadastre-se aqui" na tela de login).
2. Preencha a etapa 1:
   - **Nome completo ***
   - **Número de contato *** (formato `(11) 99999-9999`, a máscara é automática)
   - **E-mail ***
   - **CPF ou CNPJ *** (a máscara muda sozinha conforme você digita)
3. Se você informou um **CPF** (11 dígitos): o botão fica "Enviar solicitação". Clique e pronto, não há dados de empresa.
4. Se você informou um **CNPJ** (14 dígitos): clique em "Próximo" e preencha a etapa 2, "Dados da empresa":
   - **Razão social ***
   - **CNPJ *** (já vem preenchido quando o CNPJ foi digitado na etapa 1)
   - **Faturamento ***: Até R$ 10.000 / De R$ 10.000 a R$ 50.000 / De R$ 50.000 a R$ 100.000 / De R$ 100.000 a R$ 500.000 / Acima de R$ 500.000
   - **Tempo de Operação ***: Menos de 1 ano / De 1 a 3 anos / De 3 a 5 anos / Mais de 5 anos
   - **Modelo de Operação** (opcional): E-commerce, Presencial, Ambos, Serviços, Assinaturas
   - **Cargo na empresa ***: Sócio/Proprietário, Diretor, Gerente, Financeiro, TI, Outro
   - **Como conheceu a Simintpay?** (opcional): Google, Redes Sociais, Indicação, Outro
5. Clique em "Enviar solicitação". Use "Voltar" se precisar corrigir a etapa 1.
6. Aparece "Solicitação enviada!" com a mensagem de que os dados serão analisados e a equipe entrará em contato **pelo e-mail informado, com as credenciais de acesso**.

Link de indicação: se você chegou por um link com `?ref=CODIGO` (de um afiliado), o código é enviado junto e, quando a conta é aprovada, você fica vinculado a esse afiliado.

## Resultado/estados

- Solicitação enviada: fica pendente de análise pela equipe.
- Quando aprovada, a conta é criada já como cliente aprovado e você recebe um e-mail de boas-vindas com **senha temporária** e o link de login.
- Solicitação pode ser recusada pela equipe (o sistema não mostra tela de recusa ao solicitante).

## Regras e limites

- Documento aceito: CPF (11 dígitos) ou CNPJ (14 dígitos), validado.
- Telefone: mínimo de 10 dígitos.
- Limite de envio: 5 solicitações por minuto por origem.
- Não pode existir conta, nem solicitação pendente ou aprovada, com o mesmo e-mail, CPF ou CNPJ.
- E-mail é salvo em minúsculas.

## Erros e mensagens comuns

- "Informe seu nome completo" -> nome vazio -> preencha o nome.
- "Informe um número de contato" / "Telefone inválido" -> telefone vazio ou com menos de 10 dígitos -> informe DDD + número.
- "Informe seu e-mail" / "E-mail inválido" -> e-mail vazio ou fora do formato -> corrija.
- "Informe o CPF ou CNPJ" / "CPF ou CNPJ inválido" -> documento vazio ou sem 11/14 dígitos (o backend também recusa documento inválido) -> confira os números.
- "Informe a razão social", "Informe o CNPJ", "CNPJ inválido", "Selecione o faturamento", "Selecione o tempo de operação", "Selecione o cargo" -> campo obrigatório da etapa 2 vazio.
- "Já existe uma conta com este e-mail, CPF ou CNPJ" -> você (ou outra pessoa) já tem conta -> use "Esqueceu a senha?" no login ou fale com o suporte.
- "Já existe uma solicitação pendente ou aprovada com este e-mail, CPF ou CNPJ" -> já enviou antes -> aguarde o contato da equipe.
- Toast "Não foi possível enviar" + mensagem -> falha no servidor ou limite de 5/min -> aguarde um minuto e tente de novo.
- Toast "Erro inesperado: Tente novamente em instantes." -> falha de rede.

## Perguntas frequentes

**Como crio minha conta?** Em `/cadastro`, clique em solicitar acesso, preencha seus dados e envie. A equipe analisa e manda as credenciais por e-mail.

**Posso me cadastrar como pessoa física?** Sim, informe um CPF; o formulário termina na primeira etapa.

**Quanto tempo leva a aprovação?** O sistema não informa prazo. Veja "Lacunas".

**Não recebi o e-mail com a senha, e agora?** Confira o spam. Se a solicitação já foi aprovada, use "Esqueceu a senha?" com o e-mail cadastrado. Se não chegou nada, escale ao suporte.

**Dá para escolher minha senha no cadastro?** Não. A senha inicial é temporária e vem por e-mail; troque depois em Configurações.

**Recebi "Já existe uma conta com este e-mail, CPF ou CNPJ".** Você provavelmente já foi cadastrado; tente entrar ou recuperar a senha.

**Preciso enviar documentos no cadastro?** Não há upload de documentos nesta tela, apenas os dados acima.

## Quando escalar para humano

- Solicitação enviada e sem retorno por e-mail.
- Conflito de e-mail/CPF/CNPJ com conta que o cliente não reconhece.
- Pedido de troca de e-mail ou documento do cadastro.

## Lacunas/incertezas

- Prazo e critérios da análise não estão no código.
- Não há notificação de recusa ao solicitante no código lido; confirmar com a equipe como a recusa é comunicada.
