'use client';

import { EmailPreview } from '@/components/ui/EmailPreview';
import { DebouncedInput as Input } from '../../cliente/components';
import type { ProductForm } from '../products';

const textareaClass =
  'min-h-28 w-full rounded-lg border border-zinc-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-emerald-600 dark:border-white/10';

/** Texto do e-mail de entrega e redirect, que pertencem ao produto. */
export function ProductDeliveryFields({
  form,
  title,
  theme,
  onChange,
}: {
  form: Pick<ProductForm, 'emailBody' | 'redirectUrl'>;
  /** Título exibido na prévia do e-mail (nome do produto). */
  title: string;
  theme: 'light' | 'dark';
  onChange: (changes: Partial<ProductForm>) => void;
}) {
  return (
    <div className="grid gap-4">
      <Input
        label="URL de redirecionamento após o pagamento"
        theme={theme}
        variant="navbar"
        placeholder="https://seusite.com/obrigado"
        value={form.redirectUrl}
        onChange={(redirectUrl) => onChange({ redirectUrl })}
      />
      <label className="flex flex-col gap-1.5 text-sm font-medium text-zinc-700 dark:text-zinc-300">
        Mensagem do e-mail de entrega
        <textarea
          name="product-email-body"
          className={textareaClass}
          placeholder="Texto enviado ao comprador depois de pago"
          value={form.emailBody}
          onChange={(event) => onChange({ emailBody: event.target.value })}
        />
      </label>
      <EmailPreview
        body={form.emailBody}
        title={title}
        redirectUrl={form.redirectUrl}
      />
    </div>
  );
}
