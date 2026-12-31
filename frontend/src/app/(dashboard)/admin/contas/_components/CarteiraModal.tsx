'use client';

import { Modal } from '@/components/ui/Modal';
import { CarteiraDetalhes, type CarteiraUser } from './CarteiraDetalhes';

export function CarteiraModal({
  user,
  platformName,
  onClose,
}: {
  user: CarteiraUser | null;
  platformName: (tag: string) => string;
  onClose: () => void;
}) {
  return (
    <Modal
      open={user !== null}
      onClose={onClose}
      title="Carteira"
      maxWidth="max-w-sm"
    >
      {user && <CarteiraDetalhes user={user} platformName={platformName} />}
    </Modal>
  );
}
