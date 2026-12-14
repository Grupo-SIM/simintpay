import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { CurrentUser } from '../../infrastructure/security/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../infrastructure/security/guards/jwt-auth.guard';
import type { JwtPayload } from '../../infrastructure/security/strategies/jwt.strategy';
import {
  MAX_FULFILLMENT_FILE_BYTES,
  MAX_FULFILLMENT_FILES,
  MAX_FULFILLMENT_IMAGE_BYTES,
} from './offer-fulfillment';
import { OFFER_IMAGE_MIMES } from './offer-assets.service';
import type { OfferActor } from './offer.service';
import {
  CreateProductDto,
  ListProductsQueryDto,
  UpdateProductDto,
} from './product.dto';
import { ProductService } from './product.service';

const actorOf = (user: JwtPayload | undefined): OfferActor => ({
  id: user?.sub ?? '',
  role: user?.role ?? 'USER',
});

/** Produtos entregáveis do titular, vendidos por ofertas e funis. */
@Controller('produtos')
@ApiTags('Produtos')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class ProductController {
  constructor(private readonly products: ProductService) {}

  @Get()
  @ApiOperation({ summary: 'Listar produtos do titular' })
  list(
    @CurrentUser() user: JwtPayload | undefined,
    @Query() query: ListProductsQueryDto,
  ) {
    return this.products.list(actorOf(user), query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalhar produto' })
  get(@CurrentUser() user: JwtPayload | undefined, @Param('id') id: string) {
    return this.products.get(actorOf(user), id);
  }

  @Post()
  @ApiOperation({ summary: 'Criar produto' })
  create(
    @CurrentUser() user: JwtPayload | undefined,
    @Body() dto: CreateProductDto,
  ) {
    return this.products.create(actorOf(user), dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Editar produto' })
  update(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('id') id: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.products.update(actorOf(user), id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Desativar produto' })
  deactivate(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('id') id: string,
  ) {
    return this.products.deactivate(actorOf(user), id);
  }

  @Get(':id/arquivos')
  @ApiOperation({ summary: 'Listar arquivos de entrega do produto' })
  listFiles(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('id') id: string,
  ) {
    return this.products.listFiles(actorOf(user), id);
  }

  @Post(':id/arquivos')
  @ApiOperation({ summary: 'Enviar PDFs entregues ao comprador do produto' })
  @UseInterceptors(
    FilesInterceptor('files', MAX_FULFILLMENT_FILES, {
      storage: memoryStorage(),
      limits: { fileSize: MAX_FULFILLMENT_FILE_BYTES },
      fileFilter: (_req, file, cb) =>
        file.mimetype === 'application/pdf'
          ? cb(null, true)
          : cb(
              new BadRequestException('Apenas arquivos PDF são permitidos'),
              false,
            ),
    }),
  )
  upload(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('id') id: string,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    return this.products.uploadFiles(actorOf(user), id, files);
  }

  @Delete(':id/arquivos/:fileId')
  @ApiOperation({ summary: 'Remover arquivo de entrega do produto' })
  removeFile(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('id') id: string,
    @Param('fileId') fileId: string,
  ) {
    return this.products.deleteFile(actorOf(user), id, fileId);
  }

  @Post(':id/imagem')
  @ApiOperation({ summary: 'Enviar a imagem do produto' })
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
  setImage(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.products.setImage(actorOf(user), id, file);
  }

  @Delete(':id/imagem')
  @ApiOperation({ summary: 'Remover a imagem do produto' })
  removeImage(
    @CurrentUser() user: JwtPayload | undefined,
    @Param('id') id: string,
  ) {
    return this.products.removeImage(actorOf(user), id);
  }
}

/** Imagem pública de um produto vendido por uma oferta ativa (bucket privado). */
@Controller('ofertas')
@ApiTags('Ofertas')
export class ProductPublicController {
  constructor(private readonly products: ProductService) {}

  @Get('public/:code/produtos/:productId/imagem')
  @ApiOperation({ summary: 'Imagem de um produto da oferta' })
  async image(
    @Param('code') code: string,
    @Param('productId') productId: string,
    @Res() res: Response,
  ) {
    const image = await this.products.publicImage(code, productId);
    if (image.kind === 'redirect') return res.redirect(image.url);
    res.setHeader('Content-Type', image.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(image.buffer);
  }
}
