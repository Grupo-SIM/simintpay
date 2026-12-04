import { Prisma } from '@prisma/client';

type Db = Prisma.TransactionClient;

export type WalletBucketKind = 'platform' | 'simintpay' | 'unidentified';
export type WalletBucket = {
  key: string;
  kind: WalletBucketKind;
  tag: string | null;
  name: string;
  isActive: boolean | null;
  balanceCents: number;
  lockedCents: number;
  availableCents: number;
  periodReceivedCents: number;
  periodWithdrawnCents: number;
  /** Requested and not yet decided, any platform acquirer. */
  pendingWithdrawalsCents: number;
};
export type WalletPerson = {
  id: string;
  name: string;
  email: string;
  balanceCents: number;
  lockedCents: number;
  availableCents: number;
  /** Withdrawn in the period (approved/completed), at person level: never part of a platform bucket. */
  periodWithdrawnCents: number;
  /** All-time figures, never filtered by period. */
  totals: {
    availableCents: number;
    receivedCents: number;
    withdrawnCents: number;
    pendingWithdrawalsCents: number;
  };
  platforms: WalletBucket[];
};

const SIMINTPAY = 'SIMINTPAY';
const NONE = '__NONE__';

/**
 * SQL key of a ledger/withdrawal tag. The reserved policy contexts (GLOBAL, SIMINTPAY,
 * CLIENT:/USER:) are the SimIntPay pseudo-platform; an empty tag stays unattributed (NULL).
 */
const keySql = (tag: Prisma.Sql) => Prisma.sql`(CASE
  WHEN nullif(btrim(${tag}), '') IS NULL THEN NULL
  WHEN upper(btrim(${tag})) IN ('SIMINTPAY', 'GLOBAL') OR upper(btrim(${tag})) ~ '^(USER|CLIENT):' THEN ${SIMINTPAY}
  WHEN upper(btrim(${tag})) = 'EBOOKSIM' THEN 'EBOOK'
  ELSE replace(upper(btrim(${tag})), '_', '-') END)`;

/** Withdrawal reservations/debits/releases. They reach the buckets through their own platformTag, like any ledger log. */
const withdrawalMovementSql = Prisma.sql`(bl.action LIKE 'WITHDRAW\\_%' OR coalesce(bl.nature, '') = 'WITHDRAWAL')`;

/**
 * Ledger movements that are not product credits: withdrawals, adjustments, reconciliations and manual/administrative
 * entries. They are never "received" (Faturado) and never move the locked balance.
 */
const ownMovementSql = Prisma.sql`(${withdrawalMovementSql} OR bl.action LIKE 'ADMIN\\_%'
  OR bl.action IN ('ADJUSTMENT', 'WALLET_RECALCULATE', 'ATLAS_WALLET_ZERO', 'MAQUINETA_CORRECTION')
  OR coalesce(bl.nature, '') = 'ADJUSTMENT'
  OR bl.source IN ('RECONCILIATION', 'MASTER_ADMIN_CONTROL', 'ADMIN_SYNC'))`;

/**
 * Logs that enter a bucket: product credits, plus any other movement (withdrawals included) that carries its own
 * platformTag (the tag takes precedence over the movement kind). A withdrawal share taken from "Outros" is marked
 * `metadata.allocation = 'unidentified'`. Untagged RECONCILIATION adjustments (ledger gap corrections) belong to "Outros"
 * so the buckets keep adding up to the wallet. Other untagged own movements (legacy withdrawals included) stay in no bucket.
 */
const bucketedLogSql = Prisma.sql`(CASE WHEN ${withdrawalMovementSql}
  THEN (nullif(btrim(bl."platformTag"), '') IS NOT NULL OR bl.metadata ->> 'allocation' = 'unidentified')
  ELSE (NOT ${ownMovementSql} OR nullif(btrim(bl."platformTag"), '') IS NOT NULL OR bl.source = 'RECONCILIATION') END)`;

const ledgerKeyOf = () => keySql(Prisma.sql`bl."platformTag"`);

const cents = (value: Prisma.Decimal | number | null | undefined) => {
  const result = new Prisma.Decimal(value ?? 0)
    .mul(100)
    .toDecimalPlaces(0)
    .toNumber();
  if (!Number.isSafeInteger(result)) throw new Error('Saldo fora do limite');
  return result;
};

