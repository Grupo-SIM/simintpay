import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsEmail,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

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

  @ApiPropertyOptional({
    description:
      'Token já recebido por este navegador: atualiza o mesmo carrinho',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  recoveryToken?: string;
}
