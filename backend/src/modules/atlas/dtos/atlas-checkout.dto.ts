import { IsObject, IsOptional } from 'class-validator';
import { CheckoutCreditCardDto } from '../../renovada/dtos/checkout-credit-card.dto';
import { CheckoutPixDto } from '../../renovada/dtos/checkout-pix.dto';

/**
 * Atlas checkout bodies accept the native affiliate attribution (`tracking.aff`). Only a valid
 * code is read from it; anything else is dropped without error (see `paymentTracking`).
 */
export class AtlasCheckoutPixDto extends CheckoutPixDto {
  @IsOptional()
  @IsObject()
  tracking?: { aff?: string };
}

export class AtlasCheckoutCreditCardDto extends CheckoutCreditCardDto {
  @IsOptional()
  @IsObject()
  tracking?: { aff?: string };
}
