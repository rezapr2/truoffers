import { Type } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsMongoId, IsOptional, IsString, Length, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { CreateBusinessDto } from '../businesses/businesses.dto';

/** Step 1: an existing listing, or a takeaway that isn't listed yet. */
export class OnboardingBusinessDto {
  @IsOptional()
  @IsMongoId()
  businessId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CreateBusinessDto)
  business?: CreateBusinessDto;

  // The owner looked at the possible duplicates and none of them is theirs
  @IsOptional()
  @IsBoolean()
  confirmNotDuplicate?: boolean;
}

/** Step 2: send the code to the shop line. Guests pass reCAPTCHA when it is configured. */
export class OnboardingSendDto {
  @IsIn(['sms', 'call'])
  channel: 'sms' | 'call';

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  recaptchaToken?: string;
}

export class OnboardingCodeDto {
  @IsString()
  @Length(4, 8)
  code: string;
}

/** Step 3, for someone without an account. */
export class OnboardingAccountDto {
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;

  @IsEmail()
  email: string;

  @IsString()
  @MinLength(8)
  @MaxLength(72)
  password: string;

  @IsOptional()
  @IsBoolean()
  marketingEmails?: boolean;
}

/** Step 4. */
export class OnboardingPlanDto {
  @IsString()
  @MaxLength(40)
  planKey: string;
}
