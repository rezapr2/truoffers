import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsBoolean, IsEnum, IsOptional, IsString } from 'class-validator';
import type { Request } from 'express';
import { AuthService, RequestMeta } from './auth.service';
import { OAuthService } from './oauth.service';
import {
  EmailLoginCodeDto,
  EmailLoginStartDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  SmsTwoFactorDisableDto,
  SmsTwoFactorEnableDto,
  SmsTwoFactorStartDto,
  TokenDto,
  TwoFactorChallengeDto,
  TwoFactorCodeDto,
} from './auth.dto';
import { AuthUser, CurrentUser, Public } from '../common/decorators';
import { Role } from '../common/enums';

export class GoogleLoginDto {
  @IsString()
  idToken: string;

  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  // Sent from the customer sign-in page: business and staff accounts are sent to Business login
  @IsOptional()
  @IsBoolean()
  customerOnly?: boolean;

  // "Email me offers and news", ticked on the customer sign-in page
  @IsOptional()
  @IsBoolean()
  marketingEmails?: boolean;
}

export class AppleLoginDto {
  @IsString()
  identityToken: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  @IsOptional()
  @IsBoolean()
  customerOnly?: boolean;

  @IsOptional()
  @IsBoolean()
  marketingEmails?: boolean;
}

// Tighter limit on credential endpoints to slow brute-force attempts
const CREDENTIAL_LIMIT = { default: { limit: 10, ttl: 60_000 } };
// Read-only session endpoints run on every page load, so they keep the normal site-wide limit.
const SESSION_LIMIT = { default: { limit: 100, ttl: 60_000 } };

const meta = (req: Request): RequestMeta => ({ ip: req.ip, userAgent: req.headers['user-agent'] });

@Throttle(CREDENTIAL_LIMIT)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly oauthService: OAuthService,
  ) {}

  @Public()
  @Post('register')
  register(@Body() dto: RegisterDto, @Req() req: Request) {
    return this.authService.register(dto, meta(req));
  }

  @Public()
  @Post('login')
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.authService.login(dto, meta(req));
  }

  @Public()
  @Throttle(SESSION_LIMIT)
  @Get('providers')
  providers() {
    return {
      google: this.oauthService.googleEnabled,
      apple: this.oauthService.appleEnabled,
    };
  }

  @Public()
  @Post('google')
  async google(@Body() dto: GoogleLoginDto, @Req() req: Request) {
    const profile = await this.oauthService.verifyGoogleToken(dto.idToken);
    return this.authService.oauthLogin(profile, dto.role, meta(req), { customerOnly: dto.customerOnly, marketingEmails: dto.marketingEmails });
  }

  @Public()
  @Post('apple')
  async apple(@Body() dto: AppleLoginDto, @Req() req: Request) {
    const profile = await this.oauthService.verifyAppleToken(dto.identityToken, dto.name);
    return this.authService.oauthLogin(profile, dto.role, meta(req), { customerOnly: dto.customerOnly, marketingEmails: dto.marketingEmails });
  }

  // ---- Passwordless customer sign-in (emailed code or link) ----

  @Public()
  @Post('login-code')
  startEmailLogin(@Body() dto: EmailLoginStartDto) {
    return this.authService.startEmailLogin(dto.email, dto.next, dto.marketingEmails);
  }

  @Public()
  @Post('login-code/verify')
  verifyEmailCode(@Body() dto: EmailLoginCodeDto, @Req() req: Request) {
    return this.authService.verifyEmailCode(dto.email, dto.code, meta(req));
  }

  @Public()
  @Post('login-link/verify')
  verifyEmailLink(@Body() dto: TokenDto, @Req() req: Request) {
    return this.authService.verifyEmailLink(dto.token, meta(req));
  }

  // ---- Staff second factor ----

  @Public()
  @Post('2fa/setup')
  twoFactorSetup(@Body() dto: TwoFactorChallengeDto) {
    return this.authService.twoFactorSetup(dto.challengeToken);
  }

  @Public()
  @Post('2fa/enable')
  twoFactorEnable(@Body() dto: TwoFactorCodeDto, @Req() req: Request) {
    return this.authService.twoFactorEnable(dto.challengeToken, dto.code, meta(req));
  }

  @Public()
  @Post('2fa/verify')
  twoFactorVerify(@Body() dto: TwoFactorCodeDto, @Req() req: Request) {
    return this.authService.twoFactorVerify(dto.challengeToken, dto.code, meta(req));
  }

  // ---- Business sign-in codes by text (optional) ----

  @Public()
  @Post('2fa/sms/verify')
  smsVerify(@Body() dto: TwoFactorCodeDto, @Req() req: Request) {
    return this.authService.smsTwoFactorVerify(dto.challengeToken, dto.code, meta(req));
  }

  @Public()
  @Post('2fa/sms/resend')
  smsResend(@Body() dto: TwoFactorChallengeDto) {
    return this.authService.smsTwoFactorResend(dto.challengeToken);
  }

  @Post('sms-2fa/start')
  smsSetupStart(@CurrentUser('userId') userId: string, @Body() dto: SmsTwoFactorStartDto) {
    return this.authService.smsTwoFactorStart(userId, dto.phone);
  }

  @Post('sms-2fa/enable')
  smsSetupEnable(@CurrentUser('userId') userId: string, @Body() dto: SmsTwoFactorEnableDto) {
    return this.authService.smsTwoFactorEnable(userId, dto.code);
  }

  @Post('sms-2fa/disable')
  smsSetupDisable(@CurrentUser('userId') userId: string, @Body() dto: SmsTwoFactorDisableDto) {
    return this.authService.smsTwoFactorDisable(userId, dto.password);
  }

  // ---- Email verification and password reset ----

  @Public()
  @Post('email/verify')
  verifyEmail(@Body() dto: TokenDto) {
    return this.authService.verifyEmail(dto.token);
  }

  @Post('email/resend')
  resend(@CurrentUser('userId') userId: string) {
    return this.authService.resendVerification(userId);
  }

  @Public()
  @Post('password/forgot')
  forgot(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto.email);
  }

  @Public()
  @Post('password/reset')
  reset(@Body() dto: ResetPasswordDto, @Req() req: Request) {
    return this.authService.resetPassword(dto.token, dto.password, meta(req));
  }

  @Throttle(SESSION_LIMIT)
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.authService.me(user.userId, user.impersonatedBy);
  }

  /**
   * The Android app keeps customers signed in by swapping a valid session for a fresh one when it opens. Customers
   * only: staff and business sessions, and "view as business", keep their fixed length.
   */
  @Post('session/renew')
  renew(@CurrentUser() user: AuthUser) {
    return this.authService.renewCustomerSession(user);
  }
}
