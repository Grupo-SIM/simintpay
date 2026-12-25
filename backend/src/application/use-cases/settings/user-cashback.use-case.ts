import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { PLATFORM_TAXA_DEFAULTS } from '../../../modules/platform-taxas/platform-taxas.keys';
import {
  buildUserTaxaTag,
  getPlatformTaxaEffective,
  isDomCashbackActive,
  patchPlatformOverrides,
} from '../../../modules/platform-taxas/platform-taxas.store';

type CashbackView = { active: boolean; costCents: number };

/**
 * Cashback DOM da própria conta, usado nas vendas sem plataforma (tag `USER:<id>`).
 * Sem override o usuário herda o global; salvar grava um override explícito.
 */
@Injectable()
export class UserCashbackUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async get(input: { userId: string }): Promise<{ data: CashbackView }> {
    return {
      data: {
        active: isDomCashbackActive(buildUserTaxaTag(input.userId)),
        // Custo fixo definido pelo admin (global), exibido mesmo com o cashback desativado.
        costCents: Math.round(
          getPlatformTaxaEffective(
            'GLOBAL',
            'CASHBACK_DOM_CUSTO',
            PLATFORM_TAXA_DEFAULTS.CASHBACK_DOM_CUSTO,
          ) * 100,
        ),
      },
    };
  }

  async set(input: {
    userId: string;
    active: boolean;
  }): Promise<{ data: CashbackView }> {
    const user = await this.prisma.user.findUnique({
      where: { id: input.userId },
      select: { isActive: true, isPurged: true },
    });
    if (!user?.isActive || user.isPurged)
      throw new NotFoundException('Usuário não encontrado');
    await patchPlatformOverrides(buildUserTaxaTag(input.userId), {
      CASHBACK_DOM_ATIVO: input.active ? 1 : 0,
    });
    return this.get({ userId: input.userId });
  }
}
