import { afterAll, beforeAll, expect, test } from 'bun:test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { ProcessDomWebhookUseCase } from '../src/application/use-cases/webhook/process-dom-webhook.use-case';
import { initializePlatformRegistryCache } from '../src/modules/module.registry';
import { initializePlatformIntegrationsCache } from '../src/modules/platform-integrations/platform-integrations.store';
import {
  initializePlatformMachineRegistry,
  machinePlatforms,
  platformSerials,
  resolveMachineOwner,
} from '../src/modules/platform-core/platform-machine-registry';
import { PlatformMachineService } from '../src/modules/platform-core/platform-machine.service';

const url = process.env.MACHINE_TEST_DATABASE_URL;
if (url && !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname))
  throw new Error('Machine registry tests require a local database');
const db = url
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) })
  : null;
afterAll(async () => {
  await db?.$disconnect();
});

const sfx = crypto.randomUUID().slice(0, 6).toUpperCase();
const serial = (name: string) => `${name}-${sfx}`;
let alpha: { id: string; tag: string; ownerUserId: string };
let beta: { id: string; tag: string; ownerUserId: string };
let inactive: { id: string; tag: string };
let service: PlatformMachineService;

beforeAll(async () => {
  if (!db) return;
  const user = (name: string, extra = {}) =>
    db.user.create({
      data: {
        email: `${name}-${sfx}@machine.local`,
        password: 'x',
        name,
        ...extra,
      },
    });
  const [o1, o2, o3] = await Promise.all([user('o1'), user('o2'), user('o3')]);
  const mk = (tag: string, owner: string, isActive = true) =>
    db.platform.create({
      data: { tag: `${tag}${sfx}`, name: tag, ownerUserId: owner, isActive },
    });
  const [a, b, c] = await Promise.all([
    mk('ALPHA', o1.id),
    mk('BETA', o2.id),
    mk('DEAD', o3.id, false),
  ]);
  alpha = { id: a.id, tag: a.tag, ownerUserId: o1.id };
  beta = { id: b.id, tag: b.tag, ownerUserId: o2.id };
  inactive = { id: c.id, tag: c.tag };
  service = new PlatformMachineService(db as never);
  await initializePlatformRegistryCache({
    platform: {
      findMany: async () => [
        { tag: alpha.tag, ownerUserId: alpha.ownerUserId },
        { tag: beta.tag, ownerUserId: beta.ownerUserId },
      ],
    },
  } as never);
  await initializePlatformMachineRegistry(db as never);
});

const events = async (id: string) =>
  (await service.events(id)).events.map((e) => e.type).reverse();

