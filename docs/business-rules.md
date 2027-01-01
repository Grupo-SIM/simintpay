# Plataformas e configuração financeira

## Detalhe da transação para clientes

O detalhe `GET /transacoes/:id` só entrega a clientes (donos e coprodutores) campos do universo SimIntPay; MDR/taxa da adquirente, 3DS, lucro master e campos crus do gateway são exclusivos do admin.

## Piso efetivo de custo da adquirente

O piso por método/canal/parcela considera somente adquirentes ativas e a tabela mais recente de cada uma. O percentual efetivo é o maior `ratePpm + interestPpm` de uma mesma adquirente, nunca a soma dos máximos separados; o custo fixo usa seu próprio máximo. Na DOM, MDR de 3,99% mais juros de 4,31% resulta em piso de 8,30%, sem capitalização ou nova multiplicação pelas parcelas. Juros zero preservam o MDR. Esse piso alimenta `finance/acquirer-costs` do núcleo de plataformas e `costs` da integração Delivery, sem alterar tabelas brutas nem a base e o arredondamento do estimador de custo monetário.

## Valor mínimo de ofertas

Não há valor fixo. O piso é o menor valor, à vista no canal online, em que o líquido do vendedor é positivo e a margem SimIntPay não é negativa, calculado do custo da adquirente (fixo + percentual) e da taxa SimIntPay da política financeira vigente da plataforma. Vale o maior piso entre os meios aceitos, arredondado para reais inteiros; meio sem custo ou política configurados não impõe piso (mínimo de R$ 0,01). Exemplo: boleto com custo fixo de R$ 4,49 e margem de R$ 5,50 resulta em R$ 10; crédito DOM (R$ 1,00 + 3,99%) pede o piso que cubra esse custo mais a margem configurada. `OfferService` calcula o piso em toda criação e edição de valor (`offer-minimum.ts`).

## Taxa alvo

Define quanto o vendedor paga no total das taxas SimIntPay normais (ex.: 10% do valor da compra, sem juros), com a margem SimIntPay calculada automaticamente. O padrão global fica no documento da política `GLOBAL` (`targetFeePpm`, milionésimos do valor da compra) e vale para todas as plataformas cadastradas. `Platform.targetFeePpm` é a exceção por plataforma: `null` herda o global, `-1` desliga e qualquer valor ≥ 0 (inclusive `0`, taxa alvo de 0%) substitui. Só admin altera, via `PATCH /platforms/:tag/financial-policy` (`tag=GLOBAL` para o padrão; `null`/ausente desliga o global). Cada transação cobra do vendedor a maior taxa de processamento entre as adquirentes ativas (MDR + fixo da parcela/canal) mais um adicional SimIntPay que completa a taxa alvo; se a adquirente mais cara já custar mais que o alvo, o adicional é negativo: a SimIntPay absorve a diferença (margem negativa) e o vendedor paga exatamente o alvo. O cashback DOM não conta na taxa alvo: o custo da adquirente usado nela exclui o cashback, que o vendedor paga à parte, somado à taxa (taxa alvo de 10% com cashback de R$ 3,00 cobra 10% + R$ 3,00), sem alterar a margem SimIntPay; o valor fica gravado no snapshot (`cashbackCents`) e reduz o líquido, base das participações de co-produção, afiliados e margem, que portanto são calculadas após taxas e cashback. A taxa alvo substitui somente as taxas SimIntPay manuais (fixo e %), que permanecem gravadas. Juros (da adquirente, SimIntPay e repasse ao comprador) e taxas aditivas não fazem parte do cálculo e seguem as regras normais. A taxa alvo vale só nos modos em que o vendedor paga taxas (`SIMINTPAY_ONLY`, `BOTH`, respeitando `targetFeeOff` da modalidade); em `ADDITIVE_ONLY` ela é ignorada. As simulações exibem as taxas dinâmicas. Vale para novas cobranças de plataformas cadastradas (cobranças sem plataforma, como `CLIENT:`/`USER:`, não são afetadas), substitui os modos Delivery nos pagamentos canônicos e exige tabela de custo da adquirente configurada.

## Sincronização de taxas DOM

A negociação DOM sincroniza crédito online (1–12x), Pix online e boleto, além de Pix, débito e crédito físico (1–12x) no canal POS. Custos fixos iguais a zero são preservados; MDR e juros `interest_rate_our` permanecem componentes separados. As taxas físicas incidem sobre o valor original. Como a tabela de custos guarda uma linha por modalidade/canal/parcela, diferenças entre bandeiras usam o maior MDR + juros de uma mesma bandeira, nunca máximos separados. A negociação completa é validada antes de gravar; blocos físicos ausentes, parcelas incompletas ou taxas inconsistentes impedem atualização parcial. A sincronização mantém registros históricos e não recalcula transações anteriores.

## Cadastro e dono

Plataforma existe somente após cadastro explícito em `Platform`, com dono obrigatório em `User`. Usuário ativo cria plataformas próprias; administrador atribui e transfere para outro usuário ativo. Uma pessoa pode possuir várias plataformas. Tags `GLOBAL`, `SIMINTPAY` e `CLIENT:<email>` são contextos financeiros reservados, não plataformas descobertas.

Administração SimIntPay não possui plataformas. Atlas e Áreaflix pertencem ao Grupo SIM, conta cliente separada. Criação administrativa exige dono explícito; criação e transferência rejeitam contas administrativas como donas. Tags nunca implicam propriedade da SimIntPay nem retenção de repasse. Consolidado e resultados mensais incluem o líquido de todas as plataformas nos repasses aos donos. Receita SimIntPay inclui somente suas taxas e margens; campo legado `lucroPlataformasSemRepasse` permanece zero e `totalRepasseReal` equivale a `totalRepasseConsolidado`. Nenhuma transferência ou reatribuição de histórico é automática.

Platform é cadastro único de produto/plataforma. `Platform.ownerUserId` permite vários produtos por dono. `User.platformId` conserva vínculo explícito legado de usuário com uma plataforma; não determina nem limita produtos possuídos. Produto não cria módulo paralelo. Nome, e-mail, documento, webhook, descrição ou posse de token não criam plataforma, dono ou usuário. Rotinas de descoberta e seeds de plataformas foram removidas. Tags históricas nas transações continuam servindo para agrupamento; não criam cadastro.

## Custos e juros

Custos de adquirente nunca são constantes nem configuração manual no código: vêm só da tabela sincronizada (`AcquirerFeeSchedule`), com o maior custo entre as adquirentes ativas por faixa (método, canal, parcela). Sem linha sincronizada o custo é zero, nunca um valor presumido. O débito online usa o contrato `debit_physical` da DOM, que não expõe contrato online. Taxas da SimIntPay resolvem override da plataforma no banco → override GLOBAL no banco → padrão do código. Variáveis de ambiente de taxas não participam. Override com zero é válido; `null` remove override. Administrador mantém custos pela API de taxas existente. Juros do comprador pertencem ao dono da plataforma, em `customerInterestRates`, com parcelas 1–12 e valores decimais entre 0 e 1. `absorbCustomerInterest` desativa juros da plataforma. Link avulso em 1x e PIX continuam sem juros.

`MDR_PIX`, `MDR_CC_*`, `MDR_CC_MASTER_*`, `MDR_LINK_*`, `LINK_COST_*`, `TAXA_BOLETO_DOM*` e `POS_MDR_*` não existem mais; custos e juros por parcela vêm da tela de taxas (política financeira) e da tabela sincronizada. Tabelas antigas foram capturadas na migração. Links não aceitam override individual de juros, cashback ou taxa de débito. Custos e juros são independentes. No cálculo de links, receita de juros pertence à plataforma; gateway, custos SimIntPay e taxas fixas são descontados uma vez.

Margem negativa é permitida. Simulação autenticada informa margem e `negativeMargin` em cada parcela. Alterações de custos/juros retornam avisos por item numa simulação de R$ 100; simulação aceita outro valor para avaliar valores reais. Simulação informa estimativa, não liquidação do gateway.

## APIs

- `GET/POST /platforms`: listar/criar. Body de criação: `tag`, `name`, `ownerUserId` opcional somente para admin.
- `DELETE /platforms/:tag`: dono ou administrador exclui cadastro e integrações; vínculos de membros são desfeitos pelo banco. Histórico com vínculo protegido impede exclusão (409); nesse caso, desativar via PATCH. Não altera carteiras ou lançamentos financeiros. Sessão de integração não pode excluir.
- `PATCH /platforms/:tag`: nome, estado ativo, adquirente, absorção; transferência exclusiva do admin.
- `PATCH /platforms/:tag/customer-interest-rates`: `{ "rates": { "1": 0.0152, "2": 0.0352 } }`, atualização parcial.
- `GET /platforms/:tag/customer-interest-rates/simulation?amount=100`: comprador, custos, líquido e margem por parcela.
- `GET /platforms/:id/integrations`: configurações públicas e segredos mascarados.
- `PUT /platforms/:id/integrations/:key`: `{ "value": "..." }`; `null` remove.

Cadastro de operações valida uma única plataforma ativa atribuída ao usuário ou seu módulo. Credenciais da plataforma selecionada nunca usam token de outra plataforma como fallback. Token de entrada cadastrado permite apenas endpoints de criação previstos no guard, com plataforma fixada e sem privilégio administrativo. JWT exige usuário ativo e usa papel atual do banco. Conta ou plataforma inativa deixa de autenticar integrações.

## Credenciais e ambiente

URLs, tokens, webhooks, opções de sincronização e terminais específicos ficam em `PlatformIntegration`. Segredos usam AES-256-GCM; token de entrada também recebe hash SHA-256 para autenticação. Leituras públicas de gerenciamento nunca retornam segredo. `PLATFORM_CONFIG_ENCRYPTION_KEY` contém 64 caracteres hexadecimais e deve ser preservada em backup seguro e fornecida ao processo em produção. Perder/trocar chave sem recifrar impede leitura dos segredos.

Variáveis de infraestrutura global (banco, Redis, SMTP, armazenamento, JWT, gateway global e URLs gerais) permanecem no ambiente. Cache de registro/integrações renova após 30 segundos e fecha acesso em falha/expiração; alterações administrativas recarregam cache.

Falha de descriptografia exclui toda a configuração da plataforma afetada do cache, inclusive URLs públicas, sem interromper a inicialização da API ou o carregamento das demais plataformas. O diagnóstico identifica plataforma e chave de configuração, nunca valores secretos. Recuperação exige restaurar a chave original ou recadastrar as credenciais afetadas; recarregar o cache remove valores anteriores.

## Migração e carteira

Identificação física aceita `[ORIGEM:MAQUINETA]`, `Terminal:` ou `Maquineta`; serial do terminal preserva hífens. Consultar histórico não modifica dono, transações ou carteira.
Equivalente escopado e somente leitura: `GET /platforms/:tag/finance/machines` (`finance:read`; `page`, `limit` até 100, `startDate`, `endDate`). Usa apenas a plataforma autenticada e seu dono atual (sem CPF/tenant em parâmetros), mesmos filtros e lista vazia se plataforma/dono inativos; valores em centavos (`amountCents`, `netAmountCents`).

Registro central de maquinetas (`PlatformMachine`): o admin cadastra o serial (único globalmente, normalizado em maiúsculas e sem espaços nas pontas, com observação opcional), atribui a uma plataforma, reatribui (exige confirmação explícita `reassign`), libera (volta ao estoque) ou aposenta. Só atribui a plataforma ativa de dono ativo e não expurgado; escrita em transação serializável com versão otimista (conflito retorna 409) e evento append-only (`PlatformMachineEvent`). A DOM não expõe terminal em sua API, então o registro só associa serial a plataforma e não provisiona nada na adquirente. O webhook `CHARGE-*` é o caminho principal: atribui a venda física pelo serial. O sync periódico (listagem sem serial) é rede de segurança e cai no CNPJ de `MACHINE_DOCUMENTS`. A DOM pode enviar texto genérico em vez do serial; essa venda não é atribuída pelo serial. Reatribuir, liberar ou aposentar nunca altera transações já sincronizadas: só vendas novas seguem o novo dono. A tabela é a única fonte de seriais (serial liberado ou aposentado nunca é atribuído). Um único leitor (cache de 30 segundos, renovado ao escrever) atende webhook e sync. Admin: `/admin/maquinetas/registro`; o dono lê só os seriais da própria plataforma em `GET /platforms/:tag/finance/machines/serials` (`finance:read`, sem parâmetro de tag ou CPF).

