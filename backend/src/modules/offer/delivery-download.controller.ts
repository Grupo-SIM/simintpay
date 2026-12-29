import { Controller, Get, NotFoundException, Param, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { readDeliveryDownloadToken } from './delivery-download';

/** Download dos arquivos comprados que foram entregues por link no e-mail. */
@Controller('ofertas/public/entregas')
@ApiTags('Ofertas')
export class DeliveryDownloadController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  @Get(':token')
  @ApiOperation({ summary: 'Baixar um arquivo comprado (link do e-mail)' })
  async download(@Param('token') token: string, @Res() res: Response) {
    const file = readDeliveryDownloadToken(token);
    if (!file) throw new NotFoundException('Arquivo não encontrado');
    const sale = await this.prisma.transaction.findUnique({
      where: { id: file.transactionId },
      select: { status: true },
    });
    // Venda estornada ou contestada perde o acesso.
    if (sale?.status !== 'COMPLETED')
      throw new NotFoundException('Arquivo não encontrado');
    const url = await this.storage.signedDownloadUrl(
      file.fileUrl,
      file.fileName,
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.redirect(url);
  }
}
