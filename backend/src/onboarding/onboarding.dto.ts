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

/** Step 1 for a Foodbell customer: the phone number or web address of their Foodbell site. */
export class OnboardingFoodbellDto {
  @IsString()
  @MinLength(4)
  @MaxLength(200)
  store: string;
}

/** Step 2: send the code to the shop line. Guests pass reCAPTCHA when it is configured. */
export class OnboardingSendDto {
  @IsIn(['sms', 'call'])
  channel: 'sms' | 'call';

  // Left out: the number Foodbell has on file when the takeaway is a verified Foodbell store, else the shop line
  @IsOptional()
  @IsIn(['shop', 'foodbell'])
  to?: 'shop' | 'foodbell';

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
