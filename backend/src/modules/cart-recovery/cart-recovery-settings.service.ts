import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import type {
  UpdateCartRecoveryChannelDto,
  UpdateCartRecoverySettingsDto,
  UpdateSellerRecoveryDto,
} from './cart-recovery.dto';
import {
  CART_RECOVERY_DEFAULTS,
  CART_RECOVERY_SETTING_KEYS,
  adminEnabledFor,
  globalScopeKey,
  normalizeTag,
  platformScopeKey,
  resolveCartRecoverySettings,
  sellerEnabledFor,
  userPlatformScopeKey,
  userScopeKey,
  type CartRecoverySettingsOverride,
  type CartRecoverySettingsValues,
} from './cart-recovery.settings';

type SettingsRow = {
  scopeKey: string;
} & CartRecoverySettingsOverride;

function toOverride(row: SettingsRow): CartRecoverySettingsOverride {
  const result: CartRecoverySettingsOverride = {};
  for (const key of CART_RECOVERY_SETTING_KEYS) {
    const value = row[key];
    if (value !== undefined && value !== null)
      (result as Record<string, unknown>)[key] = value;
  }
  return result;
}

@Injectable()
export class CartRecoverySettingsService {
  constructor(private readonly prisma: PrismaService) {}

  private async rows(keys: string[]): Promise<{
    entities: SettingsRow[];
    map: Map<string, CartRecoverySettingsOverride>;
  }> {
    const entities = (await this.prisma.cartRecoverySettings.findMany({
      where: { scopeKey: { in: keys } },
    })) as SettingsRow[];
    return {
      entities,
      map: new Map(entities.map((row) => [row.scopeKey, toOverride(row)])),
    };
  }

  private async adminRow(scope: string) {
    const tag = normalizeTag(scope);
    if (!tag) throw new BadRequestException('Escopo inválido');
    if (tag !== 'GLOBAL') {
      const platform = await this.prisma.platform.findUnique({
        where: { tag },
        select: { tag: true },
      });
      if (!platform) throw new NotFoundException('Plataforma não encontrada');
    }
    return tag === 'GLOBAL' ? globalScopeKey() : platformScopeKey(tag);
  }

  private assertTimeline(effective: CartRecoverySettingsValues) {
    if (!(
      effective.step1Minutes < effective.step2Minutes &&
      effective.step2Minutes < effective.step3Minutes
    ))
      throw new BadRequestException(
        'A régua precisa ter 1º contato antes do 2º, e o 2º antes do 3º',
      );
    if (effective.windowStartHour >= effective.windowEndHour)
      throw new BadRequestException(
        'O início da janela de envio precisa ser antes do fim',
      );
  }

  async getAdminSettings(scope: string) {
    const scopeKey = await this.adminRow(scope);
    const keys = [
      globalScopeKey(),
      ...(scopeKey === globalScopeKey() ? [] : [scopeKey]),
    ];
    const { entities, map } = await this.rows(keys);
    const resolved = resolveCartRecoverySettings(map, {
      platformTag: scopeKey === globalScopeKey() ? null : scopeKey,
    });
    const own = entities.find((row) => row.scopeKey === scopeKey);
    return {
      scope: scopeKey,
      effective: resolved.effective,
      sources: resolved.sources,
      overrides: own ? toOverride(own) : {},
      defaults: CART_RECOVERY_DEFAULTS,
    };
  }

  async updateAdminSettings(scope: string, dto: UpdateCartRecoverySettingsDto) {
    const scopeKey = await this.adminRow(scope);
    const keys = [
      globalScopeKey(),
      ...(scopeKey === globalScopeKey() ? [] : [scopeKey]),
    ];
    const { map } = await this.rows(keys);
    const incoming = { ...dto } as Record<string, unknown>;
    const changed = CART_RECOVERY_SETTING_KEYS.filter(
      (key) => incoming[key] !== undefined,
    );
    if (changed.length) {
      const currentRow = { ...(map.get(scopeKey) ?? {}) };
      const candidate: CartRecoverySettingsOverride = { ...currentRow };
      for (const key of changed) {
        const value = incoming[key];
        if (value === null) delete (candidate as Record<string, unknown>)[key];
        else (candidate as Record<string, unknown>)[key] = value;
      }
      const candidateRows = new Map(map);
      candidateRows.set(scopeKey, candidate);
      const preview = resolveCartRecoverySettings(candidateRows, {
        platformTag: scopeKey === globalScopeKey() ? null : scopeKey,
      });
      this.assertTimeline(preview.effective);
      await this.prisma.cartRecoverySettings.upsert({
        where: { scopeKey },
        create: {
          scopeKey,
          ...Object.fromEntries(
            changed.map((key) => [key, incoming[key] ?? null]),
          ),
        },
        update: Object.fromEntries(
          changed.map((key) => [key, incoming[key] ?? null]),
        ),
      });
    }
    return this.getAdminSettings(scope);
  }

  private async ownedPlatforms(userId: string) {
    const [owned, offerTags] = await Promise.all([
      this.prisma.platform.findMany({
        where: { ownerUserId: userId, isActive: true },
        select: { tag: true, name: true },
      }),
      this.prisma.offer.findMany({
        where: { ownerUserId: userId, platformTag: { not: null } },
        select: { platformTag: true },
        distinct: ['platformTag'],
      }),
    ]);
    const byTag = new Map<string, string>();
    for (const platform of owned) byTag.set(platform.tag, platform.name);
    for (const offer of offerTags) {
      const tag = normalizeTag(offer.platformTag);
      if (tag && !byTag.has(tag)) byTag.set(tag, tag);
    }
    return [...byTag.entries()].map(([tag, name]) => ({ tag, name }));
  }