type Page = { page: number; pageSize: number; skip: number };
type Range = { start?: Date; end?: Date };

/**
 * Wallet-first balances. A person's product credits (sales, commission, coproduction, affiliate) are split by the
 * platform that originated them (margin affiliate/coproduction included) and credits without
 * attribution stay in "unidentified". Each withdrawal is distributed over platforms as WITHDRAW_* logs, so a
 * bucket is that platform's share of the wallet. Adjustments and manual entries count in the bucket of their own platformTag;
 * untagged ones (and legacy withdrawals without a distribution) only change the person's wallet.
 */
export async function walletBalanceReport(
  db: Db,
  input: {
    /** Restrict to one person (client view); omitted lists everybody with balance except administrators. */
    onlyUserId?: string;
    search?: string;
    alphabetic: (value: Prisma.Sql) => Prisma.Sql;
    pagination: Page;
    range: Range;
  },
) {
  const { onlyUserId, search, pagination, range } = input;
  const source = Prisma.sql`FROM "Wallet" w JOIN "User" u ON u.id = w."userId"
    WHERE (w.balance <> 0 OR w."lockedBalance" <> 0)
    ${onlyUserId ? Prisma.sql`AND u.id = ${onlyUserId}` : Prisma.sql`AND u.role <> 'ADMIN'`}
    ${search ? Prisma.sql`AND strpos(${input.alphabetic(Prisma.sql`u.name || ' ' || u.email`)}, ${input.alphabetic(Prisma.sql`${search}::text`)}) > 0` : Prisma.empty}`;
  const [users, counts] = await Promise.all([
    db.$queryRaw<
      {
        id: string;
        name: string;
        email: string;
        balance: Prisma.Decimal;
        locked: Prisma.Decimal;
      }[]
    >(Prisma.sql`SELECT u.id, u.name, u.email, w.balance, w."lockedBalance" AS locked ${source}
      ORDER BY ${input.alphabetic(Prisma.sql`u.name`)} ASC, u.id ASC LIMIT ${pagination.pageSize} OFFSET ${pagination.skip}`),
    db.$queryRaw<{ total: bigint }[]>(
      Prisma.sql`SELECT count(*) AS total ${source}`,
    ),
  ]);
  const total = Number(counts[0].total);
  if (!users.length)
    return {
      unit: 'cents' as const,
      data: [] as WalletPerson[],
      total,
      page: pagination.page,
      pageSize: pagination.pageSize,
    };
  const data = await walletPeople(db, users, range);
  return {
    unit: 'cents' as const,
    data,
    total,
    page: pagination.page,
    pageSize: pagination.pageSize,
  };
}

type WalletUserRow = {
  id: string;
  name: string;
  email: string;
  balance: Prisma.Decimal;
  locked: Prisma.Decimal;
};

/**
 * Per-person buckets for `users`, read from the same SQL as the platform view (`bucketsCte`), so there is a single
 * attribution rule. Also returns each person's all-time totals and the withdrawals requested in the period.
 */
async function walletPeople(
  db: Db,
  users: WalletUserRow[],
  range: Range,
): Promise<WalletPerson[]> {
  if (!users.length) return [];
  const rows = await db.$queryRaw<
    (Partial<BucketRow> & {
      uid: string;
      product: Prisma.Decimal;
      allWd: Prisma.Decimal;
      pendingWd: Prisma.Decimal;
      periodWd: Prisma.Decimal;
    })[]
  >(
    Prisma.sql`${bucketsCte(range, Prisma.sql`u.id IN (${Prisma.join(users.map((user) => user.id))})`)}
      SELECT t.uid, t.product, t.all_wd AS "allWd", t.pending_wd AS "pendingWd", t.period_wd AS "periodWd",
        b.key, b.balance, b.locked, b.received, b.withdrawn, b.pending_all AS "pendingAll",
        pn.name AS "platformName", pn."isActive" AS "isActive"
      FROM person_totals t LEFT JOIN buckets b ON b.uid = t.uid LEFT JOIN platform_names pn ON pn.key = b.key
      ORDER BY t.uid, b.balance DESC NULLS LAST, b.key`,
  );
  return users.map((user) => {
    const own = rows.filter((row) => row.uid === user.id);
    const totals = own[0];
    const available = new Prisma.Decimal(user.balance).minus(user.locked);
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      balanceCents: cents(user.balance),
      lockedCents: cents(user.locked),
      availableCents: cents(available),
      periodWithdrawnCents: cents(totals?.periodWd),
      totals: {
        availableCents: cents(available),
        receivedCents: cents(totals?.product),
        withdrawnCents: cents(totals?.allWd),
        pendingWithdrawalsCents: cents(totals?.pendingWd),
      },
      platforms: own.flatMap((row) =>
        row.key ? [toBucket(row as BucketRow)] : [],
      ),
    };
  });
}