test.skipIf(!db)(
  'assign, reassign needs explicit flag, release and retire',
  async () => {
    const machine = await service.create({
      serial: ` ${serial('m1').toLowerCase()} `,
      note: 'lote 1',
    });
    expect(machine.serial).toBe(serial('M1'));
    expect(machine.status).toBe('AVAILABLE');
    await expect(
      service.create({ serial: serial('m1') }),
    ).rejects.toMatchObject({ status: 409 });
    expect(resolveMachineOwner(machine.serial)).toBeNull();

    const assigned = await service.assign(machine.id, {
      platformTag: alpha.tag.toLowerCase(),
    });
    expect(assigned).toMatchObject({
      status: 'ASSIGNED',
      platformId: alpha.id,
      version: 2,
    });
    expect(resolveMachineOwner(machine.serial)).toEqual({
      tag: alpha.tag,
      ownerUserId: alpha.ownerUserId,
    });
    expect(
      (await platformSerials(db as never, alpha.id, alpha.tag)).map(
        (s) => s.serial,
      ),
    ).toContain(machine.serial);
    expect(
      (await platformSerials(db as never, beta.id, beta.tag)).map(
        (s) => s.serial,
      ),
    ).not.toContain(machine.serial);

    await expect(
      service.assign(machine.id, { platformTag: alpha.tag }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.assign(machine.id, { platformTag: beta.tag }),
    ).rejects.toMatchObject({ status: 409 });
    const moved = await service.assign(machine.id, {
      platformTag: beta.tag,
      reassign: true,
    });
    expect(moved.platformId).toBe(beta.id);
    expect(resolveMachineOwner(machine.serial)?.tag).toBe(beta.tag);

    const released = await service.release(machine.id);
    expect(released).toMatchObject({ status: 'AVAILABLE', platformId: null });
    expect(resolveMachineOwner(machine.serial)).toBeNull();

    await service.assign(machine.id, { platformTag: alpha.tag });
    const retired = await service.retire(machine.id);
    expect(retired.status).toBe('RETIRED');
    await expect(
      service.assign(machine.id, { platformTag: alpha.tag }),
    ).rejects.toMatchObject({ status: 409 });
    expect(resolveMachineOwner(machine.serial)).toBeNull();
    expect(await events(machine.id)).toEqual([
      'CREATED',
      'ASSIGNED',
      'REASSIGNED',
      'RELEASED',
      'ASSIGNED',
      'RETIRED',
    ]);
  },
);

test.skipIf(!db)(
  'stale version and concurrent writers conflict with 409; inactive platform is refused',
  async () => {
    const machine = await service.create({ serial: serial('m2') });
    await expect(
      service.assign(machine.id, { platformTag: alpha.tag, version: 99 }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.assign(machine.id, { platformTag: inactive.tag }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.assign(machine.id, { platformTag: 'NOPE' }),
    ).rejects.toMatchObject({ status: 404 });
    const results = await Promise.allSettled([
      service.assign(machine.id, { platformTag: alpha.tag, version: 1 }),
      service.assign(machine.id, { platformTag: beta.tag, version: 1 }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')[0]).toMatchObject({
      reason: { status: 409 },
    });
    const rows = await db!.platformMachine.count({
      where: { serial: serial('M2') },
    });
    expect(rows).toBe(1);
  },
);

test.skipIf(!db)(
  'webhook resolves the serial through the registry; MACHINE_SERIALS is only a fallback',
  async () => {
    const legacy = serial('LEGACY');
    const released = serial('REL');
    await initializePlatformIntegrationsCache({
      platformIntegration: {
        findMany: async () => [
          {
            platform: { tag: beta.tag },
            key: 'MACHINE_SERIALS',
            url: ` ${legacy.toLowerCase()}, ${released} `,
          },
        ],
      },
    } as never);
    const reg = await service.create({ serial: serial('W1') });
    await service.assign(reg.id, { platformTag: alpha.tag });
    const rel = await service.create({ serial: released });
    await service.assign(rel.id, { platformTag: alpha.tag });
    await service.release(rel.id);

    const webhook = new ProcessDomWebhookUseCase(
      {} as never,
      {} as never,
      {} as never,
    );
    const detect = (value: string) =>
      (webhook as any).detectSerial({ serial_number: value });
    expect(detect(` ${serial('w1').toLowerCase()}`)).toBe(serial('W1'));
    expect(resolveMachineOwner(serial('W1'))?.tag).toBe(alpha.tag);
    // not in the table: deprecated MACHINE_SERIALS fallback still resolves
    expect(detect(legacy)).toBe(legacy.toUpperCase());
    expect(resolveMachineOwner(legacy)?.tag).toBe(beta.tag);
    expect(machinePlatforms().get(beta.tag)).toContain(legacy.toUpperCase());
    // present in the table (released): never falls back to the legacy key
    expect(detect(released)).toBeNull();
    expect(detect('UNKNOWN-SERIAL')).toBeNull();
  },
);

test.skipIf(!db)(
  'reassigning does not touch already synced transactions',
  async () => {
    const machine = await service.create({ serial: serial('m3') });
    await service.assign(machine.id, { platformTag: alpha.tag });
    const tx = await db!.transaction.create({
      data: {
        userId: alpha.ownerUserId,
        amount: 10,
        description: `Terminal: ${machine.serial}`,
      } as never,
    });
    await service.assign(machine.id, { platformTag: beta.tag, reassign: true });
    const after = await db!.transaction.findUniqueOrThrow({
      where: { id: tx.id },
    });
    expect(after.userId).toBe(alpha.ownerUserId);
  },
);