A migração `20261014000000_unify_platform_identity` substitui vínculos de TenantModule por referências diretas a Platform e remove entidade antiga. Usa exclusivamente associação explícita anteriormente registrada em `Platform.tenantModuleId`; vínculo de usuário sem correspondência bloqueia migração com `PLATFORM_LINK_MISSING`. Não escolhe dono por e-mail/documento/slug, não cria plataforma/usuário e não altera carteiras ou lançamentos. Artefato SQL foi preparado localmente; aplicação em banco exige autorização específica. Preflight em `scripts/diagnose-platform-identity.sql` identifica vínculos faltantes.

Script antigo `migrate-owned-platforms.ts`, setup DOM e SQL manual de conta técnica estão desativados. Histórico anterior permanece no Git. Migrações SQL históricas permanecem imutáveis.

Carteira pertence ao usuário, não à plataforma. Plataformas com mesmo dono compartilham carteira; selecionar plataforma define política do saque e persiste `WithdrawRequest.platform` (sempre a tag oficial, em maiúsculas, também pelos aliases antigos), sem criar saldo separado. Relatórios agrupam tags explícitas; histórico sem tag de dono compartilhado fica não identificado. Resumo marca `walletScope=shared-owner` quando saldo não é individualizável. Manutenção antiga que zerava/recalculava carteira inteira por plataforma é bloqueada quando dono possui várias plataformas. Nos saldos por plataforma (relatório de saldos de carteiras), o saldo é a parcela da carteira daquela plataforma: créditos de produto (venda, comissão, coprodução, afiliado e coprodução de margem, atribuídos à plataforma que originou a venda e não à SimIntPay) menos os movimentos `WITHDRAW_*` do BalanceLog daquela plataforma (pendentes reservam saldo). Saque com plataforma escolhida gera uma linha na tag dela; saque geral continua sendo um único `WithdrawRequest`, mas a reserva é distribuída em linhas `WITHDRAW_REQUESTED` por plataforma, proporcional ao saldo disponível de cada bucket (parcela de "Outros" marcada com `metadata.allocation = 'unidentified'`), e aprovação/rejeição reaplicam as mesmas linhas. Assim a soma dos buckets fecha com a carteira. Saque histórico sem distribuição (log sem tag) não entra em nenhum bucket. Ajuste, conciliação e lançamento manual entram no saldo da plataforma indicada em seu próprio `platformTag` (a tag tem precedência sobre o tipo do movimento); sem tag, alteram apenas o saldo da pessoa. Débito administrativo (cobrança por débito) sem plataforma é rateado como o saque geral, até o disponível de cada bucket; o que exceder fica em "Outros". `WithdrawRequest.platform` não alimenta mais o saldo por plataforma: a fonte é o ledger. Os cards mostram o saldo acumulado.

Todo usuário criado pelos fluxos da API recebe carteira zerada na mesma operação atômica do cadastro. Garantir carteira existente é idempotente e nunca redefine saldos. Checkouts canônicos e legados de PIX e cartão inicializam carteira ausente do dono ou comerciante validado com saldo e saldo bloqueado zerados antes de cobrar. A inicialização concorrente usa `upsert` e preserva integralmente carteiras existentes; não credita pagamento antecipadamente.

## Núcleo canônico de plataformas

Operações canônicas usam `/platforms/:tag/payments`, `/finance`, `/reports`, `/events`, `/sync` e `/maintenance`. Cadastro/configuração/juros continuam nas APIs existentes. Valores novos usam centavos inteiros; cálculos usam `Prisma.Decimal`. Resolução consulta cadastro, dono ativo e papel atual antes de qualquer adapter. Tags corporativas exigem admin no cadastro.

`INBOUND_TOKEN` autentica somente plataforma vinculada e dono atual; transferir dono não reemite token. Sem `INBOUND_OPERATIONS`, os escopos padrão são `affiliates:read,catalog:read,catalog:write,events:read,finance:read,finance:withdraw,links:read,links:write,payments:create,payments:read,pixels:read,subscriptions:read,subscriptions:write,vouchers:read,vouchers:write`, inclusive para tokens existentes sem configuração explícita. `INBOUND_OPERATIONS` permite associação administrativa explícita de operações separadas por vírgula; a lista configurada substitui os padrões. Manutenção exige sessão de admin, nunca token de integração. Nenhum corpo substitui contexto autenticado. Configuração ausente não infere token de contas históricas. Diagnóstico administrativo lista vínculos faltantes sem expor segredos.

Relatórios canônicos atribuem somente transações com marca explícita da plataforma. Saldo continua pertencendo ao usuário; dono de várias plataformas recebe `walletScope=shared-owner`. Manutenção de carteira compartilhada fica bloqueada. Saques canônicos reservam carteira e usam idempotência vinculada à plataforma.

Uma futura integração Return Bet será uma nova integração canônica; não há lógica específica dela na plataforma.

Barramento único mantém canal por tag e espécie de evento; facades legadas preservam payloads e nomes SSE. Scheduler único percorre plataformas configuradas; chamadas simultâneas por plataforma compartilham execução. Contratos legados estão inventariados em `docs/legacy-platform-routes.md`; permissões antigas não se aplicam às APIs canônicas.

Comerciantes canônicos usam `IntegrationMerchant.integrationKey=platform:<id>` e associam conta ativa já cadastrada por CNPJ. Rotas antigas de integração resolvem `LEGACY_MERCHANT_KEYS` cadastrado pelo admin; vínculo ausente/ambíguo retorna 422 e nunca escolhe Zero Grau automaticamente. Cadastro genérico de comerciante não cria usuário técnico. Exceção explícita: `PUT /internal/integrations/sim-delivery_<slug>/merchants/:companyId/owner`, autenticado pelo token interno, cria o primeiro dono ativo por email com senha opcional, carteira zerada e vínculo `IntegrationMerchant` na mesma transação. CNPJ é opcional nesse fluxo e sincroniza com `User.cnpj` e `IntegrationMerchant.cnpj` quando configurado no Sim Delivery. Email/CNPJ de outra conta são conflitos; repetição preserva senha e saldos; conta inativa ou expurgada exige revisão administrativa. Sem senha, envia link próprio de definição de senha da SimIntPay após commit. Não cria sessão, cadastro DOM ou lançamento financeiro. Cadastro da empresa no Delivery reserva plataforma pendente via `PUT /internal/integrations/sim-delivery_<slug>/merchants/:companyId/platform`: cria apenas `DeliveryPlatformRegistration`, sem usuário, senha ou carteira. Primeiro dono conclui plataforma ativa, titularidade, carteira e associação na mesma transação; plataformas novas têm credenciais canônicas próprias criptografadas e permissões de pagamentos, leitura/saque financeiro, gerenciamento de comerciantes e sincronização. Para novas plataformas, registro pendente mantém o mesmo id da plataforma concluída; vínculos legados preservam id da plataforma existente. Empresas anteriores sem reserva são compatíveis: cadastro do primeiro dono cria a reserva e conclui o fluxo. Vínculo explícito já existente é preservado, sem trocar plataforma ou titular; ambiguidades e plataformas/titulares inativos bloqueiam o fluxo. Antes da conclusão, mudança de slug acompanha a reserva pelo companyId sem trocar seu id; vínculo já concluído não muda de integração automaticamente. Repetições não rotacionam credenciais, não alteram senha e não zeram saldo. Disponibilização exige aplicar migration de reservas e publicar SIM INT PAY antes do Delivery.

Webhooks canônicos em `/platforms/:tag/webhooks/:acquirer` exigem autenticação com `WEBHOOK_SECRET` da plataforma: DOM valida HMAC-SHA256 do corpo bruto (`x-webhook-signature`). Validam adquirente e marca da transação antes de chamar processamento compartilhado. Transição financeira usa comparação de status no banco; concorrente perdedor não credita saldo nem comissão. Transação histórica continua liquidando na carteira original após transferência. Eventos não são publicados entre plataformas.

Suporte canônico atual de pagamento: PIX DOM para plataformas genéricas e adapters Atlas/Bosque/Renovada/Zero Grau. Outros contratos corporativos exigem adapter próprio e retornam 422 até sua implementação. Cartão canônico DOM aceita token, titular, BIN, bandeira e parcelas 1–12, sem armazenar token reutilizável; contratos antigos de cartão continuam nos adapters legados. Manutenção canônica aceita `zero-wallet` com `{ reason }` e `set-balance` com `{ balanceCents, lockedBalanceCents?, reason }`. Exige admin e vínculo exclusivo; outras operações retornam 422. Contratos corporativos pré-existentes permanecem disponíveis nos aliases inventariados.

Pagamentos canônicos usam chave idempotente por plataforma/comerciante. Replay exige contrato idêntico, incluindo digest do cartão. Falha de transporte incerta mantém draft e responde `PAYMENT_PROCESSING` em novas tentativas, evitando cobrança repetida. Taxas gravadas usam liquidez e MDR da parcela; liquidação não recalcula esses valores.

Sincronização ignora status desconhecidos e valores inválidos. Pagamento concluído não regride para pendente/falha. Transações canônicas conservam valor bruto, líquido e taxas gravados; estorno desconta líquido original. Polls concorrentes da mesma plataforma compartilham execução, inclusive chamadas legadas. A fachada do antigo cron global delega ao único scheduler de plataformas cadastradas/configuradas, sem credencial master de fallback.

Correções administrativas de carteira usam transação serializável, revalidam dono/plataforma ativos e impedem carteira compartilhada mesmo quando outra plataforma está inativa. Comparação da versão evita sobrescrever saldo concorrente. Auditoria inclui valores anteriores/posteriores e motivo; histórico de transações não é apagado. Atlas, Revalida e Bosque delegam suas correções ao mesmo núcleo.

## Capacidades corporativas canônicas

`POST /platforms/:tag/subscriptions/plans` aceita `{ name, amountCents, frequency, description? }` para BETAI, PAGATG, CONTROLE-MOTORISTA e CONTROLE-PATRIMONIAL. Frequência: SEMANAL/MENSAL/ANUAL. Delega ao mesmo caso de uso de assinatura existente, fixa dono/tag e exige DOM; outra adquirente retorna 422 antes de qualquer gravação. `GET /platforms/:tag/subscriptions/:code/status` consulta somente assinatura identificada pela plataforma e dono atual. `GET /platforms/:tag/saas/access?email=...` consulta acesso SaaS da tag, sem misturar clientes de mesmo dono. Acesso continua sendo concedido pelos fluxos compartilhados de pagamento/webhook.

PAGATG expõe `/platforms/PAGATG/vouchers`: GET lista, POST cria, POST `/validate` valida e DELETE `/:id` remove. Desconto percentual usa `discountRate` decimal de 0 a 1; desconto fixo usa `discountAmountCents` inteiro. O adapter converte uma vez para contrato do VoucherService e força dono/canal PAGATG. Corpo não escolhe dono, canal ou recurso arbitrário.

BETAI expõe POST `/platforms/BETAI/billing` com `{ amountCents, title?, dueDate?, email? }`, GET `/billing/:code/status` e POST `/billing/subscriptions/cancel` com `{ code }`. Cobrança delega ao núcleo de links e registra Cobranca PAYABLE; não lança saldo diretamente. Registro opcional do link DOM pode falhar mantendo checkout local, como no contrato antigo, sem trocar adquirente. Configuração ausente continua erro explícito. Cancelamento usa DOM_TOKEN da plataforma e retorna quantidade de cancelamentos remotos bem-sucedidos, permitindo tentativa explícita dos restantes.

Aliases `/internal/betai/*` preservam header interno, campos em reais e respostas antigas; apenas traduzem contrato e delegam ao mesmo serviço. Dono vem de BETAI cadastrada, nunca de MASTER_ADMIN_EMAILS ou conta técnica. Histórico avulso sem identificação explícita BETAI não é atribuído automaticamente à plataforma. Associação/configuração precisa ser feita pelo admin. Novas rotas usam `billing:read`, `billing:write`, `subscriptions:read`, `subscriptions:write`, `vouchers:read` ou `vouchers:write`, cadastrados explicitamente em INBOUND_OPERATIONS; nenhuma permissão legada é herdada.

## Credencial DOM das ofertas legadas

Existe uma única conta DOM: todas as plataformas cobram com o `DOM_TOKEN` do ambiente do backend. Não há token DOM por plataforma; sem o `DOM_TOKEN` do ambiente, o erro de configuração permanece explícito.

