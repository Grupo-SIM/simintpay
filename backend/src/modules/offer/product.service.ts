import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Product } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { assertClientCanCreate } from '../../application/helpers/client-rules.helper';
import { Inject } from '@nestjs/common';
import { USER_REPOSITORY } from '../../core/repositories/user.repository.interface';
import type { IUserRepository } from '../../core/repositories/user.repository.interface';
import {
  MAX_FULFILLMENT_FILES,
  unsafeUrlReason,
  type FulfillmentFile,
} from './offer-fulfillment';
import { mirrorOfferFulfillment, readProductFiles } from './offer-products';
import type {
  CreateProductDto,
  ListProductsQueryDto,
  UpdateProductDto,
} from './product.dto';
import { OFFER_IMAGE_MIMES } from './offer-assets.service';
import type { OfferActor } from './offer.service';

export const productFileId = (f: Pick<FulfillmentFile, 'id' | 'fileUrl'>) =>
  f.id ?? createHash('sha1').update(f.fileUrl).digest('hex').slice(0, 16);

export type ProductFileView = {
  id: string;
  fileName: string;
  fileSize: number | null;
};

/** `name` é nulo quando a tag não tem plataforma cadastrada (ex.: SIMINTPAY). */
export type ProductPlatformView = { tag: string; name: string | null };

const viewOf = (f: FulfillmentFile): ProductFileView => ({
  id: productFileId(f),
  fileName: f.fileName,
  fileSize: f.fileSize ?? null,
});

/** Texto e URL de entrega, normalizados como em `Offer.fulfillment` (vazio vira null). */
function cleanDelivery(input: {
  emailBody?: string | null;
  redirectUrl?: string | null;
}) {
  const out: { emailBody?: string | null; redirectUrl?: string | null } = {};
  if (input.emailBody !== undefined)
    out.emailBody = input.emailBody?.trim() || null;
  if (input.redirectUrl !== undefined) {
    const url = input.redirectUrl?.trim() || null;
    const reason = url ? unsafeUrlReason(url) : null;
    if (reason) throw new BadRequestException(`redirectUrl: ${reason}`);
    out.redirectUrl = url;
  }
  return out;
}

/**
 * Produtos entregáveis do titular (arquivos, texto do e-mail, redirect e imagem). A venda é
 * feita pelos itens de uma oferta (`OfferProduct`) ou pelo funil (`OfferFunnelItem`), cada um
 * com preço próprio; o mesmo produto serve a várias ofertas e funis.
 */
