import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

class VersionedDto {
  @ApiPropertyOptional({
    description: 'Versão vista pelo cliente; divergência retorna 409',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class CreatePlatformMachineDto {
  @ApiProperty({ example: '2BG55VCAV8' })
  @IsString()
  @MinLength(3)
  @MaxLength(64)
  serial!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class AssignPlatformMachineDto extends VersionedDto {
  @ApiProperty({ example: 'RENOVADA' })
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  platformTag!: string;

  @ApiPropertyOptional({
    description: 'Obrigatório para mover de uma plataforma para outra',
  })
  @IsOptional()
  @IsBoolean()
  reassign?: boolean;
}

export class MachineVersionDto extends VersionedDto {}

export class ListPlatformMachinesQueryDto {
  @ApiPropertyOptional({ enum: ['AVAILABLE', 'ASSIGNED', 'RETIRED'] })
  @IsOptional()
  @IsIn(['AVAILABLE', 'ASSIGNED', 'RETIRED'])
  status?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  platformTag?: string;

  @ApiPropertyOptional({ description: 'Serial, observação ou tag' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
