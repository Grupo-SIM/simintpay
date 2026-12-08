import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { IsDocument } from '../../../application/validators/is-document.validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Person the Atlas integration wants to exist in SimIntPay. CPF may carry a mask. */
export class AtlasPersonDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @Transform(trim)
  @IsEmail()
  @MaxLength(254)
  email: string;

  @IsString()
  @IsDocument()
  cpf: string;
}

export class AtlasEnsureAffiliateDto extends AtlasPersonDto {
  /** Share of the net after fees, in basis points (1..10000). */
  @IsInt()
  @Min(1)
  @Max(10000)
  percentageBps: number;
}

export class AtlasWalletCreditDto extends AtlasPersonDto {
  /** Reais, at most two decimals. */
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  amount: number;

  @IsString()
  @Matches(/^[A-Za-z0-9._:-]{1,120}$/)
  referenceId: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  description: string;
}
