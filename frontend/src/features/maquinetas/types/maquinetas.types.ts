export type MaquinetaTransacao = {
  id: string;
  domPaymentId: string | null;
  terminal: string;
  amount: number;
  netbalancemachine: number;
  status: string;
  paymentMethod: string;
  cardBrand: string | null;
  cardBin: string | null;
  installments: number;
  customerName: string | null;
  customerDocument: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  domTransactionId: string | null;
  statusDetails: string | null;
  createdAt: string;
};

export type ListMaquinetasResponse = {
  transactions: MaquinetaTransacao[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

export type SyncMaquinetasResponse = {
  synced: number;
  skipped: number;
  errors: number;
  totalAmount: number;
  message: string;
};

export type MachineStatus = 'AVAILABLE' | 'ASSIGNED' | 'RETIRED';

export type MachineEventType =
  'CREATED' | 'ASSIGNED' | 'REASSIGNED' | 'RELEASED' | 'RETIRED' | 'BACKFILL';

export type PlatformMachine = {
  id: string;
  serial: string;
  platformId: string | null;
  note: string | null;
  status: MachineStatus;
  assignedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  platform: { id: string; tag: string; name: string } | null;
};

export type ListPlatformMachinesResponse = {
  machines: PlatformMachine[];
  meta: { page: number; limit: number; total: number; totalPages: number };
};

export type ListPlatformMachinesParams = {
  page?: number;
  limit?: number;
  status?: string;
  platformTag?: string;
  search?: string;
};

export type PlatformMachineEvent = {
  id: string;
  machineId: string;
  actorUserId: string | null;
  type: MachineEventType;
  fromPlatformId: string | null;
  toPlatformId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
};

export type PlatformSerial = { serial: string; assignedAt: string | null };
