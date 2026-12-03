import { Prisma } from '@prisma/client';
import { cleanDocument } from '../../utils/document.util';

type UserFinder = Pick<Prisma.TransactionClient, 'user'>;

export const transferRecipientSelect = {
  id: true,
  name: true,
  email: true,
  isActive: true,
  isPurged: true,
} as const;

/** CPF/CNPJ armazenados com ou sem máscara. */
function maskDocument(digits: string): string {
  if (digits.length === 11) {
    return digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  }
  return digits.replace(
    /^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,
    '$1.$2.$3/$4-$5',
  );
}

/** Resolve a conta de destino por e-mail, CPF (11 dígitos) ou CNPJ (14 dígitos). */
export async function findTransferRecipient(
  client: UserFinder,
  rawIdentifier: string,
) {
  const identifier = rawIdentifier.trim();
  if (identifier.includes('@')) {
    return client.user.findFirst({
      where: { email: { equals: identifier, mode: 'insensitive' } },
      select: transferRecipientSelect,
    });
  }
  const digits = cleanDocument(identifier);
  if (digits.length !== 11 && digits.length !== 14) return null;
  const field = digits.length === 11 ? 'cpf' : 'cnpj';
  return client.user.findFirst({
    where: { [field]: { in: [digits, maskDocument(digits)] } },
    select: transferRecipientSelect,
  });
}

/** Mascara o e-mail/nome para a pré-visualização do destinatário. */
export function maskRecipientName(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  return parts
    .map((p, i) =>
      i === 0 ? p : `${p[0]}${'*'.repeat(Math.max(p.length - 1, 1))}`,
    )
    .join(' ');
}

export const isTransferableAccount = (u: {
  isActive: boolean;
  isPurged: boolean;
}) => u.isActive && !u.isPurged;