/**
 * Totals of every listed wallet (same population as the list), never filtered by search. The available balance and
 * pending withdrawals are current; received (Faturado) and withdrawn (Saque) follow the period when one is given.
 */
export async function walletBalanceTotals(
  db: Db,
  onlyUserId?: string,
  range: Range = {},
) {
  const inPeriod = (column: string) =>
    Prisma.sql`${Prisma.raw(column)} >= ${range.start ?? new Date(0)} AND ${Prisma.raw(column)} < ${range.end ?? new Date('9999-01-01')}`;
  const scope = Prisma.sql`SELECT w."userId" FROM "Wallet" w JOIN "User" u ON u.id = w."userId"
    WHERE (w.balance <> 0 OR w."lockedBalance" <> 0)
    ${onlyUserId ? Prisma.sql`AND u.id = ${onlyUserId}` : Prisma.sql`AND u.role <> 'ADMIN'`}`;
  const [wallets, received, withdrawals] = await Promise.all([
    db.$queryRaw<{ available: Prisma.Decimal }[]>(
      Prisma.sql`SELECT coalesce(sum(balance - "lockedBalance"), 0) AS available FROM "Wallet" WHERE "userId" IN (${scope})`,
    ),
    db.$queryRaw<{ received: Prisma.Decimal }[]>(
      Prisma.sql`SELECT coalesce(sum("balanceDelta"), 0) AS received FROM "BalanceLog" bl
        WHERE "userId" IN (${scope}) AND NOT ${ownMovementSql} AND ${inPeriod('bl."createdAt"')}`,
    ),
    db.$queryRaw<{ withdrawn: Prisma.Decimal; pending: Prisma.Decimal }[]>(
      Prisma.sql`SELECT coalesce(sum("grossAmount") FILTER (WHERE status IN ('APPROVED', 'COMPLETED') AND ${inPeriod('"createdAt"')}), 0) AS withdrawn,
        coalesce(sum("grossAmount") FILTER (WHERE status = 'PENDING'), 0) AS pending
        FROM "WithdrawRequest" WHERE "userId" IN (${scope})`,
    ),
  ]);
  return {
    unit: 'cents' as const,
    availableCents: cents(wallets[0].available),
    receivedCents: cents(received[0].received),
    withdrawnCents: cents(withdrawals[0].withdrawn),
    pendingWithdrawalsCents: cents(withdrawals[0].pending),
  };
}

export type PlatformBalance = WalletBucket & { usersCount: number };

type BucketRow = {
  key: string;
  balance: Prisma.Decimal;
  locked: Prisma.Decimal;
  received: Prisma.Decimal;
  withdrawn: Prisma.Decimal;
  pendingAll: Prisma.Decimal;
  platformName: string | null;
  isActive: boolean | null;
};

/**
 * Per (user, platform) buckets computed entirely in SQL; the single place where the attribution rules live
 * (the per-user and the per-platform views both read it): product credits by the log's own tag, SimIntPay
 * margin and policy contexts in the SimIntPay pseudo-platform, unattributed credits in "Outros". Withdrawals are
 * ledger movements distributed per platform (WITHDRAW_* logs); other untagged movements are in no bucket.
 */
