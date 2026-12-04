import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsNumber,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { MAX_SALE_COST_NAME, MAX_SALE_COSTS } from './sale-costs';

export class SaleCostCentsDto {
  @ApiProperty({ example: 'Domínio .com.br' })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_SALE_COST_NAME)
  name!: string;

  @ApiProperty({ description: 'Valor em centavos', example: 4000 })
  @IsInt()
  @Min(0)
  amountCents!: number;
}

/** Panel contract: the full set of costs of an offer, in cents. */
export class ReplaceOfferCostsDto {
  @ApiProperty({ type: [SaleCostCentsDto] })
  @IsArray()
  @ArrayMaxSize(MAX_SALE_COSTS)
  @ValidateNested({ each: true })
  @Type(() => SaleCostCentsDto)
  costs!: SaleCostCentsDto[];
}

export class PlatformSaleCostDto {
  @ApiProperty({ example: 'VPS 2 vCPU' })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_SALE_COST_NAME)
  name!: string;

  @ApiProperty({ description: 'Valor em reais', example: 42.37 })
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0)
  amount!: number;
}

/** Platform API contract: the full set of costs, in reais like the other platform amounts. */
export class ReplacePlatformSaleCostsDto {
  @ApiProperty({ type: [PlatformSaleCostDto] })
  @IsArray()
  @ArrayMaxSize(MAX_SALE_COSTS)
  @ValidateNested({ each: true })
  @Type(() => PlatformSaleCostDto)
  costs!: PlatformSaleCostDto[];
}

export const fromReais = (costs: PlatformSaleCostDto[]) =>
  costs.map(({ name, amount }) => ({
    name,
    amountCents: Math.round(amount * 100),
  }));

export const toReais = (costs: { name: string; amountCents: number }[]) =>
  costs.map(({ name, amountCents }) => ({
    name,
    amount: Number((amountCents / 100).toFixed(2)),
  }));
