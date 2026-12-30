import { expect, mock, test } from 'bun:test';
import { VoucherService } from '../../../application/use-cases/voucher/voucher.service';
import { PlatformVoucherCapabilitiesService } from '../platform-voucher-capabilities.service';

const context = {
  id: 'p',
  tag: 'PAGATG',
  ownerUserId: 'owner',
  acquirer: 'DOM' as const,
};
function fixture() {
  let row: any;
  const matches = (where: any) =>
    row &&
    Object.entries(where).every(([key, value]: any) =>
      key === 'allowedChannels'
        ? row.allowedChannels.includes(value.has)
        : row[key] === value,
    );
  const p: any = {
    user: { findMany: async () => [{ id: 'owner' }] },
    voucher: {
      findMany: async ({ where }: any) => (matches(where) ? [row] : []),
      findFirst: async ({ where }: any) => (matches(where) ? row : null),
      findUnique: async ({ where }: any) => (matches(where) ? row : null),
      create: mock(
        async ({ data }: any) =>
          (row = { id: 'voucher', usageCount: 0, isActive: true, ...data }),
      ),
      update: mock(async ({ data }: any) => (row = { ...row, ...data })),
      delete: mock(async () => {
        row = undefined;
      }),
    },
  };
  const vouchers = new VoucherService(p);
  const canonical = new PlatformVoucherCapabilitiesService(
    p,
    { resolve: async () => context } as any,
    { get: () => vouchers } as any,
  );
  const seed = async () =>
    canonical.create(context, {
      code: 'off',
      discountType: 'FIXED',
      discountAmountCents: 1234,
    });
  return { p, canonical, seed, row: () => row };
}

test('Pagatg voucher creation stores the discount in reais and answers in cents', async () => {
  const f = fixture();
  expect(await f.seed()).toMatchObject({
    id: 'voucher',
    code: 'OFF',
    discountAmountCents: 1234,
  });
  expect(Number(f.row().discountValue)).toBe(12.34);
  expect(f.row()).toMatchObject({
    code: 'OFF',
    discountType: 'FIXED',
    allowedChannels: ['PAGATG'],
  });
});
test('Pagatg voucher listing translates stored units', async () => {
  const f = fixture();
  await f.seed();
  expect((await f.canonical.list(context)).data[0]).toMatchObject({
    code: 'OFF',
    discountAmountCents: 1234,
  });
});
test('Pagatg voucher validation caps the discount at the order value', async () => {
  const f = fixture();
  await f.seed();
  expect(
    await f.canonical.validate(context, { code: 'OFF', amountCents: 10029 }),
  ).toMatchObject({
    valid: true,
    code: 'OFF',
    discountAmountCents: 1234,
    finalAmountCents: 8795,
  });
  expect(
    await f.canonical.validate(context, { code: 'OFF', amountCents: 500 }),
  ).toMatchObject({
    valid: true,
    discountAmountCents: 500,
    finalAmountCents: 0,
  });
});
test('Pagatg voucher update persists the decimal rate as a percentage', async () => {
  const f = fixture();
  await f.seed();
  const current = await f.canonical.update(context, 'voucher', {
    discountType: 'PERCENTAGE',
    discountRate: 0.15,
    isActive: false,
  });
  expect(f.row()).toMatchObject({
    discountType: 'PERCENTAGE',
    isActive: false,
  });
  expect(Number(f.row().discountValue)).toBe(15);
  expect(current).toMatchObject({ discountRate: 0.15, isActive: false });
  expect(current).not.toHaveProperty('discountValue');
});
test('Pagatg voucher deletion removes the owned voucher', async () => {
  const f = fixture();
  await f.seed();
  await f.canonical.delete(context, 'voucher');
  expect(f.p.voucher.delete).toHaveBeenCalledTimes(1);
  expect(f.row()).toBeUndefined();
});
test('canonical voucher update rejects foreign IDs, ambiguous units and identity overrides', async () => {
  const f = fixture();
  await f.seed();
  await expect(
    f.canonical.update(context, 'foreign', { isActive: false }),
  ).rejects.toThrow('Voucher não encontrado');
  for (const body of [
    { discountRate: 0.1 },
    { discountAmountCents: 1.2 },
    { discountType: 'PERCENTAGE' },
    { isActive: false, userId: 'foreign' },
  ]) {
    await expect(
      f.canonical.update(context, 'voucher', body as any),
    ).rejects.toThrow();
  }
  expect(f.p.voucher.update).not.toHaveBeenCalled();
});