function bucketsCte(range: Range, usersWhere: Prisma.Sql) {
  const inPeriod = (column: string) =>
    Prisma.sql`${Prisma.raw(column)} >= ${range.start ?? new Date(0)} AND ${Prisma.raw(column)} < ${range.end ?? new Date('9999-01-01')}`;
  const ledgerKey = ledgerKeyOf();
  return Prisma.sql`WITH users AS (
      SELECT w."userId" AS id, w.balance, w."lockedBalance" AS locked
      FROM "Wallet" w JOIN "User" u ON u.id = w."userId"
      WHERE ${usersWhere}
    ), cr AS (
      SELECT bl."userId" AS uid, ${ledgerKey} AS key,
        sum(bl."balanceDelta") AS balance,
        coalesce(sum(bl."balanceDelta") FILTER (WHERE NOT ${ownMovementSql}), 0) AS product,
        coalesce(sum(bl."lockedDelta") FILTER (WHERE NOT ${ownMovementSql} OR ${withdrawalMovementSql}), 0) AS locked,
        coalesce(sum(bl."balanceDelta") FILTER (WHERE NOT ${ownMovementSql} AND ${inPeriod('bl."createdAt"')}), 0) AS period,
        coalesce(-sum(bl."balanceDelta") FILTER (WHERE bl.action = 'WITHDRAW_APPROVED' AND ${inPeriod('bl."createdAt"')}), 0) AS withdrawn,
        coalesce(sum(bl."lockedDelta") FILTER (WHERE ${withdrawalMovementSql}), 0) AS pending_all
      FROM "BalanceLog" bl
      WHERE bl."userId" IN (SELECT id FROM users) AND ${bucketedLogSql}
      GROUP BY 1, 2
    ), buckets AS (
      -- Ledger movements of the platform (credits and its share of every withdrawal): its share of the wallet.
      -- Logs without a platform stay in "Outros" (the sentinel key) only when attributed to it explicitly.
      SELECT uid, coalesce(key, ${NONE}) AS key,
        sum(balance) AS balance, sum(locked) AS locked, sum(received) AS received,
        sum(withdrawn) AS withdrawn, sum(pending_all) AS pending_all
      FROM (
        SELECT uid, key, balance, locked, period AS received, withdrawn, pending_all FROM cr
      ) m
      GROUP BY 1, 2
      HAVING sum(balance) <> 0 OR sum(locked) <> 0 OR sum(received) <> 0 OR sum(withdrawn) <> 0 OR sum(pending_all) <> 0
    ), wr AS (
      SELECT "userId" AS uid,
        coalesce(sum("grossAmount") FILTER (WHERE status = 'PENDING'), 0) AS pending_wd,
        coalesce(sum("grossAmount") FILTER (WHERE status IN ('APPROVED', 'COMPLETED')), 0) AS all_wd,
        coalesce(sum("grossAmount") FILTER (WHERE status IN ('APPROVED', 'COMPLETED') AND ${inPeriod('"createdAt"')}), 0) AS period_wd
      FROM "WithdrawRequest" WHERE "userId" IN (SELECT id FROM users)
      GROUP BY 1
    ), person_totals AS (
      SELECT u.id AS uid, coalesce((SELECT sum(c.product) FROM cr c WHERE c.uid = u.id), 0) AS product,
        coalesce(wr.all_wd, 0) AS all_wd, coalesce(wr.pending_wd, 0) AS pending_wd, coalesce(wr.period_wd, 0) AS period_wd
      FROM users u LEFT JOIN wr ON wr.uid = u.id
    ), platform_names AS (
      SELECT DISTINCT ON (key) key, name, "isActive" FROM (
        SELECT ${keySql(Prisma.sql`tag`)} AS key, name, "isActive" FROM "Platform") p
      WHERE key IS NOT NULL ORDER BY key, "isActive" DESC
    )`;
}

/** Population of the platform view: every wallet with balance except administrators. */
const PLATFORM_VIEW_USERS = Prisma.sql`(w.balance <> 0 OR w."lockedBalance" <> 0) AND u.role <> 'ADMIN'`;

const toBucket = (row: BucketRow): WalletBucket => {
  const kind: WalletBucketKind =
    row.key === NONE
      ? 'unidentified'
      : row.key === SIMINTPAY
        ? 'simintpay'
        : 'platform';
  return {
    key: row.key,
    kind,
    tag: kind === 'platform' ? row.key : null,
    name:
      kind === 'unidentified'
        ? 'Outros'
        : kind === 'simintpay'
          ? 'SimIntPay'
          : (row.platformName ?? row.key),
    isActive: kind === 'platform' ? (row.isActive ?? null) : null,
    balanceCents: cents(row.balance),
    lockedCents: cents(row.locked),
    availableCents: cents(new Prisma.Decimal(row.balance).minus(row.locked)),
    periodReceivedCents: cents(row.received),
    periodWithdrawnCents: cents(row.withdrawn),
    pendingWithdrawalsCents: cents(row.pendingAll),
  };
};

