/** Leitura de tela: o token nunca chega, só a pista (`••••abcd`) e se há um configurado. */
export type Pixel = {
  version: number;
  pixelId: string | null;
  configured: boolean;
  tokenHint: string | null;
  isActive: boolean;
  updatedAt: string | null;
};

export type PixelSaveInput = {
  pixelId: string;
  /** Em branco na edição mantém o token salvo. */
  capiToken: string;
  isActive: boolean;
};

export type PixelAffiliate = { code: string; name: string; pixel: Pixel };

export type MyPixelPlatform = {
  platformId: string;
  name: string;
  code: string | null;
  pixel: Pixel;
};