## Painel do cliente e notificações de vendas

Cliente aprovado cria/edita somente os cinco produtos atuais de sua propriedade: planos, planos PIX, links de pagamento/assinatura e boletos. Valor mínimo R$ 14,99 para os produtos legados (ofertas têm piso próprio, ver abaixo). Sessão de admin mantém seu escopo; clientes não alteram proprietário, código público, taxas ou vínculos administrativos. URLs administrativas não autorizam cliente; endpoints de dashboard, cobranças e taxas próprias mantêm acesso autenticado por usuário.

Estorno parcial (Dom): a Dom mantém a transação `paid` e informa o acumulado em `refunds.total_refunds` (centavos). A SimIntPay trata esse total como fonte de verdade: a diferença para `Transaction.refundedAmount` vira uma linha de `TransactionRefund` (idempotente por total acumulado) e a venda continua `COMPLETED`. O líquido revertido (`refundedNetAmount`) e o débito da carteira do dono são proporcionais ao bruto devolvido, calculados sobre o acumulado (sem acumular resíduo), e o débito segue o crédito efetivamente registrado em `BalanceLog`. A comissão de afiliado legada é revertida na mesma proporção (`AffiliateCommission.reversedAmount`). Estorno acima do valor da venda é recusado e nada é debitado. Estorno que zera o saldo é gravado sem débito próprio e o status `REFUNDED` reverte só o que falta. Vendas com snapshot de liquidação (coprodução, afiliado, margem) revertem cada alocação (`CoproductionAllocation`, `AffiliateAllocation`, `MarginAffiliateAllocation`, inclusive a parte do dono) na mesma proporção: a reversão acumulada de cada beneficiário é `round(valor × estornado/bruto, 2)`, o débito é essa reversão menos `reversedAmount` já aplicado, com ações `COPRODUCTION_PARTIAL_REFUND`, `AFFILIATE_PARTIAL_REFUND` e `AFFILIATE_MARGIN_PARTIAL_REFUND`; o estado da alocação só muda no estorno total, que reverte apenas o restante (`valor − reversedAmount`). Em alocação `LOCKED` (em mediação) o débito também libera a reserva correspondente. Proporção do líquido e retenção de MDR no estorno ainda não foram confirmadas com a Dom. Apenas a Dom é suportada. O admin e o dono da venda/plataforma (nunca coprodutor ou afiliado; para eles a transação responde 404) podem iniciar o estorno (total ou parcial) pela SimIntPay em `POST /transacoes/:id/estorno` (`{ amount?, reason? }`, `amount` em reais; ausente estorna o saldo restante), que chama `POST /transactions/{id}/refund` da Dom (valor em centavos, formato do `amount` ainda não confirmado em sandbox). Só vale para venda `COMPLETED`, com adquirente de capacidade `refund` e saldo estornável; valor acima do saldo é recusado. A chamada não altera carteira nem status: a reversão financeira chega pelo webhook/sincronização da Dom, pelo mesmo caminho do estorno feito fora do sistema. O detalhe da transação expõe `refundable` (admin ou dono) para exibir o botão "Estornar na adquirente".

Relatórios e dashboards: valor de estorno é `netAmount` das linhas `REFUNDED`/`CHARGEBACK` mais `refundedNetAmount` das linhas `COMPLETED` parcialmente estornadas (nunca os dois na mesma linha, evitando contagem dupla). A contagem de estornos inclui vendas parcialmente estornadas; a venda continua em "vendas" e a receita líquida desconta apenas a parte estornada (em coprodução, proporcional à parte do dono). Listagem e detalhe da transação expõem `refundedAmount`/`refundedNetAmount` e, no detalhe, `refund` com `remainingAmount`/`remainingNetAmount`; `refundedNetAmount` é nulo para afiliados. O dono nunca recebe custo da adquirente nem margens.

Dashboard do cliente integra a coprodução às próprias métricas: transações, vendas (valor e gráfico) e receita líquida somam as participações já creditadas (`AVAILABLE`) ao que o cliente vende; mediação e estornos não entram. Não há card separado de coprodução; a listagem de recebimentos fica em relatórios.

Edição preserva campos não apresentados no formulário e links públicos. Recorrência legada de planos é recuperada do plano exato no gateway, sem inferir frequência/repetições/retentativa. Se configuração não puder ser recuperada, erro impede edição em vez de gravar valores presumidos. Alteração de preço/recorrência cria configuração no gateway mantendo ID/código locais; assinaturas existentes conservam seu plano do gateway.

Web Push é opt-in por dispositivo para cliente aprovado. Cadastro recebe assinatura padrão do navegador; usuário vem da sessão. Endpoint tem associação única a usuário; troca remove entregas anteriores. Remoção autenticada do próprio dispositivo continua permitida depois de revogar aprovação, para concluir logout.

Trigger PostgreSQL registra primeira aprovação COMPLETED dentro da transação da venda, inclusive criação já aprovada, independentemente de webhook/reconciliação. Migração marca vendas anteriormente aprovadas sem criar entregas; importações históricas mantêm data original e não alertam. Cada evento/assinatura tem entrega única. Processador periódico usa leases, backoff em falhas e remoção de assinaturas 404/410; push não faz parte do caminho crítico do pagamento. Payload contém somente ID da venda e valor, nunca dados pessoais do comprador. Cliente mostra “Venda aprovada” e abre /transacoes.

Navegador e sistema precisam permitir execução em segundo plano; encerramento completo ou permissões bloqueadas podem impedir/adiar entrega. Configuração VAPID e migração são locais nesta entrega. Provedor real, migração remota e publicação dependem de pedido específico.

`GET /auth/me` retorna `platform` para vínculo explícito legado e `ownedPlatforms` para todos os produtos possuídos. `walletScope=shared-owner` indica carteira compartilhada entre produtos; nesse caso resumo lê saldo persistido, sem reclassificar histórico sem tag. Criação financeira sem escolha de plataforma é rejeitada quando conta possui vários produtos.

Execução de pagamentos passa por PlatformPaymentExecution tanto nas APIs canônicas quanto nos aliases corporativos. Reserva draft, invocação do adquirente e anexação de referência compartilham implementação. Anexação usa CAS de DRAFT e nunca regride liquidação concorrente. Adapters preservam nomes, respostas, classificação e arredondamentos legados. Consulta `/platforms/:tag/payments/:paymentId` usa lookup compartilhado com aliases; múltiplas marcas TENANT conflitantes bloqueiam exposição. Plataforma transferida continua consultando pagamento explicitamente marcado, mantendo carteira histórica.

### Importação financeira por plataforma

- `POST /platforms/:tag/finance/entries` importa lançamentos PAGATG/EBOOK em centavos inteiros. JWT exige admin; credencial exige vínculo explícito e escopo administrativo `ledger:write`. Dono comum não pode emitir saldo. Identidade do corpo é rejeitada.
- PAGATG importa pagamento concluído e credita líquido na mesma transação. Ebook mantém pendências e comissões sem alterar saldo armazenado. Aliases internos usam mesmo escritor, conservando seleção histórica de conta e valores em reais.
- Referência duplicada conserva lançamento; colisão de conta/plataforma/valor retorna `LEDGER_REFERENCE_CONFLICT`. Corrida pelo índice único não repete crédito. Produto/dono/beneficiário inativos bloqueiam escrita. Importação DOM em adquirente diferente retorna `ACQUIRER_OPERATION_UNSUPPORTED`.
- Identificador de assinatura PAGATG é referência externa não única: várias faturas podem pertencer à mesma assinatura. Identificador de pagamento continua único.
- Espelhamento de plano exige vínculo explícito com conta/plataforma. Código global não autoriza sobrescrever plano de outro produto; legado sem atribuição exige associação administrativa.
- Tokens internos históricos são verificados exclusivamente no guard dos aliases financeiros inventariados. APIs canônicas mantêm autenticação própria; health Atlas permanece público.

### Acesso SaaS compartilhado

Listagem e pause/resume de assinantes CONTROLE-MOTORISTA/CONTROLE-PATRIMONIAL usam mesmo serviço nos aliases e em `/platforms/:tag/saas/subscribers`. ID de assinante sempre precisa pertencer à tag. Produto/dono inativo bloqueia operação. Pause congela dias restantes; resume restaura dias congelados. Comparação do estado anterior impede duas operações concorrentes de aplicar mudanças sobre cálculo obsoleto. Aliases mantêm acesso histórico; APIs canônicas exigem `subscriptions:read`/`subscriptions:write`.

### Projeções de dashboard

Atlas e Revalida compartilham consultas, gráficos, resumos e paginação. Adapters conservam liquidez e desconto de taxas de Revalida na coluna de líquido. Transações exigem marca explícita da plataforma; saques exigem campo de plataforma correspondente. Carteira armazenada permanece por usuário, compartilhada entre produtos. Histórico sem marca não é atribuído por dono. `/platforms/:tag/reports/dashboard/:view` aceita `stats`, `sales`, `withdrawals`, `summary`; valores monetários canônicos são centavos, com contagens separadas. Aliases preservam envelopes e reais.

### Inventário executável de aliases

`legacy-platform-contracts.ts` preserva inventário original de 144 pares método/caminho, com 136 contratos ativos e oito aliases administrativos BetAI retirados por decisão explícita do usuário. Telemetria registra somente método e template constantes desses contratos, nunca URL concreta, query, corpo ou credenciais. Checagem estrutural cobre 136 declarações ativas; testes de delegação cobrem 40 aliases financeiros. Equivalência estrutural/delegação não prova, isoladamente, todos os resultados financeiros dos 144 contratos.

### Claim de links AreaFlix

`/platforms/:tag/links/claim` exige admin; alias interno preserva credencial histórica. Ambos usam transação serializável e dono atual ativo. Links precisam associação explícita AREAFLIX. Apenas titularidade futura dos links muda: transações e ordens históricas conservam dono original. Transferência retroativa exige configuração administrativa `CLAIM_SOURCE_USER_ID`; e-mail do corpo não escolhe origem. Carteira compartilhada de origem ou saldo disponível insuficiente bloqueiam transferência. Logs históricos `AREAFLIX_CLAIM_TRANSFER` impedem novo crédito, inclusive após atualização do escritor.

### Liquidação compartilhada de webhooks

Bosque e entrada canônica usam mesmo normalizador, busca limitada à plataforma e chave de evento por produto/adquirente/pagamento/status. Valor líquido vem do lançamento persistido, nunca do corpo recebido. Marcas conflitantes bloqueiam liquidação. Permissão/signatura histórica fica somente no alias; entrada canônica exige segredo configurado. Processador publica confirmação de checkout e eventos de plataforma após transição efetiva. Variantes Master/Renovada sem consumidores foram removidas; rotas continuam delegando ao processador ativo pela fila existente.

### Projeções administrativas e saldo atribuído ao produto

Relatórios administrativos de plataformas, consolidado e vendedores usam o mesmo núcleo que os aliases. O consolidado canônico publica valores monetários com sufixo `Cents`; contagens continuam inteiras sem conversão. Relatórios revalidam cadastro ativo e dono atual antes das consultas. Carteira de dono com vários produtos permanece compartilhada.

`GET /platforms/:tag/finance/balance` exige `finance:read` e oferece projeção por produto, também quando o dono possui outras plataformas. Soma o líquido persistido de transações concluídas do dono atual com marca exclusiva da plataforma; desconta saques aprovados/concluídos identificados pelo produto e separa reservas pendentes. Retorna valores em centavos, saldo atribuído e saldo da carteira do dono separadamente. Não altera carteira nem autoriza saque pelo saldo projetado. Histórico de donos anteriores permanece com seus titulares.

Histórico sem marca, marcas conflitantes, saques sem plataforma e transações sem líquido persistido não são distribuídos entre produtos. Contadores e `historicalAttributionComplete` tornam essas lacunas explícitas. Saldo atribuído pode ser negativo; disponibilidade projetada tem piso zero. Regras de saque continuam aplicando disponibilidade da carteira compartilhada.

Streams legados de Atlas/Bosque/Renovada/Revalida usam projeção única do barramento, preservando headers, nomes, IDs e heartbeat imediato/a cada 20 segundos. Eventos permanecem isolados por produto.

