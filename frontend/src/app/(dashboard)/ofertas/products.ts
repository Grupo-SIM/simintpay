export const PRODUCTS_QUERY_KEY = 'cliente-produtos';
export const PRODUCT_PAGE_SIZE = 20;
/** Valor do seletor que representa "criar um produto novo". */
export const NEW_PRODUCT_VALUE = '__new__';

export type Product = {
  id: string;
  name: string;
  description: string | null;
  imageUrl?: string | null;
  hasImage?: boolean;
  isActive: boolean;
  fileCount: number;
  offersCount: number;
  funnelCount: number;
  /** Plataformas das ofertas e funis que vendem o produto (só na listagem). */
  platforms?: { tag: string; name: string | null }[];
  emailBody: string | null;
  redirectUrl: string | null;
  /** Preço padrão em centavos (0 = sem padrão); ofertas e funis partem dele. */
  amountCents: number;
  createdAt?: string;
  files?: ProductFile[];
};

export type ProductFile = {
  id: string;
  fileName: string;
  fileSize: number | null;
};

export type ProductListResponse = {
  data: Product[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
};

export const MAX_PRODUCT_NAME = 120;

/** Formulário do produto; texto do e-mail e redirect também são do produto. */
export type ProductForm = {
  name: string;
  /** Preço padrão em centavos. */
  amountCents: number;
  description: string;
  emailBody: string;
  redirectUrl: string;
};

export const emptyProductForm = (): ProductForm => ({
  name: '',
  amountCents: 0,
  description: '',
  emailBody: '',
  redirectUrl: '',
});

export const formFromProduct = (product: Product): ProductForm => ({
  name: product.name,
  amountCents: product.amountCents ?? 0,
  description: product.description ?? '',
  emailBody: product.emailBody ?? '',
  redirectUrl: product.redirectUrl ?? '',
});

/** Primeira mensagem de erro do formulário de produto, ou null. `unsafeUrl` valida o redirect. */
export function validateProductForm(
  form: ProductForm,
  unsafeUrl: (raw: string) => string | null,
): string | null {
  const name = form.name.trim();
  if (!name) return 'Informe o nome do produto.';
  if (name.length > MAX_PRODUCT_NAME)
    return `O nome deve ter no máximo ${MAX_PRODUCT_NAME} caracteres.`;
  if (!Number.isSafeInteger(form.amountCents) || form.amountCents < 1)
    return 'Informe o preço do produto.';
  if (form.description.trim().length > 1000)
    return 'A descrição deve ter no máximo 1000 caracteres.';
  const url = form.redirectUrl.trim();
  if (url) {
    if (url.length > 2048) return 'URL de redirecionamento muito longa.';
    const reason = unsafeUrl(url);
    if (reason) return `URL de redirecionamento: ${reason}.`;
  }
  if (form.emailBody.length > 20_000)
    return 'A mensagem do e-mail deve ter no máximo 20.000 caracteres.';
  return null;
}

/** Corpo de POST/PATCH /produtos; na edição vazio vai como null para limpar o salvo. */
export function productPayload(form: ProductForm, edit: boolean) {
  const optional = (value: string) => {
    const trimmed = value.trim();
    return trimmed || (edit ? null : undefined);
  };
  const payload: Record<string, unknown> = {
    name: form.name.trim(),
    amountCents: form.amountCents,
    description: optional(form.description),
    emailBody: form.emailBody.trim()
      ? form.emailBody.trim()
      : edit
        ? null
        : undefined,
    redirectUrl: optional(form.redirectUrl),
  };
  for (const key of Object.keys(payload))
    if (payload[key] === undefined) delete payload[key];
  return payload;
}

export const hasProductImage = (
  product: Pick<Product, 'imageUrl' | 'hasImage'>,
) => Boolean(product.hasImage || product.imageUrl);

/** Produtos ativos que ainda não foram escolhidos. */
export const availableProducts = (
  products: Product[],
  taken: Iterable<string | null>,
): Product[] => {
  const used = new Set(taken);
  return products.filter((p) => p.isActive && !used.has(p.id));
};
