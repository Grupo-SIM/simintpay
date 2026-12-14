import { expect, test } from 'bun:test';
import {
  acceptsPlatformSyncDescription,
  canSyncTransition,
} from './platform-sync.adapter';

for (const tag of [
  'ATLAS',
  'REVALIDA',
  'BOSQUE',
  'RENOVADA',
  'ZERO-GRAU',
  'CLIENT',
]) {
  test(`${tag}: explicit marker identifies platform independently of product name`, () => {
    for (const product of ['DOMAIN example.com', 'HOSTING VPS-10-1784846']) {
      expect(
        acceptsPlatformSyncDescription(`${product} [TENANT:${tag}]`, tag),
      ).toBe(true);
      expect(
        acceptsPlatformSyncDescription(
          `${product} [TENANT:${tag.replaceAll('-', '_').toLowerCase()}]`,
          tag,
        ),
      ).toBe(true);
      expect(
        acceptsPlatformSyncDescription(`atlas ${product} [TENANT:OTHER]`, tag),
      ).toBe(false);
      expect(
        acceptsPlatformSyncDescription(
          `${product} [TENANT:${tag}] [TENANT:OTHER]`,
          tag,
        ),
      ).toBe(false);
    }
  });
}

test('unmarked historical names retain legacy classification without guessing product ownership', () => {
  expect(acceptsPlatformSyncDescription('Atlas fatura antiga', 'ATLAS')).toBe(
    true,
  );
  expect(
    acceptsPlatformSyncDescription('Revalida plano antigo', 'REVALIDA'),
  ).toBe(true);
  expect(acceptsPlatformSyncDescription('DOMAIN example.com', 'ATLAS')).toBe(
    false,
  );
  expect(
    acceptsPlatformSyncDescription('HOSTING VPS-10-1784846', 'ATLAS'),
  ).toBe(false);
});

test('canSyncTransition lets mediation resolve and keeps terminal states closed', () => {
  for (const to of ['COMPLETED', 'REFUNDED', 'CHARGEBACK'] as const)
    expect(canSyncTransition('IN_MEDIATION', to)).toBe(true);
  for (const to of ['REFUNDED', 'CHARGEBACK', 'IN_MEDIATION'] as const)
    expect(canSyncTransition('COMPLETED', to)).toBe(true);
  expect(canSyncTransition('IN_MEDIATION', 'PENDING')).toBe(false);
  expect(canSyncTransition('REFUNDED', 'COMPLETED')).toBe(false);
});