Espelhamento administrativo de Atlas/Revalida usa núcleo transacional único. Espelha carteira do dono como projeção de compatibilidade; não cria plataforma, usuário técnico ou carteira financeira. API canônica `POST /platforms/:tag/sync/owner-mirror` exige `sync:run`, revalida dono e retorna centavos; aliases conservam reais e autenticação histórica.

Reconciliação manual Renovada e `POST /platforms/:tag/finance/reconcile` compartilham seleção por marca exclusiva, adquirente DOM e credencial cadastrada do produto. Canônico exige `sync:run` e fixa dono autenticado; alias preserva token interno e seleção opcional por usuário, sempre limitada ao produto. Configuração ausente ou adquirente sem suporte retorna 422 estável, sem usar token master como fallback.

Solicitação de saque de comerciante usa mesmo escritor transacional do núcleo financeiro, nos aliases e na API canônica. Reserva verifica versão/disponibilidade da carteira; vínculo legado é revalidado contra `LEGACY_MERCHANT_KEYS`, conta e dono ativos. Registro usa tag da plataforma e adquirente cadastrado. Notificação de status é persistida no mesmo commit de banco; replay não cria nova reserva/notificação.

Sincronização histórica Atlas/Revalida compartilha persistência com polling, classificação do adapter e trava por plataforma. Importação conserva data original, estados terminais, snapshots canônicos e titular histórico; registro existente sem marca exclusiva não é adotado. Full-sync é manutenção explícita de carteira exclusiva: preserva recálculo histórico do dono e nunca distribui histórico sem tag entre produtos. Canônico `POST /platforms/:tag/maintenance/full-sync` exige admin e retorna centavos; aliases conservam envelope/unidades. O espelhamento posterior também usa núcleo único.

Comerciantes canônicos podem reutilizar associação legada existente somente por `LEGACY_MERCHANT_KEYS` explícita e sem ambiguidade entre plataformas. Não é feito backfill automático. Pagamentos, saques individuais/listagens e outbox respeitam produto e titular. Reconciliação de comerciantes não transfere transações históricas nem dinheiro entre carteiras: referências de outro titular/produto ou sem identificação retornam em `conflicts`. Cotação, consulta individual e reconciliação estão disponíveis sob `/platforms/:tag/merchants/:externalMerchantId/finance/...`, com escopos canônicos.

Oito aliases administrativos `/admin/betai/...` de mensalidades foram removidos por solicitação explícita do usuário: sistema fora do ar e endpoints upstream `/internal/mensalidade/*` inexistentes. Controller e serviço de proxy foram excluídos; rotas deixam de ser registradas (404), sem substituto canônico. Inventário histórico conserva os oito contratos como retirados e telemetria de aliases considera somente os 136 restantes. Essa capacidade sai do escopo da migração; não há pendência de schema monetário para ela. Demais integrações BetAI existentes permanecem no escopo.

Snapshots canônicos representam líquido final e não recebem novo desconto de taxas fixas. Contratos legados podem armazenar líquido anterior às taxas fixas: seu cálculo caracterizado permanece preservado. Entrada canônica sem snapshot retorna `422 PLATFORM_CAPABILITY_UNAVAILABLE` (`webhooks.net-snapshot`) antes de processar; fallback monetário antigo permanece restrito aos ingressos legados.

Confirmação de pedido Ebook usa mesmo hook em `/webhook/ebook/payment-confirmation` e `/platforms/:tag/integrations/ebook/payment-confirmations`. Alias conserva segredo global de webhook e token interno legado; canônico exige `billing:write`, dono ativo e token cadastrado de Ebook, sem fallback global. Defaults, conteúdo e resposta do back-ebook permanecem compatíveis; logs não capturam token, tamanho de token ou payload externo.

Saldo contábil por produto está disponível para todas as plataformas com histórico identificado, genéricas ou corporativas, em `GET /platforms/:tag/finance/balance`, sem lista de produtos habilitados. Apenas lançamentos explicitamente vinculados à plataforma compõem sua projeção; histórico sem identificação permanece excluído e sinalizado na resposta. Ausência de histórico identificado não bloqueia a consulta nem autoriza atribuição automática de histórico.

Saldo contábil por produto informa `balanceBasis: persisted-net`: projeção de líquidos registrados, sem equivaler automaticamente ao valor sacável da carteira. Adapter Bosque inclui saques administrativos `bosque-baseline` na dedução atribuída; demais produtos consideram somente sua tag.

Aliases de zerar carteira Atlas/Revalida sempre passam pela manutenção serializável, inclusive quando leitura preliminar indica saldo zero. Resposta de saldo anterior e indicação `alreadyZero` vêm da leitura transacional; vínculo exclusivo, dono ativo e conflito de versão continuam obrigatórios. Operação sem mudança não gera lançamento financeiro extra, mas mantém espelhamento compatível.

E-mail de acesso VM Atlas usa mesmo serviço/template no alias e na capacidade canônica `mail/vm-access`. Canônico exige `mail:send` e plataforma Atlas; outra plataforma recebe 422 `PLATFORM_CAPABILITY_UNAVAILABLE`. Falha SMTP propaga sem resposta de sucesso em ambos os contratos; permissões legadas permanecem restritas ao alias inventariado.

Saques de dono Ebook/Pagatg precificam taxa sobre líquido. API canônica recebe bruto em centavos e resolve líquido = (bruto − taxa fixa) / (1 + taxa percentual), arredondado a centavos; mínimo incide sobre líquido. Demais produtos e saques de comerciantes mantêm base bruta; AreaFlix aplica somente taxa fixa. Escritor de saques sempre consulta plataforma/dono ativos e usa adquirente cadastrado, inclusive em aliases, sem fallback DOM. Exceções históricas sem reserva de carteira em Ebook/Pagatg permanecem restritas aos aliases; canônico sempre reserva bruto. O alias Atlas deixou de ser exceção: reserva o bruto da carteira real.
Ebook não cobra taxa de serviço por venda: a taxa efetiva do vendedor é só a da plataforma (taxa alvo ativa, lida de `finance/fees`). Vendas criadas antes de `EBOOK_TAXA_SERVICO_ENDS_AT` (`ebooksim.config.ts`) mantêm a dedução de `TAXA_SERVICO` já aplicada ao crédito, para o saldo reconstruído coincidir com o saldo real; `transaction.serviceFeeCents` e `transactionFeeCents` valem 0 depois do corte.

Voucher Pagatg pode ser atualizado em `PATCH /platforms/:tag/vouchers/:id`, com `vouchers:write`. Usa mesmo serviço do alias; ID precisa pertencer ao dono atual e canal Pagatg. Valores fixos são centavos inteiros e percentuais são taxas decimais; trocar tipo exige valor na unidade correspondente. Cliente não substitui dono ou canais por campos do corpo.

Filtro textual de histórico Ebook é combinado com tag da plataforma, nunca a substitui. Consultas de status preservam contrato de ausência legado (PENDING em Bosque/Renovada, NOT_FOUND ou UNKNOWN nas variantes Atlas/Zero Grau); canônico retorna 404. Estados de provedor no PIX direto são normalizados para comparação financeira, sem reatribuir titular histórico.

## Integração remota — links e classificação administrativa

- `isSimintpayClient` é uma classificação legada que não filtra mais a listagem de contas do admin (que inclui os dois grupos); não altera aprovação, papel, titularidade ou associação de produtos.
- Admin lista globalmente os cinco produtos; `onlyMine=true` ou `1` limita ao próprio usuário. Usuário comum permanece limitado à própria conta.
- Links novos: líquido de crédito = total cobrado − custo gateway calculado − taxa do vendedor. Juros pagos pelo comprador permanecem na receita da plataforma. PIX preserva sua regra específica de gateway. Cashback e fixa adicionais são zero no breakdown; débito conserva seus descontos próprios.
- Default de `TAXA_LINK_PERCENT`: 9%. Default global de saque: R$ 3,50. Overrides cadastrados, inclusive zero, prevalecem.
- `Transaction.settlementBasis=FINAL_NET` identifica snapshots finais dos links novos. NULL preserva contratos históricos, sem backfill financeiro. Draft fixa snapshot e dono antes da cobrança. Resposta, callback e polling liquidam com CAS, carteira e auditoria na mesma transação; estorno usa crédito efetivamente registrado. Falha incerta conserva draft para reconciliação, sem repetir automaticamente cobrança.
- Disponibilidade de saque usa `max(0, wallet.balance − wallet.lockedBalance)`; reserva não é abatida novamente. A regra é a mesma para toda conta (plataforma própria, coprodução, afiliado), em `/me`, resumo e validação do saque. Toda alteração de `wallet.balance` grava `BalanceLog` na mesma transação (`applyWalletEntry`); diferenças históricas entram como `ADJUSTMENT` com origem `RECONCILIATION`, nunca editando linhas antigas; sem plataforma própria, contam no balde "Outros" para os baldes somarem a carteira. Um job diário somente leitura registra carteiras que divergem do fim do log, ignorando lançamentos contábeis de taxa (`MASTER_ADMIN_CONTROL`). Saldo administrativo por produto reutiliza líquidos persistidos, saques explicitamente identificados e indicadores de lacunas. Bosque inclui baseline no adapter existente; carteira compartilhada continua separada da projeção.
- A conciliação carteira x `BalanceLog` roda de hora em hora (somente leitura) e emite um alerta de erro estruturado quando há divergência; com a Wallet dirigida por trigger, qualquer divergência é anomalia real.
- `BalanceLog` é a fonte da verdade do saldo: `balance = SUM(balanceDelta)` e `lockedBalance = SUM(lockedDelta)` por usuário. `Wallet` é cache/lock dessa soma, recalculada por trigger a cada lançamento sob lock por usuário, e constraint triggers adiados recusam no commit qualquer estado em que ela difira do log. Leitores continuam lendo `Wallet` (com `max(0, balance − lockedBalance)`), sem cutover de leitura para o `SUM`. Divergência nunca é corrigida automaticamente: o cron só alerta e um operador corrige com `ADJUSTMENT`/`RECONCILIATION` por `reconcile-wallets.ts --apply`. `ExternalPlatformWallet` é espelho de compatibilidade sem ledger próprio: nenhum fluxo de saldo a escreve, e a listagem de saques não a lê para exibir saldo; os demais consumidores (admin de afiliados, relatórios, frontend) estão sob o plano 0020.

## Consulta administrativa dos bancos externos

Cadastro ativo explícito em `Platform` e integração `EXTERNAL_DATABASE_URL` com valor criptografado são obrigatórios. Configurar via API administrativa de integrações, usando corpo `{ "value": "postgresql://…" }` (armazenado como segredo); nunca armazenar URL de banco em campo público `url` ou seis variáveis de ambiente. `PLATFORM_CONFIG_ENCRYPTION_KEY` permanece chave de criptografia do servidor; nenhuma credencial real consta deste guia.

Atlas classifica comissão de afiliado; Ebook/Revalida/Patrimonial usam papel administrativo; Patrimonial expõe organizationName da associação explícita à Organization; Pagatg/Areaflix consultam tabelas separadas de operadores e clientes. Classificação serve somente à listagem, nunca define dono. Slug inválido retorna 400. Envelopes `{ data }` e listas existentes preservados; `state` distingue `available`, `unconfigured` e `unavailable`. Conexões limitadas a dois por fonte; transações somente leitura e timeout de cinco segundos. Mudança de configuração encerra pool anterior. Falha de uma fonte não bloqueia demais. Nenhuma associação é inferida por e-mail.

### Relatório de cliente por plataforma

`GET /platforms/:tag/reports/customer` usa somente lançamentos identificados sem ambiguidade do produto e do dono atual. Respostas monetárias em centavos; contagens permanecem contagens. `ownerWalletAvailableBalanceCents` representa carteira do dono, compartilhada entre seus produtos. Alias de cliente mantém contrato histórico de CPF/pools.

### Manutenção Bosque

Baseline administrativo Bosque baixa somente disponível contábil, dentro da transação, sem movimentar carteira física. Valor aplicado nunca excede disponível atual. Ajustes por delta usam saldo transacional. Todas as operações de manutenção exigem vínculo exclusivo de carteira; APIs canônicas exigem admin. Legado Bosque conserva piso zero; canônico rejeita resultado negativo.

Consultas financeiras canônicas descartam lançamentos com marcas de plataformas conflitantes antes de contar, paginar ou somar. Todos os estados do enum de transação podem ser consultados.

### Importações corporativas

