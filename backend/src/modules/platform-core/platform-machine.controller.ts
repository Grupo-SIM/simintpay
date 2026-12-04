import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../../infrastructure/security/decorators/current-user.decorator';
import { Roles } from '../../infrastructure/security/decorators/roles.decorator';
import { JwtAuthGuard } from '../../infrastructure/security/guards/jwt-auth.guard';
import { RolesGuard } from '../../infrastructure/security/guards/roles.guard';
import type { JwtPayload } from '../../infrastructure/security/strategies/jwt.strategy';
import {
  AssignPlatformMachineDto,
  CreatePlatformMachineDto,
  ListPlatformMachinesQueryDto,
  MachineVersionDto,
} from './platform-machine.dto';
import { PlatformMachineService } from './platform-machine.service';

/** Admin registry of card-machine serials and the platform each one belongs to. */
@Controller('admin/maquinetas/registro')
@ApiTags('Admin - Maquinetas')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.ADMIN)
@ApiBearerAuth()
export class PlatformMachineController {
  constructor(private readonly machines: PlatformMachineService) {}

  @Get()
  @ApiOperation({ summary: 'Lista paginada do registro de maquinetas' })
  list(@Query() query: ListPlatformMachinesQueryDto) {
    return this.machines.list(query);
  }

  @Post()
  @ApiOperation({ summary: 'Cadastra um serial (entra no estoque)' })
  create(
    @CurrentUser() user: JwtPayload,
    @Body() body: CreatePlatformMachineDto,
  ) {
    return this.machines.create({ ...body, actorUserId: user?.sub });
  }

  @Post(':id/atribuir')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Atribui (ou reatribui, com reassign) a uma plataforma',
  })
  assign(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() body: AssignPlatformMachineDto,
  ) {
    return this.machines.assign(id, { ...body, actorUserId: user?.sub });
  }

  @Post(':id/liberar')
  @HttpCode(200)
  @ApiOperation({ summary: 'Devolve ao estoque' })
  release(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() body: MachineVersionDto,
  ) {
    return this.machines.release(id, { ...body, actorUserId: user?.sub });
  }

  @Post(':id/aposentar')
  @HttpCode(200)
  @ApiOperation({ summary: 'Aposenta a maquineta (sem atribuição futura)' })
  retire(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() body: MachineVersionDto,
  ) {
    return this.machines.retire(id, { ...body, actorUserId: user?.sub });
  }

  @Get(':id/eventos')
  @ApiOperation({ summary: 'Histórico append-only da maquineta' })
  events(@Param('id') id: string) {
    return this.machines.events(id);
  }
}
