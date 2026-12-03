import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../infrastructure/security/guards/jwt-auth.guard';
import { CurrentUser } from '../../infrastructure/security/decorators/current-user.decorator';
import type { JwtPayload } from '../../infrastructure/security/strategies/jwt.strategy';
import {
  CreateTransferDto,
  ResolveTransferRecipientQueryDto,
} from '../../application/dtos/transfer/create-transfer.dto';
import { CreateTransferUseCase } from '../../application/use-cases/transfer/create-transfer.use-case';
import { ResolveTransferRecipientUseCase } from '../../application/use-cases/transfer/resolve-transfer-recipient.use-case';

@Controller('transferencias')
@UseGuards(JwtAuthGuard)
@ApiTags('Transferências')
@ApiBearerAuth()
export class TransferController {
  constructor(
    private readonly createTransfer: CreateTransferUseCase,
    private readonly resolveRecipient: ResolveTransferRecipientUseCase,
  ) {}

  @Get('destinatario')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiOperation({ summary: 'Confirmar destinatário por e-mail, CPF ou CNPJ' })
  @ApiResponse({
    status: 200,
    schema: { example: { data: { nome: 'Maria S****' } } },
  })
  @ApiResponse({
    status: 404,
    schema: {
      example: { statusCode: 404, message: 'Conta de destino não encontrada' },
    },
  })
  async destinatario(
    @CurrentUser() user: JwtPayload | undefined,
    @Query() query: ResolveTransferRecipientQueryDto,
  ) {
    return this.resolveRecipient.execute(user?.sub ?? '', query.destinatario);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({
    summary: 'Transferir saldo para outra conta SimIntPay (sem taxa)',
  })
  @ApiBody({
    type: CreateTransferDto,
    examples: {
      default: { value: { destinatario: 'maria@example.com', valor: 50 } },
    },
  })
  @ApiResponse({
    status: 201,
    schema: {
      example: {
        data: {
          id: 'uuid',
          valor: 50,
          taxa: 0,
          destinatario: 'Maria Silva',
          saldoDisponivel: 100,
        },
        message: 'Transferência realizada com sucesso',
      },
    },
  })
  @ApiResponse({
    status: 404,
    schema: {
      example: { statusCode: 404, message: 'Conta de destino não encontrada' },
    },
  })
  @ApiResponse({
    status: 422,
    schema: { example: { statusCode: 422, message: 'Saldo insuficiente' } },
  })
  async create(
    @CurrentUser() user: JwtPayload | undefined,
    @Body() dto: CreateTransferDto,
  ) {
    return this.createTransfer.execute(user?.sub ?? '', dto);
  }
}
