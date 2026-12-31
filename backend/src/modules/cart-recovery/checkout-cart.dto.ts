import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsEmail,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export const CHECKOUT_CART_STEPS = [
  'FORM',
  'PIX',
  'CARD_DECLINED',
  'BOLETO',
] as const;

export class CaptureCheckoutCartDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  customerName!: string;

  @ApiProperty()
  @IsEmail()
  customerEmail!: string;

  @ApiProperty({ description: 'Somente dígitos ou formatado' })
  @IsString()
  @MinLength(10)
  @MaxLength(20)
  customerPhone!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  customerDocument?: string;

  @ApiPropertyOptional({ enum: CHECKOUT_CART_STEPS })
  @IsOptional()
  @IsIn(CHECKOUT_CART_STEPS)
  step?: (typeof CHECKOUT_CART_STEPS)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  method?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  bumpCodes?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  voucherCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  tracking?: Record<string, string>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  chargeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  transactionId?: string;
}
