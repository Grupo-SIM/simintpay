import {
  CART_RECOVERY_DEFAULTS,
  adminEnabledFor,
  platformScopeKey,
  resolveCartRecoverySettings,
  sellerEnabledFor,
  userPlatformScopeKey,
  userScopeKey,
  type CartRecoverySettingsOverride,
} from './cart-recovery.settings';

function rowsOf(
  entries: Record<string, CartRecoverySettingsOverride>,
): Map<string, CartRecoverySettingsOverride> {
  return new Map(Object.entries(entries));
}

describe('cart recovery settings resolution', () => {
  it('uses defaults when nothing is configured, enabled by default with 50% share', () => {
    const { effective, sources } = resolveCartRecoverySettings(rowsOf({}), {
      userId: 'seller',
      platformTag: 'sim',
    });
    expect(effective).toEqual(CART_RECOVERY_DEFAULTS);
    expect(effective.enabled).toBe(true);
    expect(effective.recoveryShareBps).toBe(5000);
    expect(sources.recoveryShareBps).toBe('default');
  });

  it('applies global then platform then user then user+platform overrides', () => {
    const rows = rowsOf({
      GLOBAL: { recoveryShareBps: 4000, step1Minutes: 20 },
      SIM: { recoveryShareBps: 3000 },
      [userScopeKey('seller')]: { step1Minutes: 15 },
      [userPlatformScopeKey('seller', 'SIM')]: { step2Minutes: 60 },
    });
    const { effective, sources } = resolveCartRecoverySettings(rows, {
      userId: 'seller',
      platformTag: 'sim',
    });
    expect(effective.recoveryShareBps).toBe(3000);
    expect(effective.step1Minutes).toBe(15);
    expect(effective.step2Minutes).toBe(60);
    expect(effective.step3Minutes).toBe(CART_RECOVERY_DEFAULTS.step3Minutes);
    expect(sources.recoveryShareBps).toBe(platformScopeKey('sim'));
    expect(sources.step1Minutes).toBe(userScopeKey('seller'));
  });

  it('null inherits instead of overriding', () => {
    const rows = rowsOf({
      GLOBAL: { recoveryShareBps: 4000 },
      SIM: { recoveryShareBps: null },
    });
    const { effective } = resolveCartRecoverySettings(rows, {
      userId: 'seller',
      platformTag: 'SIM',
    });
    expect(effective.recoveryShareBps).toBe(4000);
  });

  it('lets the seller disable globally or per platform', () => {
    const disabled = rowsOf({ [userScopeKey('seller')]: { enabled: false } });
    expect(
      resolveCartRecoverySettings(disabled, {
        userId: 'seller',
        platformTag: 'SIM',
      }).effective.enabled,
    ).toBe(false);
    expect(
      resolveCartRecoverySettings(disabled, { userId: 'seller' }).effective
        .enabled,
    ).toBe(false);
    expect(
      resolveCartRecoverySettings(rowsOf({}), { userId: 'other' }).effective
        .enabled,
    ).toBe(true);

    const platformOff = rowsOf({
      [userPlatformScopeKey('seller', 'SIM')]: { enabled: false },
    });
    expect(
      resolveCartRecoverySettings(platformOff, {
        userId: 'seller',
        platformTag: 'SIM',
      }).effective.enabled,
    ).toBe(false);
    expect(
      resolveCartRecoverySettings(platformOff, {
        userId: 'seller',
        platformTag: 'OUTRA',
      }).effective.enabled,
    ).toBe(true);
  });

  it('a seller-specific switch beats the seller general switch', () => {
    const rows = rowsOf({
      [userScopeKey('seller')]: { enabled: false },
      [userPlatformScopeKey('seller', 'SIM')]: { enabled: true },
    });
    expect(sellerEnabledFor(rows, 'seller', 'SIM').enabled).toBe(true);
    expect(sellerEnabledFor(rows, 'seller', 'OUTRA').enabled).toBe(false);
  });

  it('an admin disabled global or platform can never be re-enabled by the seller', () => {
    const adminGlobalOff = rowsOf({
      GLOBAL: { enabled: false },
      [userScopeKey('seller')]: { enabled: true },
    });
    expect(adminEnabledFor(adminGlobalOff, 'SIM')).toEqual({
      enabled: false,
      source: 'GLOBAL',
    });
    expect(
      resolveCartRecoverySettings(adminGlobalOff, {
        userId: 'seller',
        platformTag: 'SIM',
      }).effective.enabled,
    ).toBe(false);

    const adminPlatformOff = rowsOf({
      GLOBAL: { enabled: true },
      SIM: { enabled: false },
      [userPlatformScopeKey('seller', 'SIM')]: { enabled: true },
    });
    const resolved = resolveCartRecoverySettings(adminPlatformOff, {
      userId: 'seller',
      platformTag: 'SIM',
    });
    expect(resolved.effective.enabled).toBe(false);
    expect(resolved.sources.enabled).toBe('SIM');
  });
});
