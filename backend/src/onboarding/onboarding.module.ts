import { Body, Controller, Get, Module, Param, Post, Req } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuthModule } from '../auth/auth.module';
import { BillingModule } from '../billing/billing.module';
import { BusinessesModule } from '../businesses/businesses.module';
import { ClaimsModule } from '../claims/claims.module';
import { FoodbellModule } from '../foodbell/foodbell.module';
import { AuthUser, CurrentUser, Public } from '../common/decorators';
import { Onboarding, OnboardingSchema } from '../schemas/onboarding.schema';
import { User, UserSchema } from '../schemas/user.schema';
import { Business, BusinessSchema } from '../schemas/business.schema';
import { OnboardingAccountDto, OnboardingBusinessDto, OnboardingCodeDto, OnboardingFoodbellDto, OnboardingPlanDto, OnboardingSendDto } from './onboarding.dto';
import { OnboardingService } from './onboarding.service';

/**
 * Business sign-up, four steps: /claim-your-business. The token in the path is the secret the browser keeps for
 * the sign-up; the first steps work without an account.
 */
@Throttle({ default: { limit: 20, ttl: 60_000 } })
@Controller('onboarding')
export class OnboardingController {
  constructor(private readonly service: OnboardingService) {}

  @Public()
  @Post()
  start(@Body() dto: OnboardingBusinessDto, @CurrentUser() user?: AuthUser) {
    return this.service.chooseBusiness(null, dto, user);
  }

  /** "I'm already on Foodbell", as a new sign-up or (with a token) on one already started. */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('foodbell')
  startFromFoodbell(@Body() dto: OnboardingFoodbellDto) {
    return this.service.chooseFoodbellStore(null, dto.store);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':token/foodbell')
  changeToFoodbell(@Param('token') token: string, @Body() dto: OnboardingFoodbellDto) {
    return this.service.chooseFoodbellStore(token, dto.store);
  }

  @Public()
  @Get(':token')
  get(@Param('token') token: string) {
    return this.service.get(token);
  }

  @Public()
  @Post(':token/business')
  changeBusiness(@Param('token') token: string, @Body() dto: OnboardingBusinessDto, @CurrentUser() user?: AuthUser) {
    return this.service.chooseBusiness(token, dto, user);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post(':token/phone/send')
  send(@Param('token') token: string, @Body() dto: OnboardingSendDto, @Req() req: Request, @CurrentUser() user?: AuthUser) {
    return this.service.sendCode(token, dto, req.ip, user);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':token/phone/verify')
  verify(@Param('token') token: string, @Body() dto: OnboardingCodeDto) {
    return this.service.verifyCode(token, dto.code);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':token/account')
  account(@Param('token') token: string, @Body() dto: OnboardingAccountDto, @Req() req: Request) {
    return this.service.createAccount(token, dto, { ip: req.ip, userAgent: req.headers['user-agent'] });
  }

  @Post(':token/attach')
  attach(@Param('token') token: string, @CurrentUser() user: AuthUser) {
    return this.service.attach(token, user);
  }

  @Post(':token/plan')
  plan(@Param('token') token: string, @Body() dto: OnboardingPlanDto, @CurrentUser() user: AuthUser) {
    return this.service.choosePlan(token, dto.planKey, user);
  }
}

@Module({
  imports: [
    AuthModule,
    BillingModule,
    BusinessesModule,
    ClaimsModule,
    FoodbellModule,
    MongooseModule.forFeature([
      { name: Onboarding.name, schema: OnboardingSchema },
      { name: User.name, schema: UserSchema },
      { name: Business.name, schema: BusinessSchema },
    ]),
  ],
  controllers: [OnboardingController],
  providers: [OnboardingService],
})
export class OnboardingModule {}