Importação de plano Pagatg existente usa `/platforms/:tag/subscriptions/plans/import`; criação de nova assinatura permanece operação distinta. Valores canônicos em centavos. Código global de plano não pode ser adotado por outro produto/conta. Lançamentos Ebook pending/commission não creditam carteira; pending conserva cálculo histórico PIX independentemente do meio exibido. Campos opcionais de comprador/parcelas não substituem identidade autenticada.

Vínculo canônico AreaFlix retorna `retroactiveTransferredCents`; alias conserva `retroactiveTransferred` em reais. Ambos usam transferência única com vínculo explícito de origem e mesmos registros de auditoria.

### Projeções administrativas canônicas

`/platforms/:tag/reports` inclui `overview`, `withdrawal-fees`, `communities`, `atlas-products`, `payment-methods`, `transactions`, `sellers` e `sellers/stats`. Valores monetários usam sufixo Cents; percentuais de distribuição e participação tornam-se taxas decimais. Quantidades não são multiplicadas por cem. Atlas products fica restrito a Atlas. Histórico com marcas conflitantes fica excluído das projeções canônicas. Dashboard legado conserva consultas históricas e formato original no núcleo compartilhado.

Configuração financeira Ebook em `/platforms/:tag/finance/config` distingue taxas decimais de custos fixos em centavos. Detalhe de saque canônico exige ID, dono e plataforma correspondentes.

Resumo canônico de comerciante mantém carteira por usuário e disponibilidade compartilhada, mas processamento de saques é limitado ao produto/namespace explícito. Política expõe `fixedCents` e `rate` decimal; alias mantém `percentBasisPoints` e seleção histórica. Provisionamento existente também exige conta ativa.

### Alcance da compatibilidade concluída

120 contratos ativos permanecem aliases/entradas compatíveis, relacionados no manifesto `docs/legacy-platform-equivalence.json`. Oito proxies administrativos BetAI retirados não recebem substituto inventado. Diferenças de autorização, reais/centavos, taxas, SSE e envelopes ficam explícitas na matriz; APIs novas não herdam permissões legadas. Carteira física continua por usuário; histórico atribuído por produto não autoriza manutenção que zere carteira compartilhada. Relatórios canônicos usam dono revalidado mesmo quando cache legado ainda aponta dono anterior.

## Política financeira versionada

- Adquirente, SimIntPay e plataforma constituem camadas independentes por adquirente/modalidade/canal/parcela. Contrato da adquirente separa fixo, percentual, cashback fixo e juros; base de processamento é original ou total do comprador. SimIntPay soma fixo/percentual e juros próprios; dono escolhe somente a proporção dos juros efetivos repassada ao comprador.
- Cashback DOM é configuração manual global em /admin/taxas (`CASHBACK_DOM_ATIVO`, `CASHBACK_DOM_CUSTO`, padrão desativado, em global, usuários e plataformas, e custo R$ 0,00 até o admin definir o valor); a chave legada `TAXA_CASHBACK` foi removida. Ativo, o custo fixo soma-se ao custo online da DOM (nunca POS nem outras adquirentes). Desativado, nada é cobrado e cada transação enviada à DOM leva `payment.cashback_disabled: true` (exige autorização da DOM); a assinatura envia `cashback_active` conforme a chave. A DOM não expõe endpoint para ler ou alterar o cashback da conta.
- Taxas e cashback também podem ser configurados por usuário (tag `USER:<id>`, só admin, em /admin/taxas). Vale para cobranças sem plataforma: `loadChargePolicy` recebe o dono e usa a política do usuário, que herda o GLOBAL quando não há revisão própria. `CASHBACK_DOM_ATIVO` aceita override por plataforma ou usuário; custo e bônus continuam globais e só o administrador os define. O próprio usuário ativa ou desativa o cashback DOM da conta em Configurações (`GET/PUT /configuracoes/cashback`, grava o override `USER:<id>`), valendo só para vendas sem plataforma. A tela mostra o custo fixo vigente (`costCents`, global) e o limite de R$ 250 de cashback por compra, imposto pela DOM (a SimIntPay só o exibe, não o valida). Usuários sem override herdam o global (desativado por padrão) e o admin pode ativar ou desativar por usuário; plataformas não herdam: o padrão é desativado e cada uma opta manualmente, pelo dono (campo `cashbackActive` em `PATCH /platforms/:tag/financial-policy`) na tela de plataformas ou pelo administrador na seção "Geral" da plataforma em /admin/taxas (a tela de plataformas não está mais na sidebar do admin). O administrador não tem alternador global: no padrão global só configura custo e bônus. "Usar globais" não altera a opção de cashback da plataforma. A taxa de saque por adquirente é configurada só no global em /admin/taxas; plataformas ajustam apenas saque mínimo e extra. O escopo vale para o custo no preço, para o `cashback_disabled` enviado à DOM e para a concessão em outras adquirentes. Tags `USER:` nunca viram `platformTag` de transação. O mesmo vale para ofertas sem plataforma, checkout de oferta, renovação e assinatura PIX e plano PIX. Assinaturas de cartão por token (cofre) ainda seguem o global. Pagamentos de plataforma (inclui Sim Delivery) enviam `cashback_disabled` à DOM, em PIX e cartão, conforme o escopo da tag da plataforma, e o custo realizado da adquirente usa o mesmo escopo. O custo do cashback é fixo em reais, nunca percentual. Delivery em outra adquirente soma o custo de cashback DOM no relatório consolidado; em DOM ele já está no custo realizado. Em /admin/taxas, plataformas e usuários têm o alternador "Usar globais" / "Personalizar": "Usar globais" (com confirmação) remove os overrides de custos de saque/cashback, contratos por modalidade (taxas e juros) e taxa alvo da conta, que volta a herdar tudo do global; modo de taxa, taxas aditivas e modalidades aceitas não são alterados.
- Compras aprovadas em outras adquirentes recebem cashback avulso da DOM (`POST /cashback`, chave de idempotência = id da transação) quando ativo e `CASHBACK_DOM_VALOR` > 0. Exige CPF, nome e celular do comprador; sem eles o registro `CashbackGrant` fica `SKIPPED`. O custo é o mesmo `CASHBACK_DOM_CUSTO`, aparece nos relatórios como taxa de cashback DOM e não altera o preço cobrado do vendedor nessas adquirentes.
- Juros percentuais incidem no valor original; novas cobranças não aplicam adicionais do dono. Repasse zero ou opção sem juros não elimina juros SimIntPay. Líquido = total comprador − custos SimIntPay; custo da adquirente é descontado uma única vez. Diferença contra original não representa lucro contábil.
- Motor Decimal usa centavos e taxas inteiras em milionésimos. Cada componente arredonda meio para cima; última parcela recebe resíduo da divisão. Prévia, cobrança e liquidação usam esse motor e snapshot da versão aplicada.
- `FinancialPolicyRevision` é append-only, com ator e versão. Configuração efetiva combina GLOBAL e overrides explícitos, inclusive zero; ausência herda. Escritas exigem versão atual e transação serializável. Dono pode alterar somente repasse dos juros e opção sem juros; custos internos e margem são exclusivos do admin. Sessão, conta ativa, papel e propriedade são revalidados no banco.
- GET/PATCH `/platforms/:tag/financial-policy` retornam configuração efetiva, origem e versão. POST `/platforms/:tag/financial-policy/simulation` recebe modalidade, canal, valor em centavos, parcelas solicitadas e rascunho; autorização/configuração carregam uma vez, cálculo puro não consulta banco por parcela. Resposta do dono omite composição interna; falha de cálculo fica restrita à parcela.
- Ativação é explícita após contrato completo. Crédito exige todas as 12 parcelas ativas. Migração não infere juros de taxas antigas: audita personalizações anteriores, prepara adicional zero/absorção integral pelo dono e mantém política legada até ativação. Após ativação, APIs antigas de edição/simulação de juros são desabilitadas para evitar contratos contraditórios.
- Histórico, saldos e lançamentos existentes não são recalculados. Novas cobranças congelam revisão/snapshot; recorrências restauram essas revisões. Importação POS resolve configuração na data da venda e inverte total informado sem deduzir custo duas vezes. Liquidação e estorno usam lançamento final idempotente.
- Migração `20261019000000_financial_policy` validada somente em PostgreSQL temporário local. Nenhuma aplicação em banco externo, publicação ou ativação contratual real integra esta execução.

## Padrões de juros e taxas

Novas plataformas absorvem custos por padrão (`absorbCustomerInterest=true`); no motor financeiro, ausência de regra do dono implica adicional zero e `passInterestPpm=0`. Overrides explícitos continuam válidos. Juros padrão de 1 parcela são zero. Os 9% SimIntPay são custo do vendedor (`TAXA_LINK_PERCENT` / `sim.ratePpm`), nunca juros do comprador. Campos legados `PaymentLink.platformFee*` permanecem por compatibilidade, mas não determinam juros no cálculo atual. Migração de padrões não recalcula cobranças, saldos nem configurações explícitas de plataformas existentes.

## Repasse exclusivo dos juros ao comprador

Novas simulações e cobranças permitem somente repasse de 0% a 100% dos juros SimIntPay efetivos (`passInterestPpm`). Custos administrativos fixos e percentuais são descontados do líquido da plataforma, nunca adicionados ao comprador. Os antigos adicionais do dono permanecem no documento para compatibilidade, mas são ignorados nas cobranças atuais. Fora de plataformas cadastradas, total comprador = original + juros repassados. Nas plataformas cadastradas, o valor informado já é o total final do comprador, inclusive em parcelas: não há gross-up nem juros adicionais implícitos. Líquido = total comprador − custos autorizados pelo modo, sem duplicar descontos. Sem juros zera apenas juros cobrados do comprador.

Documentos novos recebem `interestOnly=true`. Snapshots novos também congelam esse indicador, inclusive quando usam uma revisão anterior à mudança. Restauração de cobrança/assinatura histórica sem indicador mantém o cálculo original da revisão. Nenhuma revisão, transação ou saldo anterior é reescrito. A API não permite ao cliente desativar essa regra por save ou draft.

- Nomenclatura financeira apresentada ao dono: custos e juros SimIntPay. SimIntPay cobre custos das adquirentes; composição por adquirente é informação interna do administrador, sem contratação separada pelo dono da plataforma.

## Relatórios por plataforma para sessões de donos

- `/relatorios/plataformas` consulta cadastro real, com pesquisa por nome/tag, ordenação por nome/tag e paginação. Admin lista todas; usuário lista somente plataformas próprias, inclusive inativas para histórico.
- `/relatorios/financeiro` e seus detalhes/séries consolidam plataformas próprias ou uma plataforma autorizada. `/relatorios/plataformas/:tag/produto` usa o mesmo escopo. Sessão de integração não acessa esses endpoints.
- Histórico pertence ao beneficiário original. Pagamentos e importações novos registram plataforma, dono e beneficiário no tracking; relatórios exigem correspondência desse snapshot com dono atual, permitindo vendas de vendedores sem transferir histórico ao novo dono. Legado exige beneficiário igual ao dono e marca exclusiva, ou vínculo exclusivo de link sem marca. Marcas conflitantes e líquido ausente não são estimados. Troca de dono não transfere receitas antigas. Datas seguem America/Sao_Paulo; limites inicial inclusivo e final exclusivo no dia seguinte.
- Respostas do dono incluem bruto, taxas totais persistidas, líquido, estornos, saques e contagens. Nunca incluem custos da adquirente ou margens SimIntPay. Projeções canônicas antigas com composição interna exigem sessão administrativa; integrações explicitamente autorizadas mantêm seus contratos.
- `/admin/relatorios/saldos-plataformas` é exclusivo do admin, com catálogo completo paginado por nome/tag. Saldo atribuído, disponível projetado e reservas vêm da mesma projeção no card/detalhe. Carteira do dono é informação separada; carteira compartilhada nunca é somada entre produtos. Histórico inativo é legível; operações financeiras continuam bloqueadas.
- Valores monetários das novas APIs são centavos; saldo atribuído negativo permanece explícito e disponível tem piso zero. Projeção não autoriza saque nem recalcula carteira.

## Lucro e custo do saque

Na aprovação de um saque de cliente, toda a taxa cobrada (`WithdrawRequest.fee`) é lucro SimIntPay: o log `ADMIN_WITHDRAW_PROFIT_INC` recebe a taxa integral, marcado com `metadata.accountingVersion = full_fee_v2`. O único custo de saque é a taxa da adquirente, lançada em `ADMIN_WITHDRAW_FEE_INC` quando o admin registra um saque da adquirente. Logs sem a marca são anteriores à regra e mantêm o cálculo antigo (taxa fixa − R$ 1), de modo que os relatórios históricos não mudam.

