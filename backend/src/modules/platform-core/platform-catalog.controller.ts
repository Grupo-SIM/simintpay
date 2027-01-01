import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Req,
  SetMetadata,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { ApiProperty, OmitType } from '@nestjs/swagger';
import { IsInt, IsString, Max, Min, ValidateIf } from 'class-validator';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import type { Offer } from '@prisma/client';
import { memoryStorage } from 'multer';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import {
  deliveryUploadOptions,
  withDeliveryUpload,
} from '../offer/delivery-upload';
import { OFFER_IMAGE_MIMES } from '../offer/offer-assets.service';
import {
  MAX_FULFILLMENT_FILES,
  MAX_FULFILLMENT_IMAGE_BYTES,
} from '../offer/offer-fulfillment';
import { CreateOfferDto, UpdateOfferDto } from '../offer/offer.dto';
import { OfferService, type OfferActor } from '../offer/offer.service';
import { CreateProductDto, UpdateProductDto } from '../offer/product.dto';
import { ProductService } from '../offer/product.service';
import { AffiliateService } from '../affiliate/affiliate.service';
import { PlatformAuthGuard } from './platform-auth.guard';
import type { PlatformContext } from './platform-context.service';
import { platformMerchant } from './platform-merchant-lookup';

/** Titular e plataforma vêm da rota e da credencial, nunca do corpo. */
class MerchantProductDto extends OmitType(CreateProductDto, [
  'ownerUserId',
] as const) {}
class MerchantOfferDto extends OmitType(CreateOfferDto, [
  'ownerUserId',
  'platformTag',
] as const) {}
class MerchantOfferUpdateDto extends OmitType(UpdateOfferDto, [
  'ownerUserId',
  'platformTag',
] as const) {}

class OfferAffiliationDto {
  @ApiProperty({ nullable: true, minimum: 1, maximum: 10000 })
  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  @Max(10000)
  percentageBps!: number | null;
}

class JoinOfferDto {
  /** Id externo do comerciante que divulga a oferta. */
  @ApiProperty()
  @IsString()
  merchantId!: string;
}

type Request = { platformContext: PlatformContext };
const Operation = (operation: 'catalog:read' | 'catalog:write') =>
  SetMetadata('platform-operation', operation);

/**
 * Catálogo de um comerciante da plataforma: produtos e ofertas cujo titular (quem recebe) é o
 * comerciante, vendidos sob a tag da plataforma. Usado por marketplaces como o EbookSim.
 */
