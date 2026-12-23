import {
  Controller,
  ForbiddenException,
  Get,
  Header,
  Query,
  Req,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { PlatformAuthGuard } from '../platform-core/platform-auth.guard';
import type { PlatformContext } from '../platform-core/platform-context.service';
import { affiliateNames, parseAffiliateCodes } from './affiliate-names';

type Request = {
  platformContext: PlatformContext;
  user?: { authMode?: string };
};

/** Server-to-server: the integrator (Rastrewin) resolves affiliate display names from their public codes. */
@Controller('platforms/:tag')
@ApiTags('Plataformas')
@UseGuards(PlatformAuthGuard)
export class PlatformAffiliatesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('affiliates')
  @SetMetadata('platform-operation', 'affiliates:read')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Nomes de exibição de afiliados pelo código' })
  async affiliates(@Req() req: Request, @Query('code') code?: unknown) {
    if (
      (req.user && req.user.authMode !== 'integration') ||
      req.platformContext.delivery
    )
      throw new ForbiddenException(
        'Afiliados exigem o token de integração da plataforma',
      );
    return {
      data: {
        affiliates: await affiliateNames(
          this.prisma,
          req.platformContext.id,
          parseAffiliateCodes(code),
        ),
      },
    };
  }
}
