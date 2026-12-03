import { Module } from '@nestjs/common';
import { CreateTransferUseCase } from '../application/use-cases/transfer/create-transfer.use-case';
import { ResolveTransferRecipientUseCase } from '../application/use-cases/transfer/resolve-transfer-recipient.use-case';
import { TransferController } from './controllers/transfer.controller';
import { AuthModule } from './auth.module';

@Module({
  imports: [AuthModule],
  controllers: [TransferController],
  providers: [CreateTransferUseCase, ResolveTransferRecipientUseCase],
})
export class TransferModule {}
