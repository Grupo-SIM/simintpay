---
id: oferta-entrega-arquivos-email
titulo: Entrega da oferta - PDFs, imagem, e-mail e redirecionamento
persona: vendedor
area: produtos-vendas
palavras_chave:
  [
    entrega,
    entregar produto,
    enviar PDF,
    ebook,
    arquivo,
    anexo,
    e-mail de entrega,
    mensagem do e-mail,
    URL de redirecionamento,
    página de obrigado,
    imagem do checkout,
    comprador não recebeu,
    produto digital,
    anexar arquivo,
  ]
fontes:
  - frontend/src/app/(dashboard)/ofertas/components/OfferAssetsSection.tsx
  - frontend/src/app/(dashboard)/ofertas/components/OfferFormScreen.tsx
  - frontend/src/app/(dashboard)/ofertas/offer-form.ts
  - backend/src/modules/offer/offer-assets.service.ts
  - backend/src/modules/offer/offer-delivery.ts
  - backend/src/modules/offer/offer-fulfillment.ts
---

# Entrega da oferta: PDFs, imagem, e-mail e redirecionamento

**Objetivo**: configurar o que o comprador recebe depois de pagar (e-mail com mensagem e PDFs, redirecionamento) e a imagem mostrada no checkout.

## Pré-requisitos

- Oferta já **salva** (arquivos e imagem só podem ser enviados depois de criada: "Salve a oferta para anexar PDFs de entrega e a imagem do funil.").

## Passo a passo

1. Edite a oferta e abra o bloco **Entrega** ("Configure o redirecionamento e o e-mail enviados após o pagamento.").
2. **URL de redirecionamento após o pagamento**: ex.: `https://seusite.com/obrigado`.
3. **Mensagem do e-mail de entrega**: texto enviado ao comprador depois de pago. Há uma **pré-visualização do e-mail** logo abaixo.
4. **Arquivos entregues por e-mail (qualquer formato, até 100 MB cada)**: botão **Enviar arquivo** (aceita vários). Para tirar um arquivo, botão de lixeira ao lado ("Remover NOME").
5. **Imagem no checkout (PNG, JPG, WEBP ou GIF, até 5 MB)**: **Enviar imagem** / **Trocar imagem** / **Remover**.
6. **Salvar** a oferta para gravar URL e mensagem. PDFs e imagem são gravados na hora do upload, sem esperar o Salvar.

## Resultado/estados

- Depois do pagamento aprovado, o comprador recebe um e-mail com a mensagem (ou texto padrão), os PDFs anexados e o link de redirecionamento.
- Se só houver PDFs: e-mail só com os arquivos. Se só houver URL: e-mail de confirmação com o link. Sem mensagem, PDF nem URL: nenhum e-mail de entrega.
- Upsell/downsell enviam e-mail próprio só com o material da própria oferta.

## Regras e limites

- Até **10 arquivos** por oferta, de qualquer formato (PDF, EPUB, MOBI, ZIP...), cada um até **100 MB**.
- Os arquivos vão anexados até somarem 18 MB; os que não cabem, e os formatos que provedores de e-mail bloqueiam (ZIP, EXE...), vão como **link de download** no mesmo e-mail. O link para de funcionar se a venda for estornada ou se o arquivo for removido do produto.
- Imagem: PNG, JPG, WEBP ou GIF, até **5 MB**; aparece no checkout quando a oferta é vendida como bump/upsell/downsell.
- Mensagem do e-mail: até 20.000 caracteres. URL: até 2048 caracteres, `http` ou `https`, sem usuário/senha e **sem endereços internos** (localhost, redes privadas, `.local`, `.internal`, IPs internos).
- A entrega é feita na liquidação do pagamento.

## Erros e mensagens comuns

- "A mensagem do e-mail deve ter no máximo 20.000 caracteres."
- "URL de redirecionamento: URL inválida." / "...: Use uma URL http(s)." / "...: A URL não pode conter credenciais." / "...: Host não permitido." / "...: Endereço de rede interna não permitido." / "URL de redirecionamento muito longa."
- "Máximo de 10 arquivos por oferta" -> já tem 10 PDFs; remova algum.
- "Não foi possível enviar os arquivos." / "Não foi possível enviar a imagem." / "Não foi possível remover o arquivo." / "Não foi possível remover a imagem." / "Não foi possível carregar os arquivos."
- "Use uma imagem PNG, JPG, WEBP ou GIF" -> formato inválido.
- "Envie uma imagem" -> nenhum arquivo selecionado.
- "Arquivo não encontrado" -> arquivo já removido.

## Perguntas frequentes

**Como entrego um ebook/PDF automaticamente?** Edite a oferta, **Entrega** > **Enviar arquivo**. Cada compra aprovada envia o arquivo por e-mail.

**O comprador diz que não recebeu o e-mail.** Peça para olhar spam; confirme que a compra está aprovada (em **Transações**) e que há mensagem, PDF ou URL configurados. Se tudo estiver certo e o e-mail não chegou, escalar.

**Posso enviar um link em vez de PDF?** Sim: coloque o link na **Mensagem do e-mail de entrega** ou em **URL de redirecionamento após o pagamento**.

**Meu arquivo é grande.** Até 100 MB basta enviar normalmente: o comprador recebe um link de download no e-mail. Acima disso, hospede em outro lugar e envie o link na mensagem.

**Por que não consigo subir arquivo ao criar a oferta?** Salve a oferta primeiro; o upload só existe na edição.

**A imagem aparece no checkout principal?** Segundo o texto da tela, é a imagem exibida no checkout/funil (principalmente quando a oferta é vendida como bump, upsell ou downsell).

## Quando escalar para humano

- Compra aprovada sem e-mail de entrega após conferir a configuração.
- Erros repetidos de upload (arquivo válido e abaixo do limite).

## Lacunas/incertezas

- Onde exatamente a imagem aparece no checkout da oferta principal (além do funil) é decidido pelo app de checkout; não confirmado aqui.
