import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class UpdateCartRecoverySettingsDto {
  @ApiPropertyOptional({
    description:
      'null removes the override and inherits from the more general scope',
  })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  autoContact?: boolean | null;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 10000,
    description: 'Share of the seller net kept by the SimIntPay admin (bps)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  recoveryShareBps?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(43200)
  step1Minutes?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(129600)
  step2Minutes?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(259200)
  step3Minutes?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(43200)
  declinedStep1Minutes?: number | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 23 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(23)
  windowStartHour?: number | null;

  @ApiPropertyOptional({ minimum: 1, maximum: 24 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(24)
  windowEndHour?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  minAmountCents?: number | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 100 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  controlGroupPercent?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  couponEnabled?: boolean | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 100 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  maxDiscountPercent?: number | null;
}

export class UpdateSellerPlatformSwitchDto {
  @ApiProperty({ example: 'SIM' })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,64}$/)
  tag!: string;

  @ApiPropertyOptional({
    description:
      'true on, false off, null removes the override and inherits the general switch',
  })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean | null;
}

export class UpdateSellerRecoveryDto {
  @ApiPropertyOptional({
    description:
      'General seller switch for every offer; null removes the override',
  })
  @IsOptional()
  @IsBoolean()
  enabled?: boolean | null;

  @ApiPropertyOptional({ type: [UpdateSellerPlatformSwitchDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpdateSellerPlatformSwitchDto)
  platforms?: UpdateSellerPlatformSwitchDto[];
}

export class UpdateCartRecoveryChannelDto {
  @ApiProperty({ example: '+5511999999999' })
  @Matches(/^\+?[1-9]\d{7,14}$/)
  phoneNumber!: string;

  @ApiPropertyOptional({ default: 'default' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  session?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
