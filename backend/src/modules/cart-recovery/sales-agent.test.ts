import { FixedTextSalesAgent } from './sales-agent';

const base = {
  customerName: 'Maria da Silva',
  storeName: 'Loja Teste',
  offerName: 'Curso',
  amountCents: 10000,
  items: [{ name: 'Curso', amountCents: 10000, kind: 'MAIN' }],
  resumeUrl: 'https://checkout.test/?retomada=abc',
  canOfferCoupon: false,
};

describe('FixedTextSalesAgent', () => {
  it('starts with the first name, product, price and resume link', async () => {
    const text = await new FixedTextSalesAgent().reply({
      ...base,
      step: 1,
      cartStep: 'FORM',
    });
    expect(text).toContain('Maria');
    expect(text).not.toContain('da Silva');
    expect(text).toContain('Curso');
    expect(text).toContain('R$');
    expect(text).toContain(base.resumeUrl);
    expect(text).toContain('PARAR');
  });

  it('never exposes the card decline reason', async () => {
    const text = await new FixedTextSalesAgent().reply({
      ...base,
      step: 1,
      cartStep: 'CARD_DECLINED',
    });
    expect(text.toLowerCase()).not.toContain('recusado');
    expect(text).toContain('outro meio');
  });

  it('mentions PIX and boleto according to the cart stage', async () => {
    const pix = await new FixedTextSalesAgent().reply({
      ...base,
      step: 1,
      cartStep: 'PIX',
    });
    expect(pix).toContain('PIX');
    const boleto = await new FixedTextSalesAgent().reply({
      ...base,
      step: 1,
      cartStep: 'BOLETO',
    });
    expect(boleto).toContain('boleto');
  });

  it('only mentions a special condition when a coupon is allowed', async () => {
    const without = await new FixedTextSalesAgent().reply({
      ...base,
      step: 2,
      cartStep: 'FORM',
    });
    expect(without).not.toContain('condição');
    const withCoupon = await new FixedTextSalesAgent().reply({
      ...base,
      canOfferCoupon: true,
      step: 2,
      cartStep: 'FORM',
    });
    expect(withCoupon).toContain('condição');
  });
});

describe('FixedTextSalesAgent coupon', () => {
  it('mentions the coupon code on the third message when provided', async () => {
    const text = await new FixedTextSalesAgent().reply({
      ...base,
      step: 3,
      cartStep: 'FORM',
      canOfferCoupon: true,
      couponCode: 'VOLTEIABC123',
    });
    expect(text).toContain('VOLTEIABC123');
    expect(text).toContain('VOLTEIABC123');
  });
});
