import { Injectable } from '@nestjs/common';
import { WithdrawStatus } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

type WalletRow = { balance: unknown; lockedBalance: unknown } | null;

/**
 * Saldo disponível do cliente = max(0, balance − locked) da Wallet do usuário (projeção do
 * BalanceLog). A ExternalPlatformWallet é só espelho de compatibilidade, sem ledger próprio, e
 * nunca é lida para decisão ou exibição de saldo.
 */
function resolveSaldoAtualCliente(mainWallet: WalletRow): number {
  if (!mainWallet) return 0;
  return Number(
    Math.max(
      0,
      Number(mainWallet.balance) - Number(mainWallet.lockedBalance),
    ).toFixed(2),
  );
}

function mapWithdrawStatusToPt(
  status: WithdrawStatus,
): 'PENDENTE' | 'APROVADA' | 'RECUSADA' {
  switch (status) {
    case WithdrawStatus.PENDING:
      return 'PENDENTE';
    case WithdrawStatus.APPROVED:
    case WithdrawStatus.COMPLETED:
      return 'APROVADA';
    case WithdrawStatus.REJECTED:
      return 'RECUSADA';
    default:
      return 'PENDENTE';
  }
}

@Injectable()
export class ListWithdrawalsAdminUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async execute(input: {
    page: number;
    pageSize: number;
    status?: WithdrawStatus;
    moduleSlug?: string;
    userId?: string;
    search?: string;
    semComprovante?: 'com' | 'sem' | 'all';
  }) {
    const skip = (input.page - 1) * input.pageSize;

    // Each OR group is collected separately to avoid key collision when spreading
    const andConditions: object[] = [];

    if (input.moduleSlug) {
      // Match pelo campo platform gravado na criação, ou fallback para platform do usuário
      andConditions.push({
        OR: [
          {
            platform: {
              equals: input.moduleSlug,
              mode: 'insensitive' as const,
            },
          },
          {
            user: {
              platform: {
                tag: { equals: input.moduleSlug, mode: 'insensitive' as const },
              },
            },
          },
        ],
      });
    }

    if (input.search) {
      andConditions.push({
        OR: [
          { id: { contains: input.search, mode: 'insensitive' as const } },
          {
            user: {
              name: { contains: input.search, mode: 'insensitive' as const },
            },
          },
          {
            user: {
              email: { contains: input.search, mode: 'insensitive' as const },
            },
          },
        ],
      });
    }

    if (input.semComprovante === 'sem') {
      andConditions.push({ receiptImage: null });
    } else if (input.semComprovante === 'com') {
      andConditions.push({ receiptImage: { not: null } });
    }

    const where = {
      ...(input.status ? { status: input.status } : {}),
      ...(input.userId ? { userId: input.userId } : {}),
      ...(andConditions.length > 0 ? { AND: andConditions } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.withdrawRequest.findMany({
        where,
        skip,
        take: input.pageSize,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              platform: { select: { name: true, tag: true } },
              wallet: { select: { balance: true, lockedBalance: true } },
            },
          },
        },
      }),
      this.prisma.withdrawRequest.count({ where }),
    ]);

    return {
      data: items.map((w) => {
        const platformStored =
          (w as { platform?: string | null }).platform?.trim() || null;
        return {
          id: w.id,
          saldoRestanteAposSaque:
            w.status === WithdrawStatus.REJECTED ||
            w.remainingBalanceAfterWithdrawal == null
              ? null
              : Number(w.remainingBalanceAfterWithdrawal),
          valor: Number(w.grossAmount),
          valorLiquido: Number(w.amount),
          status: mapWithdrawStatusToPt(w.status),
          metodo: 'PIX',
          descricao: 'Saque SimPay',
          chavePix: w.pixKey,
          comprovante: w.receiptImage ?? null,
          comprovanteVisivel: w.comprovanteVisivel,
          observacao: w.rejectionReason ?? null,
          taxas: {
            total: Number(w.fee),
          },
          cliente: {
            id: w.user.id,
            nome: w.user.name,
            email: w.user.email,
            modulo: (() => {
              // Prioridade: campo platform gravado na criação > platform do usuário
              if (platformStored) {
                return {
                  nome: platformStored,
                  slug: platformStored.toLowerCase(),
                };
              }
              if (w.user.platform) {
                return {
                  nome: w.user.platform.name,
                  slug: w.user.platform.tag,
                };
              }
              return null;
            })(),
            saldoAtual: resolveSaldoAtualCliente(w.user.wallet ?? null),
          },
          criadoEm: w.createdAt.toISOString(),
          atualizadoEm: w.updatedAt.toISOString(),
        };
      }),
      page: input.page,
      pageSize: input.pageSize,
      total,
    };
  }
}
