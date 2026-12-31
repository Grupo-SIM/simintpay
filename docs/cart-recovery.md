# Recuperação de carrinho — operação do WhatsApp

A recuperação usa o provider de WhatsApp de `@hyoretsu/providers/whatsapp`, configurado por variáveis de ambiente do backend:

| Variável              | Descrição                                                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `WHATSAPP_DRIVER`     | Driver do provider; hoje `waha`. Sem valor ou sem `WAHA_BASE_URL`, os carrinhos são registrados e nada é enviado. |
| `WAHA_BASE_URL`       | URL do WAHA, sem barra final (ex.: `https://waha.exemplo.com`).                                                   |
| `WAHA_API_KEY`        | Chave da API do WAHA, quando a instância exige.                                                                   |
| `WAHA_SESSION`        | Sessão padrão do WAHA (`default`). A sessão configurada no admin prevalece.                                       |
| `WAHA_WEBHOOK_SECRET` | Segredo do HMAC do webhook. Sem ele o webhook responde 401.                                                       |
| `CHECKOUT_BASE_URL`   | Domínio público do checkout usado no link de retomada (`?retomada=<token>`).                                      |

## Configuração

1. Suba uma instância do WAHA e conecte um número de WhatsApp (`WORKING` no status da sessão).
2. Configure `WAHA_BASE_URL`, `WHATSAPP_DRIVER=waha` e `WAHA_WEBHOOK_SECRET` no ambiente do backend.
3. Aponte o webhook do WAHA para `POST /webhook/waha`, assinando o corpo bruto (HMAC-SHA512 em `X-Webhook-Hmac` ou HMAC-SHA256 em `X-Webhook-Signature`).
4. Em `admin/taxas`, seção **Recuperação de carrinho**, informe o número e a sessão do WAHA e deixe **Enviar** ligado.
5. Ajuste percentual (padrão 50% do líquido), régua (30 min / 24 h / 72 h; 10 min para cartão recusado), janela (9h–20h no fuso do DDD), grupo de controle e cupom. O vendedor pode desligar em Configurações, geral ou por plataforma.

## Comportamento do worker

- Roda a cada 30 s com `FOR UPDATE SKIP LOCKED`; envia no máximo 20 mensagens por hora e 100 por dia.
- Relê o estado da venda imediatamente antes do envio; pagamento ou compra do mesmo produto encerra a sequência.
- Timeout/falha de rede após o envio fica `UNKNOWN` e a sequência é pausada sem reenvio.
- Resposta do comprador pausa a sequência; "PARAR", "sair", "descadastrar" e equivalentes geram opt-out permanente por telefone.
- Carrinhos multi-oferta (`?carrinho=`) também são capturados; a coparticipação sai do líquido de cada vendedor por linha do carrinho.
- Cupom: na 3ª mensagem, quando o vendedor autorizou cupom e o desconto máximo é maior que zero, o worker cria um cupom de uso único (`VOLTEI…`) para a oferta, válido por 7 dias, e o link de retomada já o aplica (`&cupom=`).
- Contato manual pelo painel (`/recuperacao-carrinho`) pausa a automação e não gera coparticipação.
- A coparticipação só nasce para venda cuja mensagem foi aceita antes do pagamento; é liquidada em `settleRecovery` junto com o líquido do vendedor e revertida em mediação, estorno, chargeback e estorno parcial.

## Retenção

Carrinhos e mensagens ficam por 90 dias; o opt-out é permanente. A exclusão LGPD do checkout já apaga os carrinhos e mensagens do titular.
