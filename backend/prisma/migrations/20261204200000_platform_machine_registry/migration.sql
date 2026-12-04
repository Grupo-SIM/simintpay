-- Central registry of card-machine serials per platform (sales attribution), with append-only history.
CREATE TYPE "PlatformMachineStatus" AS ENUM ('AVAILABLE', 'ASSIGNED', 'RETIRED');
CREATE TYPE "PlatformMachineEventType" AS ENUM ('CREATED', 'ASSIGNED', 'REASSIGNED', 'RELEASED', 'RETIRED', 'BACKFILL');

CREATE TABLE "PlatformMachine" (
    "id" TEXT NOT NULL,
    "serial" TEXT NOT NULL,
    "platformId" TEXT,
    "note" TEXT,
    "status" "PlatformMachineStatus" NOT NULL DEFAULT 'AVAILABLE',
    "assignedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformMachine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PlatformMachineEvent" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "type" "PlatformMachineEventType" NOT NULL,
    "fromPlatformId" TEXT,
    "toPlatformId" TEXT,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformMachineEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlatformMachine_serial_key" ON "PlatformMachine"("serial");
CREATE INDEX "PlatformMachine_platformId_status_idx" ON "PlatformMachine"("platformId", "status");
CREATE INDEX "PlatformMachine_status_idx" ON "PlatformMachine"("status");
CREATE INDEX "PlatformMachineEvent_machineId_createdAt_idx" ON "PlatformMachineEvent"("machineId", "createdAt");

ALTER TABLE "PlatformMachine" ADD CONSTRAINT "PlatformMachine_platformId_fkey" FOREIGN KEY ("platformId") REFERENCES "Platform"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PlatformMachineEvent" ADD CONSTRAINT "PlatformMachineEvent_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "PlatformMachine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
