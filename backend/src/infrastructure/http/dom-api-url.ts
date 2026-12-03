export const DOM_PRODUCTION_API_URL =
  'https://apiv3.dompagamentos.com.br/checkout/production';

/** Base URL of the DOM checkout API: DOM_REAL_API_URL when set, production otherwise (no trailing slash). */
export function domRealApiUrl(): string {
  const configured = process.env.DOM_REAL_API_URL?.trim();
  return (configured || DOM_PRODUCTION_API_URL).replace(/\/+$/, '');
}
