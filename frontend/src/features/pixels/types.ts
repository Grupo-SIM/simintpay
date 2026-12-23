/** Leitura de tela: o token nunca chega, só a pista (`••••abcd`) e se há um configurado. */
export type Pixel = {
  version: number;
  pixelId: string | null;
  configured: boolean;
  tokenHint: string | null;
  updatedAt: string | null;
};

export type PixelSaveInput = {
  pixelId: string;
  /** Em branco na edição mantém o token salvo. */
  capiToken: string;
};

/** Papéis de quem participa de uma plataforma ou oferta, cada um com o pixel pessoal. */
export type PixelRole = 'affiliate' | 'coproducer';
export type PixelRoles = {
  affiliate: { pixel: Pixel } | null;
  coproducer: { pixel: Pixel } | null;
};

/** Oferta em que o usuário participa (somente leitura, sem dados de terceiros). */
export type ParticipatingOffer = {
  offerId: string;
  name: string;
  roles: PixelRole[];
};

/** Estado do pixel de uma pessoa listada no nível, visto por dono/admin (sem e-mail e sem token). */
export type PixelPerson = {
  /** Referência opaca da pessoa (`personRef` do e-mail). */
  ref: string;
  role: PixelRole;
  configured: boolean;
  pixelId: string | null;
  tokenHint: string | null;
};
