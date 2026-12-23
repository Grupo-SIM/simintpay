import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash } from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { EmailService } from '../../../infrastructure/email/email.service';
import { AffiliateService } from '../../affiliate/affiliate.service';
import {
  assertPasswordSetupAvailable,
  sendPasswordSetupLink,
} from '../../integrations/password-setup-link';
import { PlatformFinanceService } from '../../unified-platform/finance/platform-finance.service';
import { transferFromAtlasOwner } from './atlas-wallet-transfer';

const TAG = 'ATLAS';
type Person = { name: string; email: string; cpf: string };

/** Atlas is only a front end: its affiliates are native SimIntPay accounts with their own wallet. */
@Injectable()
export class AtlasAffiliateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly finance: PlatformFinanceService,
    private readonly affiliates: AffiliateService,
    private readonly email: EmailService,
    private readonly jwt: JwtService,
  ) {}

  private async platform() {
    const platform = await this.prisma.platform.findUnique({
      where: { tag: TAG },
      include: { owner: true },
    });
    if (
      !platform?.isActive ||
      !platform.owner.isActive ||
      platform.owner.isPurged
    )
      throw new UnprocessableEntityException({
        code: 'PLATFORM_UNAVAILABLE',
        message: 'Plataforma Atlas indisponível',
      });
    return platform;
  }

  /**
   * Finds the account by CPF and e-mail (never two different ones), or creates it with a zeroed
   * wallet and no usable password. The password definition link is sent after the commit.
   */
  async ensureAccount(
    person: Person,
  ): Promise<{ userId: string; created: boolean }> {
    const email = person.email.trim().toLowerCase();
    // The field is named cpf for contract stability, but a company account (CNPJ) is accepted.
    const cpf = person.cpf.replace(/\D/g, '');
    const isCnpj = cpf.length === 14;
    if (cpf.length !== 11 && !isCnpj)
      throw new BadRequestException('Documento inválido');
    // An account that already exists never needs the link, so only creation depends on it.
    for (let attempt = 1; ; attempt++) {
      const byEmail = (
        await this.prisma.user.findMany({
          where: { email: { equals: email, mode: 'insensitive' } },
          select: { id: true },
        })
      ).map((u) => u.id);
      const byCpf = await this.finance.resolveAccountIds({
        document: cpf,
        allowCnpj: isCnpj,
      });
      const ids = new Set([...byEmail, ...byCpf]);
      if (ids.size > 1)
        throw new ConflictException(
          'CPF e e-mail pertencem a contas diferentes',
        );
      if (ids.size === 1) {
        const [id] = ids;
        const user = await this.prisma.user.findUniqueOrThrow({
          where: { id },
          select: { id: true, isActive: true, isPurged: true },
        });
        if (!user.isActive || user.isPurged)
          throw new ConflictException(
            'Conta vinculada inativa; exige revisão administrativa',
          );
        return { userId: user.id, created: false };
      }
      assertPasswordSetupAvailable();
      const password = await hash(randomBytes(32).toString('hex'), 10);
      try {
        const user = await this.prisma.$transaction(
          (tx) =>
            tx.user.create({
              data: {
                email,
                name: person.name.trim(),
                password,
                ...(isCnpj ? { cnpj: cpf } : { cpf }),
                isCompany: isCnpj,
                // Same eligibility as the other integration-provisioned owners: approved client.
                clientStatus: 'APPROVED',
                clientApprovedAt: new Date(),
                isActive: true,
                wallet: { create: {} },
              },
            }),
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
        await sendPasswordSetupLink({ jwt: this.jwt, email: this.email }, user);
        return { userId: user.id, created: true };
      } catch (error) {
        // A concurrent request created it first: re-resolve instead of failing or duplicating.
        if (
          attempt < 3 &&
          error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === 'P2002' || error.code === 'P2034')
        )
          continue;
        throw error;
      }
    }
  }

  async ensureAffiliate(input: Person & { percentageBps: number }) {
    const platform = await this.platform();
    const account = await this.ensureAccount(input);
    if (account.userId === platform.ownerUserId)
      throw new BadRequestException('Proprietário não pode ser afiliado');
    const { code } = await this.affiliates.ensureMember(
      TAG,
      account.userId,
      input.percentageBps,
    );
    return {
      userId: account.userId,
      code,
      percentageBps: input.percentageBps,
      created: account.created,
    };
  }

  /** Commissions of one affiliate on the Atlas platform; unknown user yields an empty list. */
  async receipts(query: {
    cpf?: string;
    email?: string;
    userId?: string;
    page?: string;
    limit?: string;
    startDate?: string;
    endDate?: string;
  }) {
    const page = this.positive(query.page, 1, 1_000_000, 'page');
    const limit = this.positive(query.limit, 10, 100, 'limit');
    if (![query.cpf, query.email, query.userId].some((v) => v?.trim()))
      throw new BadRequestException('Informe cpf, email ou userId');
    const ids = await this.finance.resolveAccountIds({
      document: query.cpf,
      email: query.email?.trim().toLowerCase(),
      userId: query.userId,
    });
    if (ids.length > 1)
      throw new ConflictException(
        'Identificadores apontam para contas diferentes',
      );
    if (!ids.length)
      return {
        items: [],
        total: 0,
        summary: { credited: 0, locked: 0, reversed: 0 },
      };
    return this.affiliates.receiptsOnPlatform(ids[0], TAG, {
      page,
      limit,
      startDate: query.startDate,
      endDate: query.endDate,
    });
  }

  private positive(
    raw: string | undefined,
    fallback: number,
    max: number,
    name: string,
  ) {
    if (raw === undefined || raw === '') return fallback;
    if (!/^[1-9]\d*$/.test(raw) || Number(raw) > max)
      throw new BadRequestException(`${name} inválido`);
    return Number(raw);
  }

  /** Generic, idempotent transfer from the Atlas owner's wallet (template exclusivity sales). */
  async creditWallet(
    input: Person & {
      amount: number;
      referenceId: string;
      description: string;
    },
  ) {
    const platform = await this.platform();
    const account = await this.ensureAccount(input);
    const result = await transferFromAtlasOwner(this.prisma, {
      kind: 'ATLAS_WALLET_CREDIT',
      fromUserId: platform.ownerUserId,
      toUserId: account.userId,
      amount: new Prisma.Decimal(input.amount).toFixed(2),
      referenceId: input.referenceId,
      description: input.description,
    });
    return { id: result.id, balance: Number(result.balance.toFixed(2)) };
  }
}
