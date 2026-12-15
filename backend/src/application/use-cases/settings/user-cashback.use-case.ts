import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  buildUserTaxaTag,
  isDomCashbackActive,
  patchPlatformOverrides,
} from '../../../modules/platform-taxas/platform-taxas.store';

/**
 * Cashback DOM da própria conta, usado nas vendas sem plataforma (tag `USER:<id>`).
 * Sem override o usuário herda o global; salvar grava um override explícito.
 */
@Injectable()
export class UserCashbackUseCase {
  constructor(private readonly prisma: PrismaService) {}

  async get(input: { userId: string }): Promise<{ data: { active: boolean } }> {
    return {
      data: { active: isDomCashbackActive(buildUserTaxaTag(input.userId)) },
    };
  }

  async set(input: {
    userId: string;
    active: boolean;
  }): Promise<{ data: { active: boolean } }> {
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