## Saldo restante após saque

`saldoRestanteAposSaque` nas listagens administrativa e do usuário é snapshot persistido do saldo da conta após o saque, sem descontar reservas de outros saques em andamento. Solicitação com reserva registra saldo menos o bruto do próprio saque; aprovação com débito local atualiza o snapshot com o saldo retornado pela carteira dentro da mesma transação. Snapshots gravados antes desta regra descontavam as reservas de outros saques pendentes e não são recalculados. Movimentações posteriores não alteram o histórico. Histórico anterior, importações e operações sem reserva/débito confiável retornam `null`; saques recusados retornam `null`. Nenhum saldo histórico é estimado a partir da carteira atual. Migração somente preparada localmente, sem aplicação em banco.

### Coleta dos relatórios próprios

- Resumo, séries e transações compartilham a mesma projeção SQL e filtros. Ordens pagas de assinatura com plataforma exclusiva (catálogo do link) entram pelo beneficiário original; referência `subOrder` ou pagamento PIX já representado por transação impede duplicação, inclusive após estorno.
- Taxas totais são bruto menos líquido persistido. Sem líquido, conserva-se `totalFee` e sinaliza-se falta do snapshot; nunca se inventa líquido com taxa atual. Importações novas preenchem taxa ausente pela diferença bruto/líquido.
- Histórico de vendedor sem snapshot do dono não é atribuído retroativamente usando vínculo atual. Marcadores desconhecidos e histórico de integração sem atribuição segura sinalizam incompletude. Saques sem plataforma não são rateados; filtro de método aplica-se às vendas, não aos saques.

## Plataformas próprias e catálogo de adquirentes

`GET /platforms/owned` filtra sempre pelo usuário autenticado, inclusive administradores. `GET /platforms` mantém catálogo administrativo completo. Sessões de integração não acessam nenhum desses catálogos.

`GET /platforms/acquirers` expõe código único e nome às sessões autenticadas. Cadastro inicial técnico, sem gestão pelo painel. Novas configurações financeiras aceitam somente códigos cadastrados; migração registra códigos do enum e de todas as revisões históricas, incluindo DOM, sem alterar chaves, documentos ou transações. Admin define custos e juros SimIntPay; dono define repasse ao comprador. Custos internos da adquirente permanecem visíveis somente ao admin.

## Identificação e liquidação de novas cobranças de plataforma

Novas cobranças criadas pelo núcleo `PlatformPaymentExecution`, incluindo aliases legados, persistem `settlementBasis=FINAL_NET`. Crédito e estorno seguem o líquido registrado no momento da criação, pelo mesmo mecanismo atômico usado em links; não dependem do formato do ID nem de regra financeira exclusiva do Atlas. Fórmulas de criação e snapshots continuam sendo resolvidos pelos respectivos contratos e configuração. Lançamentos existentes não recebem backfill.

PIX e cartão enviam a descrição do produto seguida de `[TENANT:TAG]` também à adquirente. Sincronização compartilhada prioriza esse marcador, rejeita marcadores conflitantes e mantém heurísticas de nome somente para histórico sem marcador. `DOMAIN <referência>` e `HOSTING <referência>` categorizam produtos Atlas no relatório; não identificam dono nem autorizam crédito. Histórico sem marcador ou vínculo comprovado não é atribuído ao Atlas só por conter essas categorias.

Aliases de criação retornam status financeiro persistido. Resposta `paid` da adquirente, sozinha, não faz Atlas anunciar `COMPLETED` antes da liquidação local; webhook ou reconciliação confirmam status e crédito atomicamente.

- Relatórios próprios: juros sem registro contam como zero, preservando a soma dos juros registrados. Custos incluem taxas persistidas dos saques aprovados/concluídos, no mesmo escopo de dono, plataforma e período; saques pendentes/recusados não entram. Filtro de método aplica-se somente às vendas.

## Divisão de cobranças Sim Delivery

- Cobranças Delivery usam o caminho padrão de plataforma: `amountCents` é a base do vendedor (itens com descontos + frete), com `items` opcionais (habilitam taxas aditivas por produto) e `itemsAmountCents`/`deliveryAmountCents` (os dois ou nenhum, somando `amountCents`, senão 400 `COPRODUCTION_BASE_INVALID`). O total do comprador vem de `POST /platforms/:tag/merchants/:companyId/payments/quote` (`totalAmountCents`, `additiveFeeCents`, `buyerInterestCents`, `sellerFeeCents`, `netAmountCents`, `additiveRevision`); a cobrança com `expectedTotalCents` diferente da cotação atual retorna 409 `QUOTE_CHANGED` (`expectedTotalCents` = total atual). Com acordo de coprodução, só os itens são repartidos e o frete fica integral ao comerciante (`COPRODUCTION_BASE_REQUIRED` sem o detalhamento). Modalidade desabilitada em `disabledPaymentLanes` retorna 422 `PAYMENT_LANE_DISABLED`. Taxas de saque permanecem contrato independente.
- A cobrança de plataforma aceita `merchantDocument` opcional (CPF ou CNPJ, só dígitos): documento sob o qual o lojista emite a venda (ex.: CNPJ da unidade no Delivery). É gravado em `Transaction.merchantDocument` junto com a transação, não altera o merchant, as taxas nem a carteira, e nunca é recalculado. Publicar esta versão antes do Delivery, pois campos desconhecidos são rejeitados (400).
- **Saldo e saque por documento.** `GET /finance/summary?document=<cpf|cnpj>[&includeUnattributed=true]` devolve o saldo daquele documento (vendas concluídas com `Transaction.merchantDocument` igual, líquidas de taxa, menos os saques do mesmo documento e reservas pendentes; limitado ao saldo da carteira). Processamento e `canRequest` (um saque pendente por vez) também ficam por documento, com `walletScope=merchant-document`. `POST /finance/withdrawals` aceita `document` (+ `includeUnattributed`) no corpo: grava `WithdrawRequest.merchantDocument`, valida contra o saldo do documento (400 `Saldo insuficiente no documento`) e exige o mesmo documento ao repetir a `idempotencyKey`. `includeUnattributed=true` atribui ao documento as vendas e saques sem documento (histórico anterior), usado para o documento da empresa. Sem `document`, vale a carteira inteira. A cotação não muda (taxa igual). Publicar antes do Delivery.
- Depreciado: `allocation` (`merchantAmountCents`/`platformFeeCents`, escopo `payments:allocate`, snapshot `SIM_DELIVERY_ALLOCATION_V1`, 409 `FEE_MISMATCH`) continua aceito até o Delivery migrar para a cotação, e será removido depois; o histórico com esse snapshot segue legível nos relatórios.
- Transação registra bruto, líquido, taxa total/plataforma e snapshot `SIM_DELIVERY_ALLOCATION_V1`, com `settlementBasis=FINAL_NET`. Crédito, repetição de webhook, mediação, estorno e chargeback seguem o lançamento final idempotente existente. Custo de adquirente não contratado não é estimado como desconto do lojista.
- Cobranças antigas permanecem intactas. Ausência ou inconsistência da divisão bloqueia novas cobranças Delivery; nenhuma configuração legada serve de fallback. Publicar este backend antes do cliente Delivery. Nenhum backfill, migração ou alteração de configuração externa é necessário.

- Relatórios administrativos de transações e consolidado reconhecem o snapshot de divisão Delivery: líquido usa valor persistido, inclusive zero; taxas fixas, cashback e serviço legados não são descontados ou estimados para essas linhas. Histórico sem esse contrato mantém regras anteriores.

## Vencimento opcional de boletos

- `vencimentoDias` aceita inteiros de 0 a 90. Zero representa ausência de prazo configurado; omissão mantém padrão de criação (3 dias) ou valor existente na edição. Zero explícito é preservado no armazenamento.
- Cobrança sem prazo configurado não envia `boleto_due_days` nem retorna data calculada artificialmente. Data de vencimento retornada pela adquirente prevalece, inclusive nessa modalidade.
- Itens da cobrança de boleto são enviados como lista, conforme demais cobranças em `/transactions`.
- Checkout público de oferta avulsa aceita boleto quando a oferta o lista: exige endereço completo do pagador (CEP, rua, número, bairro, cidade e UF), vence em `metadata.boletoDueDays` (0 a 90; 0 = sem vencimento; ausente = 3 dias), grava Charge e Transaction `FINAL_NET` com as mesmas taxas do boleto (taxas fixas ou política financeira da modalidade BOLETO) e liquida, expira ou falha pelos mesmos webhooks. Não aceita order bump nem upsell/downsell, e ofertas recorrentes não aceitam boleto.
- Cupom (voucher) em oferta: o código é do dono da oferta; `applicablePlans` lista ids de oferta e `allowedLinkCodes` lista códigos de oferta (vazio = todas); `allowedChannels` só vale para oferta de plataforma (`platformTag`). `POST /ofertas/public/:code/validate-voucher` cota sem consumir uso e devolve também os preços do checkout sobre o valor descontado. O desconto incide sobre o valor da venda (oferta mais bumps) antes das taxas e da coprodução; na assinatura vale só para o primeiro ciclo e não vale com período de teste nem em upsell/downsell. Desconto que zera a cobrança é recusado. O uso só é consumido quando a Charge é paga, uma vez por transação (índice único `VoucherUsage(voucherId, transactionId)`); cobrança recusada, pendente ou falha nunca consome. Capacidade PAGATG aceita `offerCodes` (ofertas do próprio dono) na criação e na atualização e `offerCode` na validação.

## Produtos, ofertas e funil

**Marketplace (vendedor como titular)**: em `/platforms/:tag/merchants/:externalMerchantId/{products,offers}` (escopos `catalog:read`/`catalog:write`, que já estão entre os padrões) o titular do produto e da oferta é o vendedor vinculado à plataforma, e é ele quem recebe; a oferta leva a tag da plataforma, que define taxas e adquirente. Titular e plataforma vêm da rota e da credencial, nunca do corpo. É a única exceção à regra de que o titular de uma oferta com plataforma é o dono dela. As vendas dessas ofertas entram nos eventos da plataforma, com o `productId` de cada item. Ver [guia de integração](guides/platform-integration.md).

**Produto** (`Product`) é o item entregável do titular: nome, descrição, imagem, arquivos de qualquer formato, texto do e-mail e redirect. Não confundir com `Platform`, que também é chamada de produto na documentação. O produto tem um **preço padrão** (`Product.amountCents`, em centavos; 0 = brinde, só entregue junto de itens pagos). A oferta vende produtos e o funil também; cada vínculo parte desse preço e pode alterá-lo sem mudar o produto.

- **Plataforma do produto**: o produto não guarda plataforma. A listagem devolve `platforms` (`tag` e nome cadastrado), derivado das ofertas e funis que o vendem; os seletores de produto mostram essas plataformas em badges e as consideram na busca. Produto sem oferta com plataforma não tem badge.
- **Oferta sem produtos** (cobrança avulsa, ex.: link de pagamento): `products: []` com `amountCents` próprio. Não há `OfferProduct`, entrega nem arquivos; a venda é de um item com o nome da oferta. Uma oferta sem itens continua assim ao ser editada (`amountCents` a reprecifica) e só deixa de ser avulsa quando `products` com itens é enviado.
- **Itens da oferta** (`OfferProduct`): uma oferta vende um ou mais produtos, cada vínculo com preço (`amountCents`) e valor "de" (`originalAmountCents`, indicador de desconto) editáveis; o preço omitido vale o padrão do produto (produto novo criado pelo item nasce com o preço do item). `Offer.amountCents` é sempre a soma dos preços dos itens, recalculada em toda escrita; o piso de valor mínimo vale sobre essa soma: itens de 0 centavo são **brindes** (acompanham itens pagos, em qualquer posição, inclusive no funil) e não formam sozinhos uma oferta vendável. O mesmo produto pode estar em várias ofertas e funis, com preços diferentes em cada um.
- **Criação automática**: item sem `productId` e com `name` cria o produto do titular na mesma transação da oferta. Criar a oferta só com `name` + `amountCents` (caminho antigo) gera um único produto com o nome da oferta, levando `fulfillment.emailBody`/`redirectUrl`/`files`/`imageUrl` informados.
- **"De" e selo de desconto**: o "de" de um item precisa superar o preço dele. A oferta exibe o "de" total (soma dos "de", usando o preço atual nos itens sem "de") e o selo apenas quando supera o total; é só apresentação e nunca altera o valor cobrado.
- **Titular**: produto e oferta têm o mesmo titular financeiro; produto de outro titular ou inativo é recusado. Produto em uso só é desativado, nunca apagado.
- **Espelho legado**: `Offer.fulfillment` (arquivos, texto, redirect, imagem) é um espelho de leitura do primeiro produto da oferta, mantido para os adaptadores legados (links de pagamento, acesso). A entrega lê os produtos; `fulfillment.bumps` não é mais gravado (a entrada legada converte cada bump em item de funil do produto principal da oferta referida, ao preço atual dela).
- **Migração**: cada oferta existente virou um produto (mesmo id da oferta) com os dados de `fulfillment`, e cada `fulfillment.bumps` virou item de funil apontando para o produto da oferta referida. Ofertas sem produtos (criadas por caminhos legados) vendem a si mesmas como um único item até a primeira edição.

