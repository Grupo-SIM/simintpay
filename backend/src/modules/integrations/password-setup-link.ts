import { BadRequestException } from '@nestjs/common';
import type { JwtService } from '@nestjs/jwt';
import { buildResetTokenSecret } from '../../application/use-cases/auth/forgot-password.use-case';
import type { EmailService } from '../../infrastructure/email/email.service';

/** Fails before any account is created when the link could not be signed afterwards. */
export function assertPasswordSetupAvailable() {
  if (!process.env.JWT_SECRET)
    throw new BadRequestException(
      'JWT_SECRET não configurado para definição de senha',
    );
}

/**
 * Sends the one-hour password definition link of an account created without password.
 * Call it only after the account transaction committed so a failed delivery can be retried
 * without duplicating the account.
 */
export async function sendPasswordSetupLink(
  deps: { jwt: JwtService; email: EmailService },
  user: { id: string; name: string; email: string; password: string },
) {
  assertPasswordSetupAvailable();
  const token = await deps.jwt.signAsync(
    { sub: user.id, type: 'pwreset' },
    { secret: buildResetTokenSecret(user.password), expiresIn: '1h' },
  );
  const base = (
    process.env.APP_URL ??
    process.env.FRONTEND_URL ??
    'https://www.simintpay.com'
  ).replace(/\/+$/, '');
  await deps.email.sendPasswordReset({
    to: user.email,
    name: user.name,
    resetUrl: `${base}/redefinir-senha?token=${encodeURIComponent(token)}`,
  });
}
