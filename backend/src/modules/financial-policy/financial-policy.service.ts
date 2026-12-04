import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role, type PlatformFeeMode } from '@prisma/client';
import type { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import type { JwtPayload } from '../../infrastructure/security/strategies/jwt.strategy';
import {
  calculateFinancials,
  defaultOwner,
  emptyPolicy,
  laneKey,
  ownerResult,
  pricingLaneKey,
  resolvePolicy,
  validatePolicy,
  validateKey,
  type Channel,
  type Method,
  type Policy,
  type ResolvedPolicy,
} from './financial-policy';
import {
  readAdditiveFees,
  setAdditiveFees,
  validateAdditiveTotals,
  type AdditiveFeesView,
} from '../additive-fees/additive-fees.service';
import { listAcquirerFees } from './acquirer-fees';
import {
  isDomCashbackActive,
  patchPlatformOverrides,
} from '../platform-taxas/platform-taxas.store';
import {
  applyFeeMode,
  loadPlatformChargeContext,
  quoteAdditiveFees,
} from './financial-charge';
import {
  calculateTargetFinancials,
  resolveTargetFee,
  validateTargetFeePpm,
} from './target-fee';

type Client = Pick<
  Prisma.TransactionClient,
  'financialPolicyRevision' | 'platform'
>;
/** Current administration configures a SimIntPay addition, never an inclusive total.
 * Historical restores bypass this projection and keep their frozen total semantics.
 */
function normalizeCurrentAdditions(document: Policy) {
  for (const [key, stored] of Object.entries(document.lanes)) {
    // Revisions saved before the historical price floor was removed still carry it.
    const lane = { ...stored } as typeof stored & { priceFloor?: unknown };
    delete lane.priceFloor;
    document.lanes[key] = lane;
    if (!lane.total) continue;
    const { total, ...rest } = lane;
    document.lanes[key] = {
      ...rest,
      sim: {
        ...lane.sim,
        fixedCents: total.fixedCents,
        ratePpm: total.ratePpm,
      },
    };
  }
}

export async function loadFinancialPolicy(
  prisma: Client,
  tag: string,
  at?: Date,
): Promise<ResolvedPolicy> {
  const rows = await prisma.financialPolicyRevision.findMany({
    where: {
      tag: { in: ['GLOBAL', tag] },
      ...(at ? { createdAt: { lte: at } } : {}),
    },
    orderBy: { version: 'desc' },
    distinct: ['tag'],
  });
  const global = rows.find((row) => row.tag === 'GLOBAL'),
    own = tag === 'GLOBAL' ? undefined : rows.find((row) => row.tag === tag);
  const resolved =
    tag === 'GLOBAL'
      ? resolvePolicy(
          emptyPolicy(),
          (global?.document as Policy | undefined) ?? emptyPolicy(),
          `${global?.version ?? 0}:0`,
        )
      : resolvePolicy(
          (global?.document as Policy | undefined) ?? emptyPolicy(),
          (own?.document as Policy | undefined) ?? emptyPolicy(),
          `${global?.version ?? 0}:${own?.version ?? 0}`,
        );
  // Current quotes only pass contracted interest. Historical restores resolve their frozen documents directly.
  resolved.document.interestOnly = true;
  // The global target is the default of every platform; platform overrides live on `Platform.targetFeePpm`.
  const globalTarget = (global?.document as Policy | undefined)?.targetFeePpm;
  if (globalTarget != null) resolved.document.targetFeePpm = globalTarget;
  else delete resolved.document.targetFeePpm;
  normalizeCurrentAdditions(resolved.document);
  // Materialize current defaults so frozen snapshots preserve their exact owner rule.
  for (const key of Object.keys(resolved.document.lanes)) {
    resolved.document.owner[key] ??= {
      ...defaultOwner(),
      passInterestPpm: key.includes('/CREDIT_CARD/') ? 1_000_000 : 0,
    };
  }
  return resolved;
}

/** No internal acquirer fields leave this projection. */
export function projectPolicy(
  policy: ResolvedPolicy,
  admin: boolean,
  feeMode: PlatformFeeMode | null = null,
  disabledLanes: string[] | null = null,
  additiveFees: AdditiveFeesView | null = null,
  targetFeePpm: number | null = null,
) {
  const { version, sources } = policy;
  const globalTargetFeePpm = policy.document.targetFeePpm ?? null;
  return {
    version,
    sources,
    feeMode,
    /** Stored value: GLOBAL = default target; platform = override (null inherits, 0 turns it off). */
    targetFeePpm: feeMode === null ? globalTargetFeePpm : targetFeePpm,
    globalTargetFeePpm,
    /** Set: manual fees are kept but not applied; simulations show the dynamic fees. */
    effectiveTargetFeePpm: resolveTargetFee(
      globalTargetFeePpm,
      feeMode === null ? null : targetFeePpm,
    ),
    disabledLanes,
    ownerOverrides: policy.own.owner,
    globalOwner: policy.global.owner,
    owner: policy.document.owner,
    interestFree: !!policy.document.interestFree,
    interestFreeOverride: policy.own.interestFree ?? null,
    globalInterestFree: policy.global.interestFree ?? false,
    keys: Object.keys(policy.document.lanes),
    ...(admin
      ? {
          lanes: policy.document.lanes,
          laneOverrides: policy.own.lanes,
          globalLanes: policy.global.lanes,
        }
      : {}),
    // Read-only for owners: the buyer total of a simulation includes these fees.
    ...(additiveFees ? { additiveFees } : {}),
  };
}

/** Platforms opt into DOM cashback manually (default off); GLOBAL and users are admin-only in /admin/taxas. */
function withCashback<T extends { feeMode: unknown }>(data: T, tag: string) {
  return data.feeMode === null
    ? data
    : { ...data, cashbackActive: isDomCashbackActive(tag) };
}

/** GLOBAL e usuários (USER:<id>) não têm linha de plataforma: só o administrador os configura. */
function hasNoPlatformRow(tag: string) {
  return tag === 'GLOBAL' || tag.startsWith('USER:');
}

async function authorize(prisma: PrismaService, tag: string, user: JwtPayload) {
  return (await authorizeWithFeeMode(prisma, tag, user)).admin;
}

async function authorizeWithFeeMode(
  prisma: PrismaService,
  tag: string,
  user: JwtPayload,
) {
  if (!user?.sub || user.authMode === 'integration')
    throw new ForbiddenException('Exige sessão de usuário');
  const actor = await prisma.user.findUnique({
    where: { id: user.sub },
    select: { role: true, isActive: true, isPurged: true },
  });
  if (!actor?.isActive || actor.isPurged)
    throw new ForbiddenException('Conta inativa');
  const admin = actor.role === Role.ADMIN;
  let feeMode: PlatformFeeMode | null = null;
  let targetFeePpm: number | null = null;
  if (hasNoPlatformRow(tag)) {
    if (!admin) throw new ForbiddenException('Exige administrador');
    if (tag.startsWith('USER:')) {
      const target = await prisma.user.findUnique({
        where: { id: tag.slice(5).toLowerCase() },
        select: { id: true },
      });
      if (!target) throw new NotFoundException('Usuário não encontrado');
    }
  } else {
    const platform = await prisma.platform.findUnique({
      where: { tag },
      select: { ownerUserId: true, feeMode: true, targetFeePpm: true },
    });
    if (!platform) throw new NotFoundException('Plataforma não cadastrada');
    if (!admin && platform.ownerUserId !== user.sub)
      throw new ForbiddenException('Plataforma pertence a outro usuário');
    feeMode = platform.feeMode ?? null;
    targetFeePpm = platform.targetFeePpm ?? null;
  }
  return { admin, feeMode, targetFeePpm };
}

/** GLOBAL has no platform row, so it carries no fee mode. */
async function platformFeeMode(
  prisma: Pick<Prisma.TransactionClient, 'platform'>,
  tag: string,
): Promise<PlatformFeeMode | null> {
  if (hasNoPlatformRow(tag)) return null;
  const platform = await prisma.platform.findUnique({
    where: { tag },
    select: { feeMode: true },
  });
  return platform?.feeMode ?? null;
}

/** GLOBAL has no platform row, so it carries no target fee. */
async function platformTargetFee(
  prisma: Pick<Prisma.TransactionClient, 'platform'>,
  tag: string,
): Promise<number | null> {
  if (hasNoPlatformRow(tag)) return null;
  const platform = await prisma.platform.findUnique({
    where: { tag },
    select: { targetFeePpm: true },
  });
  return platform?.targetFeePpm ?? null;
}

/** Generic additive totals and revision; GLOBAL has none. Only admins can change them. */
async function platformAdditiveFees(
  prisma: Pick<Prisma.TransactionClient, 'platform' | 'platformAdditiveFees'>,
  tag: string,
): Promise<AdditiveFeesView | null> {
  if (hasNoPlatformRow(tag)) return null;
  const platform = await prisma.platform.findUnique({
    where: { tag },
    select: { id: true },
  });
  return readAdditiveFees(prisma, platform?.id ?? '');
}

/** Lanes (`METHOD/installments`) the platform does not accept. GLOBAL has none. */
async function platformDisabledLanes(
  prisma: Pick<Prisma.TransactionClient, 'platform'>,
  tag: string,
): Promise<string[] | null> {
  if (hasNoPlatformRow(tag)) return null;
  const platform = await prisma.platform.findUnique({
    where: { tag },
    select: { disabledPaymentLanes: true },
  });
  return platform?.disabledPaymentLanes ?? null;
}

export async function getFinancialPolicy(
  prisma: PrismaService,
  tag: string,
  user: JwtPayload,
) {
  const admin = await authorize(prisma, tag, user);
  const data = projectPolicy(
    await loadFinancialPolicy(prisma, tag),
    admin,
    await platformFeeMode(prisma, tag),
    await platformDisabledLanes(prisma, tag),
    await platformAdditiveFees(prisma, tag),
    await platformTargetFee(prisma, tag),
  );
  return { data: withCashback(data, tag) };
}

export async function saveFinancialPolicy(
  prisma: PrismaService,
  tag: string,
  user: JwtPayload,
  body: unknown,
) {
  const admin = await authorize(prisma, tag, user);
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new BadRequestException('Configuração inválida');
  const input = body as {
    version?: unknown;
    owner?: unknown;
    interestFree?: unknown;
    lanes?: unknown;
    feeMode?: unknown;
    disabledLanes?: unknown;
    additiveFees?: unknown;
    targetFeePpm?: unknown;
    cashbackActive?: unknown;
  };
  if (
    Object.keys(body).some(
      (key) =>
        ![
          'version',
          'owner',
          'interestFree',
          'lanes',
          'feeMode',
          'disabledLanes',
          'additiveFees',
          'targetFeePpm',
          'cashbackActive',
        ].includes(key),
    )
  )
    throw new BadRequestException('Campo não permitido');
  if (!admin && input.lanes !== undefined)
    throw new ForbiddenException(
      'Custos SimIntPay exclusivos do administrador',
    );
  if (input.feeMode !== undefined) {
    if (!admin)
      throw new ForbiddenException('Modo de taxas exclusivo do administrador');
    if (
      hasNoPlatformRow(tag) ||
      !['SIMINTPAY_ONLY', 'ADDITIVE_ONLY', 'BOTH'].includes(
        String(input.feeMode),
      )
    )
      throw new BadRequestException('Modo de taxas inválido');
  }
  if (input.cashbackActive !== undefined) {
    // Platform owners and admins opt a platform in or out of DOM cashback; its cost stays admin-defined.
    if (hasNoPlatformRow(tag) || typeof input.cashbackActive !== 'boolean')
      throw new BadRequestException('Cashback inválido');
  }
  if (input.targetFeePpm !== undefined) {
    if (!admin)
      throw new ForbiddenException('Taxa alvo exclusiva do administrador');
    // GLOBAL stores the default target in its document; platforms store an override (TARGET_FEE_OFF = off, null = inherit).
    if (tag !== 'GLOBAL' && hasNoPlatformRow(tag))
      throw new BadRequestException('Taxa alvo inválida');
    try {
      input.targetFeePpm = validateTargetFeePpm(
        input.targetFeePpm,
        tag !== 'GLOBAL',
      );
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }
  }
  if (input.additiveFees !== undefined) {
    if (!admin)
      throw new ForbiddenException(
        'Taxas aditivas exclusivas do administrador',
      );
    if (hasNoPlatformRow(tag))
      throw new BadRequestException('Taxas aditivas inválidas');
    input.additiveFees = validateAdditiveTotals(input.additiveFees);
  }
  if (input.disabledLanes !== undefined) {
    // Admins and the platform owner (checked by `authorize`) both choose which lanes the platform offers.
    if (
      hasNoPlatformRow(tag) ||
      !Array.isArray(input.disabledLanes) ||
      input.disabledLanes.length > 14 ||
      input.disabledLanes.some(
        (lane) =>
          typeof lane !== 'string' ||
          !/^(PIX|BOLETO|DEBIT_CARD|CREDIT_CARD)\/\d{1,2}$/.test(lane),
      )
    )
      throw new BadRequestException('Modalidades desabilitadas inválidas');
  }
  try {
    const saved = await prisma.$transaction(
      async (tx) => {
        const current = await loadFinancialPolicy(tx, tag);
        if (input.version !== current.version)
          throw new ConflictException(
            'Configuração alterada. Recarregue antes de salvar.',
          );
        const previous = await tx.financialPolicyRevision.findFirst({
          where: { tag },
          orderBy: { version: 'desc' },
        });
        const document = structuredClone(
          (previous?.document as Policy | undefined) ?? emptyPolicy(),
        );
        if (input.owner !== undefined)
          document.owner = input.owner as Policy['owner'];
        if (input.interestFree === null) delete document.interestFree;
        else if (input.interestFree !== undefined)
          document.interestFree = input.interestFree as boolean;
        if (input.lanes !== undefined)
          document.lanes = input.lanes as Policy['lanes'];
        if (tag === 'GLOBAL' && input.targetFeePpm !== undefined) {
          if (input.targetFeePpm !== null)
            document.targetFeePpm = input.targetFeePpm as number;
          else delete document.targetFeePpm;
        }
        document.interestOnly = true;
        normalizeCurrentAdditions(document);
        validatePolicy(document);
        if (input.feeMode !== undefined)
          await tx.platform.update({
            where: { tag },
            data: { feeMode: input.feeMode as PlatformFeeMode },
          });
        // Manual fees stay stored; the target only takes precedence while it is set.
        if (tag !== 'GLOBAL' && input.targetFeePpm !== undefined)
          await tx.platform.update({
            where: { tag },
            data: { targetFeePpm: input.targetFeePpm as number | null },
          });
        if (input.disabledLanes !== undefined)
          await tx.platform.update({
            where: { tag },
            data: {
              disabledPaymentLanes: [
                ...new Set(input.disabledLanes as string[]),
              ].sort(),
            },
          });
        if (input.additiveFees !== undefined) {
          const platform = await tx.platform.findUnique({
            where: { tag },
            select: { id: true },
          });
          if (!platform) throw new BadRequestException('Plataforma inválida');
          await setAdditiveFees(
            tx,
            platform.id,
            input.additiveFees as Parameters<typeof setAdditiveFees>[2],
          );
        }
        if (input.lanes !== undefined) {
          const codes = [
            ...new Set(
              Object.keys(document.lanes).map((key) => key.split('/')[0]),
            ),
          ];
          const registered = await tx.acquirerCatalogue.findMany({
            where: { code: { in: codes } },
            select: { code: true },
          });
          const known = new Set(registered.map((row) => row.code));
          if (codes.some((code) => !known.has(code)))
            throw new BadRequestException('Adquirente não cadastrada');
        }
        // Global inheritance remains explicit: omitted keys inherit, zero stays an override.
        await tx.financialPolicyRevision.create({
          data: {
            tag,
            version: (previous?.version ?? 0) + 1,
            actorId: user.sub,
            document: document as Prisma.InputJsonValue,
          },
        });
        return {
          data: projectPolicy(
            await loadFinancialPolicy(tx, tag),
            admin,
            await platformFeeMode(tx, tag),
            await platformDisabledLanes(tx, tag),
            await platformAdditiveFees(tx, tag),
            await platformTargetFee(tx, tag),
          ),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    if (input.cashbackActive !== undefined)
      await patchPlatformOverrides(tag, {
        CASHBACK_DOM_ATIVO: input.cashbackActive ? 1 : 0,
      });
    return { data: withCashback(saved.data, tag) };
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ['P2002', 'P2034'].includes(error.code)
    )
      throw new ConflictException(
        'Configuração alterada. Recarregue antes de salvar.',
      );
    if (error instanceof Error && !(error instanceof ConflictException))
      throw new BadRequestException(error.message);
    throw error;
  }
}

export type SimulationInput = {
  version?: string;
  amountCents: number;
  acquirer: string;
  method: Method;
  channel: Channel;
  installments: number[];
  draft?: {
    owner?: Policy['owner'];
    interestFree?: boolean;
    lanes?: Policy['lanes'];
    feeMode?: unknown;
    targetFeePpm?: unknown;
  };
};
export async function simulateFinancialPolicy(
  prisma: PrismaService,
  tag: string,
  user: JwtPayload,
  body: SimulationInput,
) {
  const {
    admin,
    feeMode: storedFeeMode,
    targetFeePpm: storedTargetFeePpm,
  } = await authorizeWithFeeMode(prisma, tag, user);
  let feeMode = storedFeeMode;
  let targetOverride = storedTargetFeePpm;
  if (
    !body ||
    !Array.isArray(body.installments) ||
    body.installments.length === 0 ||
    body.installments.length > 12 ||
    new Set(body.installments).size !== body.installments.length
  )
    throw new BadRequestException('Informe parcelas solicitadas');
  let policy = await loadFinancialPolicy(prisma, tag);
  if (body.version !== undefined && body.version !== policy.version)
    throw new ConflictException(
      'Configuração alterada. Recarregue antes de simular.',
    );
  let globalTarget = policy.document.targetFeePpm ?? null;
  const draft = body.draft;
  if (draft) {
    if (
      Object.keys(draft).some(
        (key) =>
          ![
            'owner',
            'interestFree',
            'lanes',
            'feeMode',
            'targetFeePpm',
          ].includes(key),
      )
    )
      throw new BadRequestException('Rascunho inválido');
    if (!admin && draft.lanes !== undefined)
      throw new ForbiddenException(
        'Custos SimIntPay exclusivos do administrador',
      );
    if (draft.feeMode !== undefined) {
      if (!admin)
        throw new ForbiddenException(
          'Modo de taxas exclusivo do administrador',
        );
      if (
        !['SIMINTPAY_ONLY', 'ADDITIVE_ONLY', 'BOTH'].includes(
          String(draft.feeMode),
        )
      )
        throw new BadRequestException('Modo de taxas inválido');
      if (!hasNoPlatformRow(tag)) feeMode = draft.feeMode as PlatformFeeMode;
    }
    if (draft.targetFeePpm !== undefined) {
      if (!admin)
        throw new ForbiddenException('Taxa alvo exclusiva do administrador');
      try {
        // GLOBAL drafts the default target; a platform drafts its override.
        const drafted = validateTargetFeePpm(
          draft.targetFeePpm,
          tag !== 'GLOBAL',
        );
        if (tag === 'GLOBAL') globalTarget = drafted;
        else targetOverride = drafted;
      } catch (error) {
        throw new BadRequestException((error as Error).message);
      }
    }
    const policyDraft = Object.fromEntries(
      Object.entries(draft).filter(
        ([key]) => key !== 'feeMode' && key !== 'targetFeePpm',
      ),
    );
    policy = resolvePolicy(
      policy.global,
      { ...policy.own, ...policyDraft },
      policy.version,
    );
  }
  // ADDITIVE_ONLY charges the seller nothing, so the target never applies (same as the real quote).
  const targetFeePpm =
    tag.startsWith('USER:') || feeMode === 'ADDITIVE_ONLY'
      ? null
      : resolveTargetFee(globalTarget, targetOverride);
  // Additive fees of the platform, added to the buyer exactly as `quoteFinancialCharge` does.
  const additiveTotals =
    feeMode && prisma.platform
      ? (await loadPlatformChargeContext(prisma, tag))?.additiveTotals
      : undefined;
  const additiveCents = (amountCents: number) =>
    quoteAdditiveFees(feeMode ?? undefined, additiveTotals, amountCents, [
      // A preview purchase is a single item: product-scope fees apply to it once.
      { key: 'item', quantity: 1, unitPrice: amountCents },
    ]);
  normalizeCurrentAdditions(policy.document);
  // Simulations show the fee actually charged under the (possibly drafted) mode: ADDITIVE_ONLY ignores the configured SimIntPay fee.
  if (feeMode === 'ADDITIVE_ONLY') {
    const lanes: Policy['lanes'] = {};
    for (const [key, lane] of Object.entries(policy.document.lanes))
      lanes[key] = {
        ...lane,
        sim: { ratePpm: 0, fixedCents: 0, interestPpm: 0 },
      };
    policy = {
      ...policy,
      document: { ...policy.document, lanes },
    };
  }
  try {
    policy.document.interestOnly = true;
    normalizeCurrentAdditions(policy.document);
    for (const key of Object.keys(policy.document.lanes)) {
      policy.document.owner[key] ??= {
        ...defaultOwner(),
        passInterestPpm: key.includes('/CREDIT_CARD/') ? 1_000_000 : 0,
      };
    }
    validatePolicy(policy.document);
    const feeRows = await Promise.all(
      body.installments.map(async (n) => ({
        n,
        fees:
          prisma.acquirerFeeSchedule && prisma.acquirerCatalogue
            ? await listAcquirerFees(prisma, body.method, body.channel, n, tag)
            : [],
      })),
    );
    const withFeeMode = (
      result: Parameters<typeof applyFeeMode>[0],
      n: number,
    ) =>
      applyFeeMode(
        result,
        feeMode!,
        additiveCents(body.amountCents),
        feeRows
          .find((row) => row.n === n)
          ?.fees.find((fee) => fee.acquirer === body.acquirer),
      );
    const data = body.installments.map((n) => {
      if (!Number.isInteger(n)) throw new Error('Parcela inválida');
      const routeKey = laneKey(body.acquirer, body.method, body.channel, n);
      validateKey(routeKey);
      // A row failure never suppresses other rows.
      try {
        const fees = feeRows.find((row) => row.n === n)?.fees ?? [];
        const scheduled =
          prisma.acquirerFeeSchedule && prisma.acquirerCatalogue
            ? {
                fees: fees.map(({ createdAt, ...fee }) => ({
                  ...fee,
                  createdAt: createdAt.toISOString(),
                })),
                routedAcquirer: body.acquirer,
              }
            : undefined;
        const key = scheduled
          ? (pricingLaneKey(
              policy,
              scheduled.fees,
              body.method,
              body.channel,
              n,
            ) ?? routeKey)
          : routeKey;
        // A lane may opt out of the target so its manual SimIntPay additional applies.
        if (
          targetFeePpm !== null &&
          !policy.document.lanes[key]?.targetFeeOff
        ) {
          if (!scheduled?.fees.length)
            throw new Error('Custo da adquirente não configurado');
          const result = calculateTargetFinancials(
            policy,
            key,
            body.amountCents,
            targetFeePpm,
            scheduled,
          );
          if (feeMode) withFeeMode(result, n);
          return {
            installments: n,
            result: admin ? result : ownerResult(result),
          };
        }
        const result = calculateFinancials(
          policy,
          key,
          body.amountCents,
          undefined,
          scheduled,
        );
        if (feeMode) withFeeMode(result, n);
        // Unknown processor costs are never presented as realized zero profit.
        const adminResult =
          'pricingAcquirer' in result && result.pricingAcquirer === null
            ? {
                ...result,
                acquirerCostCents: null,
                acquirerProcessingCents: null,
                acquirerInterestCents: null,
                simMarginCents: null,
              }
            : result;
        return {
          installments: n,
          result: admin ? adminResult : ownerResult(result),
        };
      } catch (error) {
        return {
          installments: n,
          error: error instanceof Error ? error.message : 'Falha ao calcular',
        };
      }
    });
    return { data, version: policy.version };
  } catch (error) {
    throw new BadRequestException(
      error instanceof Error ? error.message : 'Rascunho inválido',
    );
  }
}
