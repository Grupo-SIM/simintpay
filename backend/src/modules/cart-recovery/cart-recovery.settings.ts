export type CartRecoverySettingsValues = {
  enabled: boolean;
  autoContact: boolean;
  recoveryShareBps: number;
  step1Minutes: number;
  step2Minutes: number;
  step3Minutes: number;
  declinedStep1Minutes: number;
  windowStartHour: number;
  windowEndHour: number;
  minAmountCents: number;
  controlGroupPercent: number;
  couponEnabled: boolean;
  maxDiscountPercent: number;
};

export type CartRecoverySettingsOverride = Partial<CartRecoverySettingsValues>;

export const CART_RECOVERY_DEFAULTS: CartRecoverySettingsValues = {
  enabled: true,
  autoContact: true,
  recoveryShareBps: 5000,
  step1Minutes: 30,
  step2Minutes: 24 * 60,
  step3Minutes: 72 * 60,
  declinedStep1Minutes: 10,
  windowStartHour: 9,
  windowEndHour: 20,
  minAmountCents: 0,
  controlGroupPercent: 10,
  couponEnabled: false,
  maxDiscountPercent: 0,
};

export const CART_RECOVERY_SETTING_KEYS = Object.keys(
  CART_RECOVERY_DEFAULTS,
) as (keyof CartRecoverySettingsValues)[];

export type CartRecoveryScope = {
  userId?: string;
  platformTag?: string | null;
};

export type CartRecoveryResolved = {
  effective: CartRecoverySettingsValues;
  /** Scope key each effective value came from (`default` when no row set it). */
  sources: Record<keyof CartRecoverySettingsValues, string>;
};

export const SCOPE_DEFAULT = 'default';

export function normalizeTag(tag: string | null | undefined): string | null {
  const trimmed = tag?.trim().toUpperCase();
  return trimmed ? trimmed : null;
}

export function globalScopeKey(): string {
  return 'GLOBAL';
}

export function platformScopeKey(tag: string): string {
  return normalizeTag(tag)!;
}

export function userScopeKey(userId: string): string {
  return `USER:${userId}`;
}

export function userPlatformScopeKey(userId: string, tag: string): string {
  return `USER:${userId}:${normalizeTag(tag)}`;
}

/** Admin scopes, most specific first (without seller switches). */
export function adminScopeKeys(platformTag?: string | null): string[] {
  const tag = normalizeTag(platformTag);
  return tag ? [platformScopeKey(tag), globalScopeKey()] : [globalScopeKey()];
}

/** Most general to most specific; a more specific non-null value wins. */
export function settingsScopesFor(scope: CartRecoveryScope): string[] {
  const keys = [globalScopeKey()];
  const tag = normalizeTag(scope.platformTag);
  if (tag) keys.push(platformScopeKey(tag));
  if (scope.userId) {
    keys.push(userScopeKey(scope.userId));
    if (tag) keys.push(userPlatformScopeKey(scope.userId, tag));
  }
  return keys;
}

/** What the admin allows for a platform (platform override, then global, then default). */
export function adminEnabledFor(
  rows: ReadonlyMap<string, CartRecoverySettingsOverride>,
  platformTag?: string | null,
  fallback = CART_RECOVERY_DEFAULTS.enabled,
): { enabled: boolean; source: string } {
  for (const key of adminScopeKeys(platformTag)) {
    const enabled = rows.get(key)?.enabled;
    if (enabled != null) return { enabled, source: key };
  }
  return { enabled: fallback, source: SCOPE_DEFAULT };
}

/**
 * Seller switch: the platform-specific choice wins over the general one; no choice means enabled.
 * A seller can only turn recovery off, so enabling is always limited by `adminEnabledFor`.
 */
export function sellerEnabledFor(
  rows: ReadonlyMap<string, CartRecoverySettingsOverride>,
  userId: string | undefined,
  platformTag?: string | null,
): { enabled: boolean; source: string } {
  if (!userId) return { enabled: true, source: SCOPE_DEFAULT };
  const tag = normalizeTag(platformTag);
  const specificKey = tag ? userPlatformScopeKey(userId, tag) : null;
  const specific = specificKey ? rows.get(specificKey)?.enabled : undefined;
  if (specific != null)
    return { enabled: specific, source: specificKey ?? SCOPE_DEFAULT };
  const general = rows.get(userScopeKey(userId))?.enabled;
  if (general != null)
    return { enabled: general, source: userScopeKey(userId) };
  return { enabled: true, source: SCOPE_DEFAULT };
}

/**
 * Resolves the effective settings. A seller can only turn recovery off: an admin/platform `enabled=false`
 * always wins, while seller-level switches are applied inside that limit.
 */
export function resolveCartRecoverySettings(
  rows: ReadonlyMap<string, CartRecoverySettingsOverride>,
  scope: CartRecoveryScope,
  defaults: CartRecoverySettingsValues = CART_RECOVERY_DEFAULTS,
): CartRecoveryResolved {
  const effective = { ...defaults };
  const sources = Object.fromEntries(
    CART_RECOVERY_SETTING_KEYS.map((key) => [key, SCOPE_DEFAULT]),
  ) as Record<keyof CartRecoverySettingsValues, string>;

  for (const key of settingsScopesFor(scope)) {
    const row = rows.get(key);
    if (!row) continue;
    for (const field of CART_RECOVERY_SETTING_KEYS) {
      const value = row[field];
      if (value === undefined || value === null) continue;
      (effective as Record<string, unknown>)[field] = value;
      sources[field] = key;
    }
  }

  const admin = adminEnabledFor(rows, scope.platformTag, defaults.enabled);
  const seller = sellerEnabledFor(rows, scope.userId, scope.platformTag);
  effective.enabled = admin.enabled && seller.enabled;
  sources.enabled = admin.enabled ? seller.source : admin.source;

  return { effective, sources };
}
