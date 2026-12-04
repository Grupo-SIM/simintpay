import type { PrismaClient } from '@prisma/client';
import { Logger } from '@nestjs/common';
import { getPlatformOwnerId } from '../module.registry';

const logger = new Logger('PlatformMachineRegistry');
const TTL_MS = 30_000;

/** serial -> platform tag (null: registered but unusable: available, retired or platform inactive). */
let registry = new Map<string, string | null>();
let prisma: PrismaClient | undefined;
let fetchedAt = 0;
let fetching: Promise<void> | undefined;

export function normalizeSerial(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase();
}

export async function initializePlatformMachineRegistry(
  client?: PrismaClient,
): Promise<void> {
  if (client) prisma = client;
  if (!prisma) throw new Error('Registro de maquinetas não inicializado');
  const rows = await prisma.platformMachine.findMany({
    select: {
      serial: true,
      status: true,
      platform: {
        select: {
          tag: true,
          isActive: true,
          owner: { select: { isActive: true, isPurged: true } },
        },
      },
    },
  });
  const next = new Map<string, string | null>();
  for (const row of rows) {
    const platform = row.platform;
    const usable =
      row.status === 'ASSIGNED' &&
      platform?.isActive &&
      platform.owner?.isActive &&
      !platform.owner.isPurged;
    next.set(normalizeSerial(row.serial), usable ? platform!.tag : null);
  }
  registry = next;
  fetchedAt = Date.now();
}

function refreshIfStale(): void {
  if (!prisma || Date.now() - fetchedAt <= TTL_MS || fetching) return;
  fetching = initializePlatformMachineRegistry()
    .catch((error: unknown) => {
      // Keep the last known assignment: a failed refresh must not unassign machines.
      logger.error(
        `Falha ao atualizar registro de maquinetas: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    })
    .finally(() => {
      fetching = undefined;
    });
}

export function invalidatePlatformMachineRegistry(): void {
  fetchedAt = 0;
}

/** Serial -> platform tag, from the registry table. */
function machineTags(): Map<string, string> {
  refreshIfStale();
  const result = new Map<string, string>();
  for (const [serial, tag] of registry) if (tag) result.set(serial, tag);
  return result;
}

export type MachineOwner = { tag: string; ownerUserId: string };

/** Single reader used by the DOM webhook and the sync: who receives sales of this serial. */
export function resolveMachineOwner(
  serial: string | null | undefined,
): MachineOwner | null {
  const normalized = normalizeSerial(serial);
  if (!normalized) return null;
  const tag = machineTags().get(normalized);
  const ownerUserId = tag ? getPlatformOwnerId(tag) : null;
  return tag && ownerUserId ? { tag, ownerUserId } : null;
}

/** Platform tag -> its serials (only platforms with an owner). */
export function machinePlatforms(): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const [serial, tag] of machineTags()) {
    if (!getPlatformOwnerId(tag)) continue;
    result.set(tag, [...(result.get(tag) ?? []), serial]);
  }
  return result;
}

/** Serials of one platform for its owner, from the registry table. */
export async function platformSerials(
  client: Pick<PrismaClient, 'platformMachine'>,
  platformId: string,
): Promise<Array<{ serial: string; assignedAt: Date | null }>> {
  return client.platformMachine.findMany({
    where: { platformId, status: 'ASSIGNED' },
    select: { serial: true, assignedAt: true },
    orderBy: { serial: 'asc' },
  });
}