@Injectable()
export class ProductService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    @Inject(USER_REPOSITORY) private readonly users: IUserRepository,
  ) {}

  async create(
    actor: OfferActor,
    dto: CreateProductDto,
    options: { id?: string } = {},
  ): Promise<Product> {
    const isAdmin = actor.role === 'ADMIN';
    if (!isAdmin && dto.ownerUserId && dto.ownerUserId !== actor.id)
      throw new ForbiddenException('Titular não autorizado');
    const ownerId = isAdmin ? (dto.ownerUserId ?? actor.id) : actor.id;
    const owner = await this.users.findById(ownerId);
    if (!owner) throw new BadRequestException('Titular não encontrado');
    assertClientCanCreate(owner);
    return this.prisma.product.create({
      data: {
        ...(options.id ? { id: options.id } : {}),
        ownerUserId: ownerId,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        amountCents: dto.amountCents,
        ...cleanDelivery(dto),
      },
    });
  }

  async update(
    actor: OfferActor,
    id: string,
    dto: UpdateProductDto,
  ): Promise<Product> {
    await this.owned(actor, id);
    const product = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.product.update({
        where: { id },
        data: {
          name: dto.name?.trim(),
          description:
            dto.description === undefined
              ? undefined
              : dto.description?.trim() || null,
          amountCents: dto.amountCents,
          isActive: dto.isActive,
          ...cleanDelivery(dto),
        },
      });
      await this.remirror(tx, id);
      return saved;
    });
    return product;
  }

  async get(actor: OfferActor, id: string) {
    const product = await this.owned(actor, id);
    return { ...product, files: readProductFiles(product.files).map(viewOf) };
  }

  async list(actor: OfferActor, query: ListProductsQueryDto = {}) {
    const isAdmin = actor.role === 'ADMIN';
    if (!isAdmin && query.ownerUserId && query.ownerUserId !== actor.id)
      throw new ForbiddenException('Titular não autorizado');
    const where: Prisma.ProductWhereInput = {
      ownerUserId: isAdmin ? query.ownerUserId : actor.id,
      ...(query.includeInactive ? {} : { isActive: true }),
      ...(query.search?.trim()
        ? { name: { contains: query.search.trim(), mode: 'insensitive' } }
        : {}),
    };
    const pageSize = query.pageSize ?? 50;
    const page = query.page ?? 1;
    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { _count: { select: { offers: true, funnelItems: true } } },
      }),
      this.prisma.product.count({ where }),
    ]);
    const platforms = await this.platformsOf(rows.map((p) => p.id));
    return {
      data: rows.map(({ files, _count, ...p }) => ({
        ...p,
        platforms: platforms.get(p.id) ?? [],
        fileCount: readProductFiles(files).length,
        offersCount: _count.offers,
        funnelCount: _count.funnelItems,
      })),
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  /** Plataformas das ofertas e funis que vendem cada produto; o produto não guarda plataforma própria. */
  private async platformsOf(productIds: string[]) {
    const byProduct = new Map<string, ProductPlatformView[]>();
    if (!productIds.length) return byProduct;
    const rows = await this.prisma.$queryRaw<
      (ProductPlatformView & { productId: string })[]
    >(Prisma.sql`
      SELECT used."productId", used.tag, min(platform.name) AS name
      FROM (
        SELECT link."productId", upper(offer."platformTag") AS tag
        FROM (
          SELECT "productId", "offerId" FROM "OfferProduct"
          WHERE "productId" IN (${Prisma.join(productIds)})
          UNION
          SELECT "productId", "offerId" FROM "OfferFunnelItem"
          WHERE "productId" IN (${Prisma.join(productIds)})
        ) link
        JOIN "Offer" offer ON offer.id = link."offerId"
        WHERE offer."platformTag" <> ''
        GROUP BY 1, 2
      ) used
      LEFT JOIN "Platform" platform ON upper(platform.tag) = used.tag
      GROUP BY 1, 2
      ORDER BY 1, 2
    `);
    for (const { productId, tag, name } of rows) {
      const list = byProduct.get(productId) ?? [];
      list.push({ tag, name });
      byProduct.set(productId, list);
    }
    return byProduct;
  }

  /** Produto em uso por alguma oferta ou funil só é desativado, nunca apagado. */
  async deactivate(actor: OfferActor, id: string): Promise<Product> {
    await this.owned(actor, id);
    return this.prisma.product.update({
      where: { id },
      data: { isActive: false },
    });
  }

  async listFiles(actor: OfferActor, id: string) {
    const product = await this.owned(actor, id);
    return { files: readProductFiles(product.files).map(viewOf) };
  }

  async uploadFiles(
    actor: OfferActor,
    id: string,
    files: Express.Multer.File[],
  ) {
    await this.owned(actor, id);
    if (!files?.length) return this.listFiles(actor, id);
    const uploaded: FulfillmentFile[] = [];
    try {
      for (const file of files)
        uploaded.push({
          id: crypto.randomUUID(),
          fileName: file.originalname,
          fileSize: file.size,
          fileUrl: await this.storage.uploadFile(file, 'offer-files'),
        });
      const saved = await this.mutate(id, (p) => {
        const current = readProductFiles(p.files);
        if (current.length + uploaded.length > MAX_FULFILLMENT_FILES)
          throw new BadRequestException(
            `Máximo de ${MAX_FULFILLMENT_FILES} arquivos por produto`,
          );
        return {
          files: [...current, ...uploaded] as unknown as Prisma.InputJsonValue,
        };
      });
      return { files: readProductFiles(saved.files).map(viewOf) };
    } catch (error) {
      await this.discard(uploaded.map((u) => u.fileUrl));
      throw error;
    }
  }

  async deleteFile(actor: OfferActor, id: string, fileId: string) {
    await this.owned(actor, id);
    let removed: FulfillmentFile | undefined;
    const saved = await this.mutate(id, (p) => {
      const current = readProductFiles(p.files);
      removed = current.find((x) => productFileId(x) === fileId);
      if (!removed) throw new NotFoundException('Arquivo não encontrado');
      return {
        files: current.filter(
          (x) => x !== removed,
        ) as unknown as Prisma.InputJsonValue,
      };
    });
    await this.discard([removed!.fileUrl]);
    return { files: readProductFiles(saved.files).map(viewOf) };
  }

  async setImage(actor: OfferActor, id: string, file: Express.Multer.File) {
    await this.owned(actor, id);
    if (!file) throw new BadRequestException('Envie uma imagem');
    if (!OFFER_IMAGE_MIMES.includes(file.mimetype))
      throw new BadRequestException('Use uma imagem PNG, JPG, WEBP ou GIF');
    const imageUrl = await this.storage.uploadFile(file, 'offer-images');
    let previous: string | null = null;
    try {
      await this.mutate(id, (p) => {
        previous = p.imageUrl ?? null;
        return { imageUrl };
      });
    } catch (error) {
      await this.discard([imageUrl]);
      throw error;
    }
    if (previous) await this.discard([previous]);
    return { hasImage: true };
  }

  async removeImage(actor: OfferActor, id: string) {
    await this.owned(actor, id);
    let previous: string | null = null;
    await this.mutate(id, (p) => {
      previous = p.imageUrl ?? null;
      return { imageUrl: null };
    });
    if (previous) await this.discard([previous]);
    return { hasImage: false };
  }

  /** Imagem pública (o bucket é privado): só produtos ativos de uma oferta ativa que o vende. */
  async publicImage(offerCode: string, productId: string) {
    const link = await this.prisma.product.findFirst({
      where: {
        id: productId,
        isActive: true,
        OR: [
          { offers: { some: { offer: { code: offerCode, isActive: true } } } },
          {
            funnelItems: {
              some: { offer: { code: offerCode, isActive: true } },
            },
          },
        ],
      },
      select: { imageUrl: true },
    });
    const url = link?.imageUrl;
    if (!url) throw new NotFoundException('Imagem não encontrada');
    if (!this.storage.tryExtractObjectKeyFromStoredUrl(url))
      return { kind: 'redirect', url: String(url) } as const;
    try {
      const { buffer, contentType } =
        await this.storage.getReceiptBufferByStoredUrl(url);
      if (!contentType.startsWith('image/')) throw new Error('NOT_IMAGE');
      return { kind: 'image', buffer, contentType } as const;
    } catch {
      throw new NotFoundException('Imagem não disponível');
    }
  }

  /** Leitura-alteração-gravação com a linha travada, para uploads simultâneos não se sobrescreverem. */
  private async mutate(
    id: string,
    change: (p: Product) => Prisma.ProductUpdateInput,
  ): Promise<Product> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "Product" WHERE id = ${id} FOR UPDATE`;
      const row = await tx.product.findUnique({ where: { id } });
      if (!row) throw new NotFoundException('Produto não encontrado');
      const saved = await tx.product.update({
        where: { id },
        data: change(row),
      });
      await this.remirror(tx, id);
      return saved;
    });
  }

  /** Atualiza o espelho legado (`Offer.fulfillment`) das ofertas que vendem este produto. */
  private async remirror(tx: Prisma.TransactionClient, productId: string) {
    const links = await tx.offerProduct.findMany({
      where: { productId },
      select: { offerId: true },
    });
    for (const { offerId } of links) await mirrorOfferFulfillment(tx, offerId);
  }

  private async discard(urls: string[]) {
    await Promise.allSettled(urls.map((u) => this.storage.deleteFile(u)));
  }

  private async owned(actor: OfferActor, id: string): Promise<Product> {
    const product = await this.prisma.product.findUnique({ where: { id } });
    if (
      !product ||
      (actor.role !== 'ADMIN' && product.ownerUserId !== actor.id)
    )
      throw new NotFoundException('Produto não encontrado');
    return product;
  }
}
