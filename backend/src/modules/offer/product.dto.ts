import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

/** Campos editáveis de um produto entregável. Arquivos e imagem usam as rotas de upload. */
export class UpdateProductDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Texto do e-mail de entrega (até 20.000 caracteres)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20000)
  emailBody?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'URL http(s) para onde o comprador volta depois do pagamento',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  redirectUrl?: string | null;

  @ApiPropertyOptional({
    description:
      'Preço padrão em centavos (0 = brinde); ofertas e funis partem dele e podem alterá-lo',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  amountCents?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateProductDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(20000)
  emailBody?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  redirectUrl?: string | null;

  @ApiProperty({
    description:
      'Preço padrão em centavos (0 = brinde); ofertas e funis partem dele e podem alterá-lo',
  })
  @IsInt()
  @Min(0)
  amountCents!: number;

  @ApiPropertyOptional({ description: 'Admin: titular do produto' })
  @IsOptional()
  @IsString()
  ownerUserId?: string;
}

export class ListProductsQueryDto {
  @ApiPropertyOptional({ description: 'Busca por nome' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ description: 'Admin: filtra pelo titular' })
  @IsOptional()
  @IsString()
  ownerUserId?: string;

  @ApiPropertyOptional({ description: 'Inclui produtos desativados' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  includeInactive?: boolean;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}
