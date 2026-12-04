import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, PlatformMachineEventType } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import {
  initializePlatformMachineRegistry,
  normalizeSerial,
} from './platform-machine-registry';

const SERIAL_PATTERN = /^[A-Z0-9][A-Z0-9._-]{2,63}$/;
const MAX_NOTE = 500;

type Actor = { actorUserId?: string | null };
type Versioned = { version?: number };

export type MachineListQuery = {
  status?: string;
  platformTag?: string;
  search?: string;
  page?: number;
  limit?: number;
};

const machineInclude = {
  platform: { select: { id: true, tag: true, name: true } },
} satisfies Prisma.PlatformMachineInclude;

/** Admin-operated registry tying card-machine serials to platforms. Writes are serializable and audited. */
@Injectable()
export class PlatformMachineService {
  constructor(private readonly prisma: PrismaService) {}

  private async write<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      const result = await this.prisma.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
      // The reader caches for 30s; refresh now so the change applies immediately on this instance.
      await initializePlatformMachineRegistry().catch(() => undefined);
      return result;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === 'P2034' || error.code === 'P2002')
      )
        throw new ConflictException(
          'Conflito de concorrência ou serial já cadastrado; tente novamente',
        );
      throw error;
    }
  }

  private async load(tx: Prisma.TransactionClient, id: string) {
    const machine = await tx.platformMachine.findUnique({ where: { id } });
    if (!machine) throw new NotFoundException('Maquineta não encontrada');
    return machine;
  }

  /** Compare-and-set on `version`; a stale client or concurrent writer gets 409. */
  private async update(
    tx: Prisma.TransactionClient,
    machine: { id: string; version: number },
    expected: number | undefined,
    data: Prisma.PlatformMachineUncheckedUpdateManyInput,
  ) {
    if (expected !== undefined && expected !== machine.version)
      throw new ConflictException('Maquineta alterada por outra operação');
    const { count } = await tx.platformMachine.updateMany({
      where: { id: machine.id, version: machine.version },
      data: { ...data, version: { increment: 1 } },
    });
    if (count !== 1)
      throw new ConflictException('Maquineta alterada por outra operação');
    return tx.platformMachine.findUniqueOrThrow({
      where: { id: machine.id },
      include: machineInclude,
    });
  }

  private event(
    tx: Prisma.TransactionClient,
    machineId: string,
    type: PlatformMachineEventType,
    actor: Actor,
    data: {
      fromPlatformId?: string | null;
      toPlatformId?: string | null;
      metadata?: Prisma.InputJsonValue;
    } = {},
  ) {
    return tx.platformMachineEvent.create({
      data: {
        machineId,
        type,
        actorUserId: actor.actorUserId ?? null,
        fromPlatformId: data.fromPlatformId ?? null,
        toPlatformId: data.toPlatformId ?? null,
        metadata: data.metadata ?? {},
      },
    });
  }

  async create(input: { serial: string; note?: string } & Actor) {
    const serial = normalizeSerial(input.serial);
    if (!SERIAL_PATTERN.test(serial))
      throw new BadRequestException(
        'Serial inválido (3 a 64 caracteres: letras, números, ponto, hífen ou sublinhado)',
      );
    const note = input.note?.trim() || null;
    if (note && note.length > MAX_NOTE)
      throw new BadRequestException('Observação muito longa');
    return this.write(async (tx) => {
      if (await tx.platformMachine.findUnique({ where: { serial } }))
        throw new ConflictException('Serial já cadastrado');
      const machine = await tx.platformMachine.create({
        data: { serial, note },
        include: machineInclude,
      });
      await this.event(tx, machine.id, 'CREATED', input);
      return machine;
    });
  }

  /** Assigns to a platform; moving from another platform requires `reassign: true`. */
  async assign(
    id: string,
    input: { platformTag: string; reassign?: boolean } & Versioned & Actor,
  ) {
    return this.write(async (tx) => {
      const machine = await this.load(tx, id);
      if (machine.status === 'RETIRED')
        throw new ConflictException(
          'Maquineta aposentada não pode ser atribuída',
        );
      const platform = await tx.platform.findFirst({
        where: {
          tag: { equals: input.platformTag.trim(), mode: 'insensitive' },
        },
        include: { owner: { select: { isActive: true, isPurged: true } } },
      });
      if (!platform) throw new NotFoundException('Plataforma não encontrada');
      if (
        !platform.isActive ||
        !platform.owner.isActive ||
        platform.owner.isPurged
      )
        throw new ConflictException('Plataforma ou dono inativo');
      const current = machine.status === 'ASSIGNED' ? machine.platformId : null;
      if (current === platform.id)
        throw new ConflictException('Maquineta já atribuída a esta plataforma');
      if (current && !input.reassign)
        throw new ConflictException(
          'Maquineta já atribuída a outra plataforma; confirme a reatribuição',
        );
      const updated = await this.update(tx, machine, input.version, {
        status: 'ASSIGNED',
        platformId: platform.id,
        assignedAt: new Date(),
      });
      await this.event(
        tx,
        machine.id,
        current ? 'REASSIGNED' : 'ASSIGNED',
        input,
        {
          fromPlatformId: current,
          toPlatformId: platform.id,
        },
      );
      return updated;
    });
  }

  /** Back to stock: sales of the serial stop being attributed (no retroactive change). */
  async release(id: string, input: Versioned & Actor = {}) {
    return this.write(async (tx) => {
      const machine = await this.load(tx, id);
      if (machine.status !== 'ASSIGNED')
        throw new ConflictException('Maquineta não está atribuída');
      const updated = await this.update(tx, machine, input.version, {
        status: 'AVAILABLE',
        platformId: null,
        assignedAt: null,
      });
      await this.event(tx, machine.id, 'RELEASED', input, {
        fromPlatformId: machine.platformId,
      });
      return updated;
    });
  }

  async retire(id: string, input: Versioned & Actor = {}) {
    return this.write(async (tx) => {
      const machine = await this.load(tx, id);
      if (machine.status === 'RETIRED')
        throw new ConflictException('Maquineta já aposentada');
      const updated = await this.update(tx, machine, input.version, {
        status: 'RETIRED',
        platformId: null,
        assignedAt: null,
      });
      await this.event(tx, machine.id, 'RETIRED', input, {
        fromPlatformId:
          machine.status === 'ASSIGNED' ? machine.platformId : null,
      });
      return updated;
    });
  }

  async list(query: MachineListQuery) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.PlatformMachineWhereInput = {};
    if (query.status) {
      if (!['AVAILABLE', 'ASSIGNED', 'RETIRED'].includes(query.status))
        throw new BadRequestException('Status inválido');
      where.status = query.status as Prisma.PlatformMachineWhereInput['status'];
    }
    if (query.platformTag)
      where.platform = {
        tag: { equals: query.platformTag.trim(), mode: 'insensitive' },
      };
    const search = query.search?.trim();
    if (search)
      where.OR = [
        { serial: { contains: search, mode: 'insensitive' } },
        { note: { contains: search, mode: 'insensitive' } },
        { platform: { tag: { contains: search, mode: 'insensitive' } } },
      ];
    const [total, machines] = await Promise.all([
      this.prisma.platformMachine.count({ where }),
      this.prisma.platformMachine.findMany({
        where,
        include: machineInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      machines,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async events(id: string) {
    await this.load(this.prisma, id);
    return {
      events: await this.prisma.platformMachineEvent.findMany({
        where: { machineId: id },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
    };
  }
}