### Carrinho

**Carrinho** (`Cart`, código `CAR-…`) é uma compra com várias ofertas avulsas de uma plataforma, de um ou mais vendedores. A venda nasce com `cartId` no lugar de `offerId` (na `Transaction` e na `Charge`) e usa o mesmo checkout (`?carrinho=<código>`) e as mesmas rotas públicas da oferta.

- **Itens:** 1 a 20 ofertas diferentes, todas da plataforma, ativas, sem recorrência e com um meio de pagamento em comum. O parcelamento é o menor entre os itens. Item que sai de venda bloqueia o carrinho, com o nome dele na mensagem.
- **Funil:** order bumps, upsells e downsells de todos os itens, sem repetir produto nem oferecer o que já está no carrinho. Bumps entram na mesma cobrança. Após o pagamento, cada oferta mostra o seu upsell e, na recusa, o seu downsell; cada um é uma venda própria daquela oferta e do vendedor dela.
- **Quem recebe:** o líquido é rateado pelo valor de cada oferta (com os bumps dela) e cada parte segue o acordo da oferta: vendedor, coprodutores, afiliado e participações na margem. Os centavos que sobram ficam nos primeiros itens. A transação pertence ao vendedor, se for um só, ou ao dono da plataforma, que não recebe nada por isso.
- **Afiliado:** o código é do item (`affiliateCode`), então cada livro pode ter vindo de um afiliado. Item sem código usa o `aff` do endereço, que só vale nas ofertas em que a pessoa é afiliada.
- **Estorno:** total ou parcial, proporcional entre todos os que receberam. Não há estorno de um item só.
- **Extrato do vendedor** (`finance/transactions`): mostra só a parte dele.
- **Fora do escopo:** cupom, assinatura e pixels da Meta no carrinho.
- Um carrinho pago não pode ser alterado nem cobrado de novo.

### Funil

O funil é configurado por oferta (`OfferFunnelItem`): cada item é um produto do mesmo titular com papel, preço e "de" próprios.

- **Order bump** (`BUMP`): aparece no checkout depois da forma de pagamento, marcado pelo comprador, e entra no preço da mesma cobrança. Só vale para oferta avulsa (`renewalMode = NONE`). Seu `code` público é o id do produto (`bumpCodes`).
- **Upsell** (`UPSELL`) e **downsell** (`DOWNSELL`): itens pós-compra mostrados depois do pedido principal pago, em cobrança filha à vista e uma única vez por item e pedido: `POST /ofertas/public/:code/charge` com o `code` da oferta principal, `parentChargeId` e `funnelProductId`. O downsell só existe com um upsell configurado e só é apresentado quando o upsell é recusado.
- **Chamada (headline)** e **preço original**: textos de apresentação por item do funil. O preço original aparece riscado e gera o selo de desconto apenas quando é maior que o preço atual; nunca altera o valor cobrado. Sem chamada, vale o texto padrão do tipo.
- **Contagem regressiva**: opcional e apenas visual (só upsell/downsell), calculada no navegador a partir do momento em que a tela abre. Não expira nem bloqueia a oferta no servidor.
- **Regras**: downsell exige upsell; produto repetido no funil ou já vendido como item da oferta é recusado. Não há limite de itens.
- **`isActive`**: item inativo, produto inativo ou oferta inativa/expirada deixam de ser apresentados e são recusados na cobrança. Itens já vendidos continuam sendo entregues porque a entrega lê o snapshot da Charge (`snapshot.items`, com `productId`).
- **Registro da venda**: a cobrança principal grava um item `MAIN` por produto e os bumps escolhidos em `Charge.snapshot.items`; upsell/downsell são Charges próprias da mesma oferta com `snapshot.parentChargeId`, `funnelRole` e `funnelProductId`. O webhook da plataforma recebe os itens vendidos (`PRINCIPAL`, `ORDER_BUMP`, `UPSELL`, `DOWNSELL`) do mesmo snapshot, com `produtoId` (e `offerId` apenas em vendas anteriores aos produtos).
- **Entrega: um pedido, um e-mail.** O `OfferFulfillmentService` junta num único e-mail os arquivos e textos de todos os produtos do pedido (principais e bumps; cada um além do primeiro principal sob o próprio título), com idempotência por Charge. Upsell/downsell são pedidos próprios e recebem e-mail só com o material do item comprado, sem reenviar o principal.
- **Prévia**: o dashboard abre `/preview/funnel` (e `/preview/offer`) do checkout por `postMessage` com o rascunho; a prévia não cobra nem chama o backend.

## Delivery canônico

Empresas reservam plataforma antes do primeiro dono; bootstrap autenticado conclui conta, carteira e credencial delegada por empresa. Operações usam `/platforms/:tag/merchants/:companyId`; perfil DOM central DELIVERY é associação explícita, sem fallback global. Token delegado não acessa outra empresa nem rotas gerais da plataforma. Divisão financeira explícita exige capacidade payments:allocate e congela parcela empresarial e taxa sem custos adicionais. Histórico mantém titular e carteira; aliases antigos permanecem para drenagem. Detalhes em [guia Delivery](guides/delivery-canonical-integration.md).

## Compradores nos relatórios

- “Quantidade de clientes” conta CPFs únicos nas vendas aprovadas do escopo e período selecionados, respeitando o método de pagamento. Inclui e-books e demais produtos; o mesmo CPF em várias compras/produtos conta uma vez no consolidado. Somente compradores de vendas atribuídas a plataformas cadastradas entram; vendas sem plataforma identificada não contam.
- CPF é normalizado para 11 dígitos, removendo pontuação. Compras sem CPF de 11 dígitos não aumentam a contagem; e-mail, telefone e cadastros de plataforma não substituem CPF.

### Afiliados por plataforma e oferta

- Afiliado é conta cliente aprovada adicionada por e-mail pelo dono (ou admin) da plataforma ou da
  oferta, com código estável por plataforma (nunca o e-mail). Plataforma e oferta somam (a oferta
  vence para a mesma pessoa), ao contrário da coprodução, que substitui. Percentual: pessoa na oferta,
  global da oferta, pessoa na plataforma, global da plataforma.
- Comissão = parte inteira inferior do líquido após taxas, paga pelo dono; afiliado + coprodutores
  <= 100% sobre a lista deduplicada (a mesma pessoa nunca recebe duas partes na venda: vence o nível
  mais específico, empate fica com o coprodutor). Dono ou comprador igual ao afiliado, código inválido ou removido: sem comissão e sem erro.
- Renovação usa o snapshot da primeira venda; `commissionOnRenewals` (padrão: todas) desmarcado paga só
  a primeira compra. Estorno e chargeback revertem o valor original. Detalhes em [afiliados](afiliados.md).
- Visibilidade: o afiliado vê só a própria comissão (relatórios, transações e catálogo, somente
  leitura, sem comprador nem financeiro do dono); o dono vê a comissão paga e o código do afiliado,
  separados de taxas e coprodutores, e o líquido dele já desconta a comissão. Quem tem co-produção e
  afiliação na mesma venda vê as duas linhas separadas.

### Afiliado e coprodutor SimIntPay

- Só administrador configura, por plataforma e oferta. Afiliado SimIntPay segue as regras de lista,
  código e renovação do afiliado comum; coprodutor SimIntPay é lista fixa que paga em toda venda.
  Ambos são pagos sobre a margem SimIntPay (valor pago pelo comprador − líquido do vendedor − custo
  realizado da adquirente), nunca sobre o líquido do dono. Margem desconhecida ou negativa não gera
  comissão. Limite de 100% da margem próprio; no SimIntPay o coprodutor vence o afiliado da mesma pessoa.
  Detalhes em [afiliados](afiliados.md).
- **Pixels Meta** (plataforma, oferta, coprodutor e afiliado): a SimIntPay guarda o ID e o token da CAPI
  (cifrado, nunca devolvido em tela) e os serve ao integrador por `GET /platforms/:tag/pixels` (`pixels:read`).
  Havendo pixel na plataforma, na oferta ou no afiliado, o próprio checkout sempre envia os eventos de página
  e de pagamento, pelo navegador e por uma fila no servidor com reenvio. Só o nível mais específico com pixel recebe
  (afiliado > oferta > plataforma); o coprodutor acompanha a oferta ou a plataforma, nunca o afiliado. Com
  recusa do visitante, em modo teste ou em renovação, nada vai à Meta. Ver [eventos do checkout](eventos-checkout.md).
  Admin edita o da plataforma e o da oferta; dono aprovado da plataforma, o dela e o de qualquer oferta dela;
  dono da oferta, o da oferta; afiliado e coprodutor editam o seu (por plataforma e por oferta em que constam).
  Admin e donos também configuram o pixel de cada afiliado e coprodutor listado no nível do modal
  Participações (plataforma ou oferta), sem nunca ler o token. Detalhes em [pixels](pixels.md).

### Coprodução por plataforma

- Plataforma define padrão versionado, gerido por proprietário aprovado ou admin.
  Os cinco produtos herdam quando sem acordo próprio; OWN vazio desativa repasse,
  INHERIT restaura padrão explicitamente. Nenhuma soma entre acordo próprio e padrão.
- Delivery informa itens líquidos após descontos/créditos e frete separadamente.
  Coprodutores recebem percentual apenas dos itens; beneficiário empresarial recebe
  residual mais frete integral. Taxas e total do comprador permanecem iguais.
- Líquido empresarial original fica no snapshot; participações não são taxas.
  Distribuição, carteiras e auditoria são atômicas, com reversões pelos valores originais.
  Configuração nova nunca altera histórico/assinaturas ou transfere titular/saldo.
- Empresas Delivery possuem configurações independentes. Plataforma compartilhada
  historicamente exige regularização antes da habilitação; não habilitar 5% automaticamente.

## Taxas aditivas (Sim Delivery)

O Sim Delivery organiza catálogo, nomes, escopos, exibição e associações das taxas aditivas. A SimIntPay persiste somente quatro totais genéricos em `PlatformAdditiveFees`: `orderPct`, `orderFixed`, `productPct`, `productFixed` (basis points e centavos), e uma revisão inteira independente da versão da política. A API expõe `additiveFees: { effective: AdditiveTotals, revision: string }`, sem origem ou override. Admin salva `additiveFees` não nulo como total real, incrementando revisão inclusive quando idêntico. Integração envia `additiveFees` junto de `additiveRevision` obrigatório; atualização compara revisão atomicamente e retorna 409 em conflito. Omissão preserva total. Registro ausente/novo começa na revisão 0; registros migrados começam em 1. Migração usa override somente quando os quatro campos são não nulos (zero é válido); override parcial usa todos os componentes Delivery. `LegacyPlatformAdditiveTotalsBackup`, fora do modelo Prisma vivo, preserva campos antigos, companyId, revision=1 e overridden para transferência operacional ao Delivery. Cobrança e cobertura usam apenas effective; não há lista de taxas ou persistência de origem/override na SimIntPay.

## Filtros e exclusão do histórico de assinantes

Listagem mescla assinaturas DOM e pausas locais, resolve plataformas e aplica busca, plataforma, primeira cobrança, status e frequência antes de paginar. Mensal/anual exigem intervalo um. Status agrupados: ativo, pausado e desativado; estados ausentes/desconhecidos permanecem na listagem sem autorizar exclusão. Exclusão local do histórico exige admin master e status conhecido CANCELLED/CANCELED/INACTIVE/DISABLED/DEACTIVATED, reconsultado na adquirente; pausa local ou explícita bloqueia exclusão. Nenhuma assinatura é apagada na adquirente.

