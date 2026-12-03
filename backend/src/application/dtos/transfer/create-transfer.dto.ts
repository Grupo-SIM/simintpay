import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateTransferDto {
  /** E-mail, CPF ou CNPJ (com ou sem máscara) da conta SimIntPay de destino. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(254)
  destinatario!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01, { message: 'Valor da transferência deve ser positivo' })
  valor!: number;

  @IsOptional()
  @IsString()
  @MaxLength(140)
  descricao?: string;
}

export class ResolveTransferRecipientQueryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(254)
  destinatario!: string;
}
