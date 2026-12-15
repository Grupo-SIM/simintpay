import { IsBoolean } from 'class-validator';

export class UpdateCashbackDto {
  @IsBoolean()
  active!: boolean;
}