Novas plataformas de integração automática Delivery usam tag derivada do nome: maiúsculas, sem acentos e com espaços/separadores convertidos em hífen, sem hífens repetidos ou nas extremidades (`Zero Grau` → `ZERO-GRAU`). Nome sem letras/números é inválido. Colisão com plataforma de outro dono retorna conflito; não acrescenta hash ou sufixo. Plataformas já vinculadas preservam tag e histórico, inclusive após mudança de nome.

`GET /platforms/:tag/finance/config` para BOSQUE/RENOVADA devolve `withdrawal {minimumCents, fixedFeeCents, percentFee}` resolvido pela mesma política efetiva (maior custo de saque das adquirentes ativas + TAXA_SAQUE_EXTRA, SAQUE_MIN) das rotas legadas de taxas. Lista/detalhe de saques da plataforma incluem `receiptAvailable` e `customer {name,email}` do dono; `GET /platforms/:tag/finance/withdrawals/:id/receipt` entrega o comprovante armazenado somente de saque do dono e da plataforma autenticados (404 caso contrário ou se oculto). `GET /platforms/:tag/merchants/:externalMerchantId/finance/withdrawals/:id/receipt` faz o mesmo para o saque do lojista naquela plataforma, e a lista/detalhe do lojista também trazem `receiptAvailable`.

### Configuração genérica de taxas da plataforma

O modo aplica-se a todos os pagamentos de plataformas cadastradas, inclusive Delivery. O valor informado é a base do vendedor; o comprador paga base + juros repassados (`passInterestPpm` da plataforma, em todos os modos) + taxas aditivas (exceto `SIMINTPAY_ONLY`). Taxas aditivas são receita SimIntPay somada ao total do comprador, nunca deduzidas do vendedor.

- `SIMINTPAY_ONLY`: vendedor paga adquirente + adicional SimIntPay (ou taxa alvo); comprador paga base + juros repassados.
- `BOTH`: vendedor igual ao anterior; comprador paga base + juros repassados + aditivas.
- `ADDITIVE_ONLY`: vendedor não paga nada (líquido = base; taxa alvo ignorada); comprador paga base + juros repassados + aditivas. A SimIntPay paga a adquirente e os juros não repassados com as aditivas (margem = aditivas − custo da adquirente − juros não repassados, podendo ser negativa; a cobertura sinaliza aditivas abaixo do custo).
  O snapshot registra `platformFeeMode`, `additiveFeeCents`, `sellerFeeCents` e `acquirerCostBorneBySimCents`; snapshots antigos seguem a regra antiga. Relatórios tratam esse snapshot como o Delivery (custo da adquirente já em `acquirerFee`, sem taxa fixa/cashback/serviço avulsos, líquido persistido). Tags reservadas GLOBAL, SIMINTPAY e CLIENT:<email> preservam seus contratos não-plataforma.

Cobertura: o custo da adquirente é sempre cobrado do vendedor além do excedente SimIntPay e das taxas aditivas; por isso nenhuma modalidade fica sem cobertura por ter taxa abaixo do custo. `coverage`/`underCovered` só sinalizam componente cobrado negativo. A tela de administração mostra o adicional somado ao custo da adquirente, sem aviso de cobertura insuficiente.

Taxas por pedido usam o calculador aditivo existente; taxas por produto exigem uma base explícita de itens, sem presumir quantidades. Contratos legados explícitos preservam MDR e o excedente definido pela liquidez; no núcleo canônico sem política de excedente, este permanece zero. Sem tabela da adquirente, o custo monetário do adaptador é congelado com origem LEGACY_AGGREGATE, sem inferir percentual. Ausência de política e de contrato legado autorizado impede a cobrança antes do gateway. Líquido negativo também impede a cobrança. Snapshots congelam modo, total, líquido e custos; replays e estornos não adotam configuração atual.

`Platform.feeMode` usa `PlatformFeeMode` (SIMINTPAY_ONLY, ADDITIVE_ONLY, BOTH), preservando valores e padrão existentes. `Platform.disabledPaymentLanes` define modalidades indisponíveis. Esses dados não pertencem a uma integração específica; contratos HTTP existentes mantêm `feeMode`/`disabledLanes`. A migração apenas renomeia enum e colunas, sem substituir dados.

### Fonte única de taxas editáveis

Novas cobranças de links, assinaturas e plataformas usam exclusivamente a política financeira versionada configurada em `/admin/taxas`; não consultam overrides antigos de MDR, liquidez ou custos de links. Sem política da modalidade, a cobrança é bloqueada antes do gateway. `PlatformTaxaOverride` aceita somente `SAQUE_MIN` e `TAXA_SAQUE_EXTRA`, por plataforma ou GLOBAL; taxas por cliente não são mais editáveis. A taxa fixa efetiva de saque é calculada pela maior taxa das adquirentes ativas mais o extra configurado, sem chave de override para o total. Migração remove outros overrides, preservando revisões financeiras e snapshots históricos. Constantes legadas remanescentes atendem compatibilidade de projeções e liquidação histórica, sem aceitar overrides.

## Transferência de saldo entre contas

`POST /transferencias` move saldo disponível (`balance − lockedBalance`) de uma conta SimIntPay para outra, sem taxa. O destino é informado por e-mail, CPF ou CNPJ (com ou sem máscara) e precisa ser uma conta ativa e não expurgada, diferente da origem; destino inexistente, inativo ou o próprio remetente não revelam a existência da conta (404/422 genéricos). Débito (`TRANSFER_OUT`) e crédito (`TRANSFER_IN`) são lançamentos `nature=TRANSFER` do ledger, sem `platformTag` (afetam apenas o saldo da pessoa, nunca o de uma plataforma), gravados na mesma transação serializável com as duas carteiras travadas em ordem de id; carteira de destino ausente é criada zerada. Não gera `WithdrawRequest`, não conta como Saque e não exige saque pendente nem valor mínimo. `GET /transferencias/destinatario?destinatario=` confirma o destinatário devolvendo só o nome parcialmente mascarado. Ambos os endpoints têm limite de requisições para dificultar enumeração de contas.

## Custos por venda

Plataformas e titulares registram custos nomeados de cada venda (ex.: domínio ou VPS revendidos) para obter o lucro líquido. Lucro líquido = líquido do vendedor (`netAmount`) − líquido estornado − custos; só existe em transações COMPLETED (inclui estorno parcial), nas demais é nulo e os custos aparecem apenas como informação.

- **Custos da oferta** (`OfferCost`): valor fixo por venda, editados no formulário da oferta (`PUT /ofertas/:id/custos`) ou pela API da plataforma. São versionados (`createdAt`/`removedAt`): cada venda usa os custos vigentes na sua criação, então alterar a oferta não reescreve o histórico nem retroage a vendas anteriores.
- **Custos da venda** (`TransactionCost`): custo real informado pela plataforma via `PUT /platforms/:tag/transactions/:id/costs` (conjunto completo, idempotente). Um custo com o mesmo nome (sem diferenciar maiúsculas) de um custo da oferta o substitui naquela venda; valor 0 zera; os demais somam.
- São custos do vendedor, não da SimIntPay: não alteram saldo, taxas, repasse nem lucro master. Afiliados não os veem.
- Relatórios: o resumo do dono (`/relatorios/financeiro` e por plataforma) devolve `summary.saleCosts` (total, vendas com custo e soma por nome, nas vendas COMPLETED do período); o painel mostra "Custos por venda" e "Lucro líquido" = lucro bruto − custos. O consolidado admin (geral ou filtrado por plataforma) devolve `custosVendas`, com `lucroLiquidoPlataformasCents` = total de repasse − custos, na seção "Vendedores".

Afiliado do Atlas tem carteira própria; a comissão é nativa (`AffiliateAgreement` da plataforma ATLAS, `tracking.aff` no pagamento) e cai direto na carteira dele, nunca na do Atlas. Saque do Atlas valida saldo (`max(0, saldo - bloqueado) >= bruto`) e reserva a carteira. Repasses da carteira do dono do Atlas (migração de saldos e venda de exclusividade) são transferências idempotentes por referência, com lançamento nos dois lados. Detalhes em [afiliados.md](afiliados.md).

## Cancelamento de PIX pendente (integradores)

- `POST /platforms/:tag/merchants/:merchant/payments/:paymentId/cancel` cancela um PIX `PENDING` com liquidação
  `FINAL_NET` antes de o comprador trocar o meio de pagamento. O status é consultado na adquirente primeiro: PIX
  já pago volta como `COMPLETED` e não é cancelado. O cancelado fica `FAILED`, com `canceledAt`.
- A DOM não documenta cancelamento de PIX, então o QR continua pagável. Se for pago em até 48 h, o valor é
  estornado automaticamente (`cancelRefundAt`), sem creditar a carteira do lojista.

## Estorno por integradores (Delivery)

- `POST /platforms/:tag/merchants/:merchant/payments/:paymentId/refund` estorna na DOM um pagamento `COMPLETED` do
  Delivery. `amountCents` é opcional: ausente ou igual ao saldo restante, estorna tudo o que falta. `reason` é opcional.
- A rota não altera carteira nem status: a reversão financeira segue a notificação da DOM, como no estorno pelo painel.
- Pagamento já estornado por inteiro responde sucesso, então repetir uma chamada que expirou não devolve o valor duas
  vezes. Estorno parcial não tem essa garantia enquanto a DOM não notificar o anterior.

## Recuperação de carrinho

A recuperação de carrinho da SimIntPay é ligada por padrão para todos os vendedores (inclusive os existentes) e pode ser desligada pelo próprio vendedor, para todas as ofertas ou por plataforma; o percentual é definido somente pelo admin. O contato parte do telefone informado no checkout (`Transaction.customerPhone` / `CheckoutCart.customerPhone`), nunca de `User`. O checkout registra o carrinho quando o contato fica válido e oferece um link de retomada com token opaco, válido até a compra ser paga, que reabre oferta, contato, bumps, cupom e afiliado originais sem dados pessoais na URL.

A régua padrão é 30 min, 24 h e 72 h (10 min para cartão recusado), enviando apenas entre 9h e 20h no fuso estimado pelo DDD. Uma sequência por comprador e vendedor, com intervalo de 30 dias; 10% dos carrinhos ficam no grupo de controle sem contato. Resposta do comprador pausa a sequência; pedido de parada bloqueia o telefone em toda a SimIntPay. Cupom só é criado quando o vendedor autoriza e define o desconto máximo: na 3ª mensagem nasce um cupom percentual de uso único, válido por 7 dias, aplicado pelo link de retomada; carrinhos multi-oferta não aceitam cupom. Carrinhos multi-oferta são recuperados e a coparticipação incide sobre o líquido de cada vendedor por linha. Durante o envio, a venda é relida; pagamento ou compra do mesmo produto encerra a sequência. Falha ambígua de envio (timeout/rede) é marcada como `UNKNOWN` e não é reenviada.

Uma venda é recuperada quando uma mensagem foi aceita pelo WhatsApp antes do pagamento e o pagamento veio da mesma cobrança ou do link de retomada, em até 7 dias da última mensagem. Contato manual pelo painel não gera coparticipação. A coparticipação é sempre um percentual do líquido do vendedor depois de taxas, afiliado e coprodutores (padrão 50%), congelados no início da sequência, arredondada para baixo ao centavo e liquidada em `RecoveryAllocation` na mesma transação do pagamento; mediação trava, estorno, chargeback e estorno parcial revertem pelo valor gravado com crédito espelho ao vendedor. Se o beneficiário for o próprio vendedor, não há alocação. Renovações não geram recuperação.

O número de WhatsApp que envia é configurado pelo admin em `admin/taxas` (telefone, sessão WAHA e ativo). Sem número ativo ou provider configurado, os carrinhos são registrados e nada é enviado. WAHA não é a API oficial do WhatsApp: há risco de banimento do número, por isso o envio fica atrás do adapter de `@hyoretsu/providers/whatsapp`, com limite por hora/dia e pausa automática quando a sessão não está `WORKING`. Antes de ligar em produção, a base legal do contato (LGPD), o texto do aviso e os termos da coparticipação dependem de revisão jurídica.
