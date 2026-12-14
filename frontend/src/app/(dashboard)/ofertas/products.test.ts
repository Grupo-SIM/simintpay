import { describe, expect, test } from 'bun:test';
import { unsafeUrlReason } from './offer-form';
import {
  availableProducts,
  emptyProductForm,
  formFromProduct,
  hasProductImage,
  productPayload,
  validateProductForm,
  type Product,
} from './products';

const product = (extra: Partial<Product> = {}): Product => ({
  id: 'p',
  name: 'P',
  description: null,
  isActive: true,
  fileCount: 0,
  offersCount: 0,
  funnelCount: 0,
  emailBody: null,
  redirectUrl: null,
  ...extra,
});

describe('produto', () => {
  test('validação: nome, descrição, redirect seguro e e-mail', () => {
    const ok = { ...emptyProductForm(), name: 'Curso' };
    expect(validateProductForm({ ...ok, name: ' ' }, unsafeUrlReason)).toMatch(
      /nome/,
    );
    expect(validateProductForm(ok, unsafeUrlReason)).toBeNull();
    expect(
      validateProductForm(
        { ...ok, redirectUrl: 'http://localhost/x' },
        unsafeUrlReason,
      ),
    ).toMatch(/redirecionamento/);
    expect(
      validateProductForm(
        { ...ok, redirectUrl: 'https://a.com/obrigado' },
        unsafeUrlReason,
      ),
    ).toBeNull();
    expect(
      validateProductForm(
        { ...ok, emailBody: 'x'.repeat(20_001) },
        unsafeUrlReason,
      ),
    ).toMatch(/20\.000/);
  });

  test('payload: criação omite vazios, edição limpa com null', () => {
    const form = { ...emptyProductForm(), name: ' Curso ' };
    expect(productPayload(form, false)).toEqual({ name: 'Curso' });
    expect(productPayload(form, true)).toEqual({
      name: 'Curso',
      description: null,
      emailBody: null,
      redirectUrl: null,
    });
    expect(
      productPayload(
        { ...form, redirectUrl: ' https://a.com ', emailBody: ' oi ' },
        false,
      ),
    ).toEqual({ name: 'Curso', emailBody: 'oi', redirectUrl: 'https://a.com' });
  });

  test('hidratação, imagem e candidatos', () => {
    expect(
      formFromProduct(product({ emailBody: 'oi', description: 'd' })),
    ).toEqual({
      name: 'P',
      description: 'd',
      emailBody: 'oi',
      redirectUrl: '',
    });
    expect(hasProductImage(product({ imageUrl: 'k' }))).toBe(true);
    expect(hasProductImage(product())).toBe(false);
    const list = [
      product({ id: 'a' }),
      product({ id: 'b', isActive: false }),
      product({ id: 'c' }),
    ];
    expect(availableProducts(list, ['c', null]).map((p) => p.id)).toEqual([
      'a',
    ]);
  });
});
