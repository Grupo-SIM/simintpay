jest.mock('uuid', () => ({
  v4: () => 'test-uuid',
  v5: () => 'test-uuid',
  MAX: '',
  NIL: '',
}));

import { ProcessDomWebhookUseCase } from './process-dom-webhook.use-case';
import { Prisma, TransactionStatus } from '@prisma/client';
import { balanceLogReads } from '../../../modules/offer/offer-charge.fixture';

/**
 * `handleTransaction` é privado; testamos via `execute()` com um payload de
 * transação regular (evento 'charge'), que é o que dispara o branch.
 * O foco aqui é só confirmar que o hook de comissão é chamado com os
 * argumentos certos — o resto do fluxo já tem cobertura própria no arquivo.
 */
describe('ProcessDomWebhookUseCase — hook de comissão de afiliado', () => {
  function buildUseCase(existingTx: any) {
    const applyForTransaction = jest.fn().mockResolvedValue(undefined);
    const reverseForTransaction = jest.fn().mockResolvedValue(undefined);

    const wallet = {
      id: 'wallet1',
      balance: 0,
      lockedBalance: 0,
      version: 1,
    };

    // A paid sale already has its credit in the ledger; it differs from the stored/reported net on purpose.
    const logs: any[] =
      existingTx.status === TransactionStatus.COMPLETED
        ? [
            {
              transactionId: existingTx.id,
              action: 'DOM_WEBHOOK_COMPLETED',
              balanceDelta: new Prisma.Decimal('46.50'),
              lockedDelta: new Prisma.Decimal(0),
            },
          ]
        : [];

    const prismaTxClient = {
      transaction: {
        findUnique: jest
          .fn()
          .mockImplementation(async ({ where }: any) =>
            where.id === existingTx.id ? existingTx : null,
          ),
        // Mudança de status é condicional ao status lido (proteção contra crédito duplicado)
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      transactionStatusHistory: { create: jest.fn().mockResolvedValue({}) },
      wallet: {
        findUnique: jest.fn().mockResolvedValue(wallet),
        findUniqueOrThrow: jest.fn().mockResolvedValue(wallet),
      },
      balanceLog: {
        ...balanceLogReads(() => logs),
        create: jest.fn().mockImplementation(async ({ data }: any) => {
          logs.push(data);
          return data;
        }),
      },
    };

    const prisma = {
      webhookEvent: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'wh1' }),
        update: jest.fn().mockResolvedValue({}),
      },
      // `execute()` primeiro tenta achar uma SubscriptionLinkOrder pelo domPaymentId;
      // null faz cair no fluxo normal de handleTransaction.
      subscriptionLinkOrder: { findFirst: jest.fn().mockResolvedValue(null) },
      transaction: { findFirst: jest.fn().mockResolvedValue(existingTx) },
      voucher: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest
        .fn()
        .mockImplementation((cb: any) => cb(prismaTxClient)),
    } as any;

    const voucherService = { recordUsage: jest.fn() } as any;

    // Terceiro arg (affiliateCommission) é sobrescrito logo abaixo — passamos
    // `undefined as any` só pra bater a contagem de parâmetros do construtor.
    const uc = new ProcessDomWebhookUseCase(
      prisma,
      voucherService,
      undefined as any,
    );
    (uc as any).affiliateCommission = {
      applyForTransaction,
      reverseForTransaction,
    };

    return { uc, applyForTransaction, reverseForTransaction, prisma, logs };
  }

  it('chama applyForTransaction quando a transação vira COMPLETED', async () => {
    const existingTx = {
      id: 'tx1',
      userId: 'user1',
      status: TransactionStatus.PENDING,
      netAmount: '50.00',
      platformFee: '5.00',
      description: null,
      domPaymentId: 'dom-1',
    };
    const { uc, applyForTransaction } = buildUseCase(existingTx);

    await uc.execute({
      event: 'charge',
      signature: 'sig-1',
      data: { id: 'dom-1', amount: 5000, status: 'paid' },
    });

    expect(applyForTransaction).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        transactionId: 'tx1',
        referredUserId: 'user1',
        platformFee: '5.00',
      }),
    );
  });

  it('chama reverseForTransaction quando a transação vai de COMPLETED pra REFUNDED', async () => {
    const existingTx = {
      id: 'tx2',
      userId: 'user1',
      status: TransactionStatus.COMPLETED,
      netAmount: '50.00',
      platformFee: '5.00',
      description: null,
      domPaymentId: 'dom-2',
    };
    const { uc, reverseForTransaction, logs } = buildUseCase(existingTx);

    await uc.execute({
      event: 'charge',
      signature: 'sig-2',
      data: { id: 'dom-2', amount: 5000, status: 'refunded' },
    });

    expect(reverseForTransaction).toHaveBeenCalledWith(
      expect.anything(),
      'tx2',
    );
    // Reverts exactly the committed credit, not the current net.
    expect(logs).toHaveLength(2);
    expect(logs[1].balanceDelta.toString()).toBe('-46.5');
  });
});