/**
 * Platform-first view, paginated in the database: the per-person buckets are summed per platform
 * (including the SimIntPay pseudo-platform and "Outros") with GROUP BY, searched, ordered and paged in SQL.
 */
export async function walletBalanceByPlatform(
  db: Db,
  input: {
    search?: string;
    alphabetic: (value: Prisma.Sql) => Prisma.Sql;
    pagination: Page;
    range: Range;
  },
) {
  const { search, pagination } = input;
  const label = Prisma.sql`(CASE b.key WHEN ${NONE} THEN 'Outros' WHEN ${SIMINTPAY} THEN 'SimIntPay' ELSE coalesce(pn.name, b.key) END)`;
  const rows = await db.$queryRaw<
    (BucketRow & { usersCount: bigint; total: bigint })[]
  >(
    Prisma.sql`${bucketsCte(input.range, PLATFORM_VIEW_USERS)}
      SELECT b.key, sum(b.balance) AS balance, sum(b.locked) AS locked, sum(b.received) AS received,
        sum(b.withdrawn) AS withdrawn, sum(b.pending_all) AS "pendingAll", count(*) AS "usersCount",
        max(pn.name) AS "platformName", bool_or(pn."isActive") AS "isActive", count(*) OVER () AS total
      FROM buckets b LEFT JOIN platform_names pn ON pn.key = b.key
      ${search ? Prisma.sql`WHERE strpos(${input.alphabetic(Prisma.sql`${label} || ' ' || b.key`)}, ${input.alphabetic(Prisma.sql`${search}::text`)}) > 0` : Prisma.empty}
      GROUP BY b.key, pn.name
      ORDER BY ${input.alphabetic(label)} ASC, b.key ASC
      LIMIT ${pagination.pageSize} OFFSET ${pagination.skip}`,
  );
  return {
    unit: 'cents' as const,
    data: rows.map((row): PlatformBalance => ({
      ...toBucket(row),
      usersCount: Number(row.usersCount),
    })),
    total: rows.length ? Number(rows[0].total) : 0,
    page: pagination.page,
    pageSize: pagination.pageSize,
  };
}

/** Users holding balance in one platform, paginated in the database. */
export async function walletBalanceUsersOfPlatform(
  db: Db,
  input: { key: string; pagination: Page; range: Range },
) {
  const { key, pagination } = input;
  const rows = await db.$queryRaw<
    (BucketRow & { id: string; name: string; email: string; total: bigint })[]
  >(
    Prisma.sql`${bucketsCte(input.range, PLATFORM_VIEW_USERS)}
      SELECT u.id, u.name, u.email, b.key, b.balance, b.locked, b.received, b.withdrawn,
        b.pending_all AS "pendingAll", pn.name AS "platformName", pn."isActive" AS "isActive",
        count(*) OVER () AS total
      FROM buckets b JOIN "User" u ON u.id = b.uid LEFT JOIN platform_names pn ON pn.key = b.key
      WHERE b.key = ${key}
      ORDER BY (b.balance - b.locked) DESC, u.name ASC, u.id ASC
      LIMIT ${pagination.pageSize} OFFSET ${pagination.skip}`,
  );
  return {
    unit: 'cents' as const,
    data: rows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      bucket: toBucket(row),
    })),
    total: rows.length ? Number(rows[0].total) : 0,
    page: pagination.page,
    pageSize: pagination.pageSize,
  };
}

/** Per-platform buckets of one person (same attribution as the balance report); empty without a wallet. */
export async function walletUserBuckets(db: Db, userId: string) {
  const wallet = await db.wallet.findUnique({ where: { userId } });
  if (!wallet) return [];
  const [person] = await walletPeople(
    db,
    [
      {
        id: userId,
        name: '',
        email: '',
        balance: wallet.balance,
        locked: wallet.lockedBalance,
      },
    ],
    {},
  );
  return person.platforms;
}

export { NONE as WALLET_UNIDENTIFIED_KEY };