@Controller('platforms/:tag/merchants/:externalMerchantId')
@UseGuards(PlatformAuthGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class PlatformCatalogController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly modules: ModuleRef,
  ) {}

  private get products() {
    return this.modules.get(ProductService, { strict: false });
  }
  private get offers() {
    return this.modules.get(OfferService, { strict: false });
  }

  private get affiliates() {
    return this.modules.get(AffiliateService, { strict: false });
  }

  private async actor(req: Request, merchantId: string): Promise<OfferActor> {
    const merchant = await platformMerchant(
      this.prisma,
      req.platformContext,
      merchantId,
    );
    return { id: merchant.userId, role: 'USER' };
  }

  /** Id estável por plataforma, comerciante e chave: repetir a criação devolve o mesmo registro. */
  private stableId(
    req: Request,
    merchantId: string,
    kind: 'product' | 'offer',
    key: string | undefined,
  ) {
    if (!key || key.length > 128)
      throw new BadRequestException('idempotency-key obrigatório');
    return createHash('sha256')
      .update(
        JSON.stringify([
          'platform-catalog',
          req.platformContext.id,
          merchantId,
          kind,
          key,
        ]),
      )
      .digest('hex');
  }

  /** Cria uma vez; a repetição (inclusive simultânea) lê o registro já criado. */
  private async once<T>(
    exists: () => Promise<unknown>,
    create: () => Promise<unknown>,
    read: () => Promise<T>,
  ): Promise<T> {
    if (!(await exists())) {
      try {
        await create();
      } catch (error) {
        if (!(await exists())) throw error;
      }
    }
    return read();
  }

  private async offerOf(req: Request, actor: OfferActor, id: string) {
    const offer = await this.offers.getDetail(actor, id);
    // A mesma conta pode ter ofertas pessoais ou de outra plataforma.
    if (offer.platformTag !== req.platformContext.tag)
      throw new NotFoundException('Oferta não encontrada');
    return offer;
  }

  private offerResponse<T extends Pick<Offer, 'code'>>(offer: T) {
    const base = process.env.SIMPAY_CHECKOUT_URL;
    if (!base) throw new BadRequestException('Checkout não configurado');
    const checkout = new URL(base);
    checkout.searchParams.set('oferta', offer.code);
    return { data: offer, checkoutUrl: checkout.href };
  }

  @Post('products')
  @Operation('catalog:write')
  async createProduct(
    @Req() req: Request,
    @Param('externalMerchantId') merchantId: string,
    @Headers('idempotency-key') key: string,
    @Body() body: MerchantProductDto,
  ) {
    const id = this.stableId(req, merchantId, 'product', key);
    const actor = await this.actor(req, merchantId);
    return {
      data: await this.once(
        () =>
          this.prisma.product.findUnique({
            where: { id },
            select: { id: true },
          }),
        () => this.products.create(actor, body, { id }),
        () => this.products.get(actor, id),
      ),
    };
  }

  @Get('products/:id')
  @Operation('catalog:read')
  async getProduct(
    @Req() req: Request,
    @Param('externalMerchantId') merchantId: string,
    @Param('id') id: string,
  ) {
    const actor = await this.actor(req, merchantId);
    return { data: await this.products.get(actor, id) };
  }

  @Patch('products/:id')
  @Operation('catalog:write')
  async updateProduct(
    @Req() req: Request,
    @Param('externalMerchantId') merchantId: string,
    @Param('id') id: string,
    @Body() body: UpdateProductDto,
  ) {
    const actor = await this.actor(req, merchantId);
    await this.products.update(actor, id, body);
    return { data: await this.products.get(actor, id) };
  }

  @Post('products/:id/files')
  @Operation('catalog:write')
  @UseInterceptors(
    FilesInterceptor('files', MAX_FULFILLMENT_FILES, deliveryUploadOptions),
  )
  uploadFiles(
    @Req() req: Request,
    @Param('externalMerchantId') merchantId: string,
    @Param('id') id: string,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    return withDeliveryUpload(files, async () => {
      if (!files?.length)
        throw new BadRequestException('Envie ao menos um arquivo');
      return this.products.uploadFiles(
        await this.actor(req, merchantId),
        id,
        files,
      );
    });
  }

  @Delete('products/:id/files/:fileId')
  @Operation('catalog:write')
  async removeFile(
    @Req() req: Request,
    @Param('externalMerchantId') merchantId: string,
    @Param('id') id: string,
    @Param('fileId') fileId: string,
  ) {
    const actor = await this.actor(req, merchantId);
    return this.products.deleteFile(actor, id, fileId);
  }

  @Post('products/:id/image')
  @Operation('catalog:write')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_FULFILLMENT_IMAGE_BYTES },
      fileFilter: (_req, file, cb) =>
        OFFER_IMAGE_MIMES.includes(file.mimetype)
          ? cb(null, true)
          : cb(
              new BadRequestException('Use uma imagem PNG, JPG, WEBP ou GIF'),
              false,
            ),
    }),
  )
  async setImage(
    @Req() req: Request,
    @Param('externalMerchantId') merchantId: string,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.products.setImage(await this.actor(req, merchantId), id, file);
  }

  @Post('offers')
  @Operation('catalog:write')
  async createOffer(
    @Req() req: Request,
    @Param('externalMerchantId') merchantId: string,
    @Headers('idempotency-key') key: string,
    @Body() body: MerchantOfferDto,
  ) {
    const id = this.stableId(req, merchantId, 'offer', key);
    const actor = await this.actor(req, merchantId);
    return this.offerResponse(
      await this.once(
        () =>
          this.prisma.offer.findUnique({ where: { id }, select: { id: true } }),
        () =>
          this.offers.create(actor, body, {
            id,
            merchantPlatformTag: req.platformContext.tag,
          }),
        () => this.offerOf(req, actor, id),
      ),
    );
  }

  @Get('offers/:id')
  @Operation('catalog:read')
  async getOffer(
    @Req() req: Request,
    @Param('externalMerchantId') merchantId: string,
    @Param('id') id: string,
  ) {
    const actor = await this.actor(req, merchantId);
    return this.offerResponse(await this.offerOf(req, actor, id));
  }

  @Patch('offers/:id')
  @Operation('catalog:write')
  async updateOffer(
    @Req() req: Request,
    @Param('externalMerchantId') merchantId: string,
    @Param('id') id: string,
    @Body() body: MerchantOfferUpdateDto,
  ) {
    const actor = await this.actor(req, merchantId);
    await this.offerOf(req, actor, id);
    await this.offers.update(actor, id, body);
    return this.offerResponse(await this.offerOf(req, actor, id));
  }

  /** Percentual padrão dos afiliados desta oferta; `null` a fecha para novos afiliados. */
  @Put('offers/:id/affiliation')
  @Operation('catalog:write')
  async setAffiliation(
    @Req() req: Request,
    @Param('externalMerchantId') merchantId: string,
    @Param('id') id: string,
    @Body() body: OfferAffiliationDto,
  ) {
    const actor = await this.actor(req, merchantId);
    await this.offerOf(req, actor, id);
    return {
      data: await this.affiliates.setOfferDefault(
        actor.id,
        id,
        body.percentageBps,
      ),
    };
  }

  /**
   * Outro comerciante da plataforma vira afiliado desta oferta, pelo percentual padrão dela;
   * repetir devolve o mesmo código.
   */
  @Post('offers/:id/affiliates')
  @Operation('catalog:write')
  async joinOffer(
    @Req() req: Request,
    @Param('externalMerchantId') merchantId: string,
    @Param('id') id: string,
    @Body() body: JoinOfferDto,
  ) {
    const [owner, affiliate] = await Promise.all([
      this.actor(req, merchantId),
      this.actor(req, body.merchantId),
    ]);
    await this.offerOf(req, owner, id);
    return {
      data: await this.affiliates.joinOffer(owner.id, id, affiliate.id),
    };
  }

  /** Ofertas de outros vendedores que este comerciante divulga, com o código dele em cada uma. */
  @Get('affiliations')
  @Operation('catalog:read')
  async affiliations(
    @Req() req: Request,
    @Param('externalMerchantId') merchantId: string,
  ) {
    const actor = await this.actor(req, merchantId);
    return {
      data: await this.affiliates.joinedOffers(
        req.platformContext.id,
        actor.id,
      ),
    };
  }
}
