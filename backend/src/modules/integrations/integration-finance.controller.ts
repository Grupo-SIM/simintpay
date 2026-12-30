import { ProvisionDeliveryOwnerService } from './provision-delivery-owner.service';
import { ProvisionDeliveryOwnerDto } from './provision-delivery-owner.dto';
import {
  Body,
  Controller,
  Headers,
  Param,
  Put,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { IntegrationFinanceService } from './integration-finance.service';

@Controller(
  'internal/integrations/:integrationKey/merchants/:externalMerchantId',
)
export class IntegrationFinanceController {
  constructor(
    private readonly owners: ProvisionDeliveryOwnerService,
    private readonly finance: IntegrationFinanceService,
  ) {}

  private auth(token?: string) {
    this.finance.assertToken(token);
  }

  @Put('platform')
  async reservePlatform(
    @Param() params: { integrationKey: string; externalMerchantId: string },
    @Body() body: { legalName: string },
    @Headers('x-internal-token') token?: string,
  ) {
    this.auth(token);
    return this.owners.reservePlatform(
      params.integrationKey,
      params.externalMerchantId,
      body?.legalName,
    );
  }

  @Put('owner')
  @UsePipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  )
  async owner(
    @Param() params: { integrationKey: string; externalMerchantId: string },
    @Body() body: ProvisionDeliveryOwnerDto,
    @Headers('x-internal-token') token?: string,
  ) {
    this.auth(token);
    return this.owners.execute(
      params.integrationKey,
      params.externalMerchantId,
      body,
    );
  }
}