  async getSellerSettings(userId: string) {
    const platforms = await this.ownedPlatforms(userId);
    const userKeys = [
      userScopeKey(userId),
      ...platforms.map((platform) =>
        userPlatformScopeKey(userId, platform.tag),
      ),
    ];
    const adminKeys = [
      globalScopeKey(),
      ...platforms.map((platform) => platformScopeKey(platform.tag)),
    ];
    const { map } = await this.rows([...new Set([...userKeys, ...adminKeys])]);
    const resolved = resolveCartRecoverySettings(map, { userId });
    const general = resolved.effective;
    const sellerGeneral = sellerEnabledFor(map, userId);
    return {
      effective: general,
      sources: resolved.sources,
      defaults: CART_RECOVERY_DEFAULTS,
      seller: {
        enabled: sellerGeneral.enabled,
        source: sellerGeneral.source,
        override: map.get(userScopeKey(userId))?.enabled ?? null,
      },
      platforms: platforms.map((platform) => {
        const admin = adminEnabledFor(map, platform.tag);
        const seller = sellerEnabledFor(map, userId, platform.tag);
        const resolvedPlatform = resolveCartRecoverySettings(map, {
          userId,
          platformTag: platform.tag,
        });
        return {
          tag: platform.tag,
          name: platform.name,
          adminEnabled: admin.enabled,
          adminSource: admin.source,
          sellerEnabled: seller.enabled,
          sellerSource: seller.source,
          sellerOverride:
            map.get(userPlatformScopeKey(userId, platform.tag))?.enabled ??
            null,
          effectiveEnabled: resolvedPlatform.effective.enabled,
          settings: resolvedPlatform.effective,
        };
      }),
    };
  }

  async updateSellerSettings(userId: string, dto: UpdateSellerRecoveryDto) {
    if (dto.enabled !== undefined) {
      const key = userScopeKey(userId);
      if (dto.enabled === null)
        await this.prisma.cartRecoverySettings.deleteMany({
          where: { scopeKey: key },
        });
      else
        await this.prisma.cartRecoverySettings.upsert({
          where: { scopeKey: key },
          create: {
            scopeKey: key,
            enabled: dto.enabled,
            updatedByUserId: userId,
          },
          update: { enabled: dto.enabled, updatedByUserId: userId },
        });
    }
    if (dto.platforms?.length) {
      const allowed = new Set(
        (await this.ownedPlatforms(userId)).map((platform) => platform.tag),
      );
      for (const entry of dto.platforms) {
        const tag = normalizeTag(entry.tag);
        if (!tag || !allowed.has(tag))
          throw new ForbiddenException(
            'Você só pode alterar plataformas com ofertas suas',
          );
        const key = userPlatformScopeKey(userId, tag);
        if (entry.enabled === null)
          await this.prisma.cartRecoverySettings.deleteMany({
            where: { scopeKey: key },
          });
        else if (entry.enabled !== undefined)
          await this.prisma.cartRecoverySettings.upsert({
            where: { scopeKey: key },
            create: {
              scopeKey: key,
              enabled: entry.enabled,
              updatedByUserId: userId,
            },
            update: { enabled: entry.enabled, updatedByUserId: userId },
          });
      }
    }
    return this.getSellerSettings(userId);
  }

  async getChannel() {
    const channel = await this.prisma.cartRecoveryChannel.findUnique({
      where: { id: 'default' },
    });
    if (!channel) return { configured: false, channel: null };
    const driver = process.env.WHATSAPP_DRIVER ?? null;
    const baseUrlConfigured = !!process.env.WAHA_BASE_URL;
    return {
      configured: channel.isActive,
      channel: {
        phoneNumber: channel.phoneNumber,
        session: channel.session,
        isActive: channel.isActive,
        updatedByUserId: channel.updatedByUserId,
        updatedAt: channel.updatedAt,
      },
      provider: { driver, baseUrlConfigured },
    };
  }

  async updateChannel(actorUserId: string, dto: UpdateCartRecoveryChannelDto) {
    const phoneNumber = dto.phoneNumber.trim();
    const data = {
      phoneNumber,
      session: dto.session?.trim() || 'default',
      isActive: dto.isActive ?? true,
      updatedByUserId: actorUserId,
    };
    await this.prisma.cartRecoveryChannel.upsert({
      where: { id: 'default' },
      create: { id: 'default', ...data },
      update: data,
    });
    return this.getChannel();
  }

  /** Resolves settings for a checkout/sale as the seller/platform pair of the cart. */
  async resolveFor(input: {
    sellerUserId: string;
    platformTag?: string | null;
  }) {
    const tag = normalizeTag(input.platformTag);
    const keys = [
      globalScopeKey(),
      ...(tag ? [platformScopeKey(tag)] : []),
      userScopeKey(input.sellerUserId),
      ...(tag ? [userPlatformScopeKey(input.sellerUserId, tag)] : []),
    ];
    const { map } = await this.rows(keys);
    return resolveCartRecoverySettings(map, {
      userId: input.sellerUserId,
      platformTag: tag,
    });
  }
}
