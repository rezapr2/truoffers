import { Body, Controller, Get, Injectable, Logger, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Cron, CronExpression } from '@nestjs/schedule';
import { IsBoolean, IsEnum, IsIn, IsInt, IsISO8601, IsMongoId, IsNumber, IsOptional, IsString, IsUrl, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { BillingModule } from '../billing/billing.module';
import { AuthUser, CurrentUser } from '../common/decorators';
import { Capability, RequireCapability } from '../common/permissions';
import { systemResolver } from '../scraper/safety/pinned-lookup';
import { networkPolicyFromEnv } from '../scraper/safety/fixture-hosts';
import { SafeFetchService } from '../scraper/safety/safe-fetch.service';
import { HOST_RESOLVER, NETWORK_POLICY } from '../scraper/scraper.tokens';
import { AddonKey, AddonOrder, AddonOrderSchema, AddonOrderStatus, AddonProduct, AddonProductSchema } from '../schemas/addon.schema';
import { Offer, OfferSchema } from '../schemas/offer.schema';
import { Payment, PaymentSchema } from '../schemas/payment.schema';
import { AddonsAdminService } from './addons-admin.service';
import { AddonsService } from './addons.service';
import { LocalDealsService } from './local-deals.service';
import { OrderLinksService } from './order-links.service';

class OrderDto {
  @IsEnum(AddonKey) productKey: AddonKey;
  @IsOptional() @IsMongoId() offerId?: string;
  @IsOptional() @IsISO8601() sendAt?: string;
  @IsOptional() @IsString() @MaxLength(1000) brief?: string;
  @IsOptional() @IsString() @MaxLength(30) contactPhone?: string;
}

class ReachQuery {
  @IsOptional() @IsISO8601() sendAt?: string;
}

class AddonProductDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(60) name?: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.5) @Max(10_000) price?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10_000) cost?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(10_000) minReach?: number;
  @IsOptional() @IsBoolean() active?: boolean;
}

class OrdersQuery {
  @IsOptional() @IsString() @MaxLength(100) status?: string;
  @IsOptional() @IsEnum(AddonKey) product?: AddonKey;
  @IsOptional() @IsMongoId() businessId?: string;
}

class UpdateOrderDto {
  @IsOptional() @IsIn([AddonOrderStatus.NEW, AddonOrderStatus.IN_PROGRESS, AddonOrderStatus.DONE]) status?: AddonOrderStatus;
  @IsOptional() @IsString() @MaxLength(1000) staffNote?: string;
  @IsOptional() @ValidateIf((dto: UpdateOrderDto) => dto.resultUrl !== '') @IsUrl({ protocols: ['https'], require_protocol: true }) @MaxLength(500) resultUrl?: string;
}

class CancelOrderDto {
  // The owner reads this
  @IsString() @MinLength(3) @MaxLength(300) reason: string;
}

@Controller('businesses/:businessId/addons')
export class BusinessAddonsController {
  constructor(private readonly service: AddonsService) {}

  @Get()
  overview(@Param('businessId') businessId: string, @CurrentUser() user: AuthUser) {
    return this.service.overview(businessId, user);
  }

  @Get('ordering-website')
  orderingWebsite(@Param('businessId') businessId: string, @CurrentUser() user: AuthUser) {
    return this.service.orderingWebsite(businessId, user);
  }

  @Get('reach')
  reach(@Param('businessId') businessId: string, @Query() query: ReachQuery, @CurrentUser() user: AuthUser) {
    return this.service.reachAt(businessId, query.sendAt, user);
  }

  @Post('orders')
  order(@Param('businessId') businessId: string, @Body() dto: OrderDto, @CurrentUser() user: AuthUser) {
    return this.service.order(businessId, dto, user);
  }
}

@Controller('addon-orders')
export class AddonOrdersController {
  constructor(private readonly service: AddonsService) {}

  @Post(':id/cancel')
  cancel(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.service.withdraw(id, user);
  }
}

@Controller('admin/addons')
export class AdminAddonsController {
  constructor(private readonly admin: AddonsAdminService) {}

  @RequireCapability(Capability.PROMOTIONS_MANAGE)
  @Get('products')
  products() {
    return this.admin.products();
  }

  @RequireCapability(Capability.PROMOTIONS_MANAGE)
  @Patch('products/:key')
  updateProduct(@Param('key') key: string, @Body() dto: AddonProductDto) {
    return this.admin.updateProduct(key, dto);
  }

  @RequireCapability(Capability.ADMIN_PANEL)
  @Get('orders')
  orders(@Query() query: OrdersQuery) {
    return this.admin.orders(query);
  }

  @RequireCapability(Capability.BUSINESS_EDIT)
  @Patch('orders/:id')
  update(@Param('id') id: string, @Body() dto: UpdateOrderDto) {
    return this.admin.update(id, dto);
  }

  @RequireCapability(Capability.BUSINESS_EDIT)
  @Post('orders/:id/cancel')
  cancel(@Param('id') id: string, @Body() dto: CancelOrderDto, @CurrentUser() user: AuthUser) {
    return this.admin.cancel(id, dto.reason, user);
  }
}

/** Alerts go out at their time, unpaid orders are let go, refunds that failed are tried again, order links are checked. */
@Injectable()
export class AddonsJobs {
  private readonly logger = new Logger(AddonsJobs.name);

  constructor(
    private readonly addons: AddonsService,
    private readonly deals: LocalDealsService,
    private readonly links: OrderLinksService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async alerts() {
    if (process.env.NODE_ENV === 'test') return;
    await this.addons.sendDueAlerts();
  }

  @Cron(CronExpression.EVERY_10_MINUTES)
  async tidy() {
    if (process.env.NODE_ENV === 'test') return;
    await this.addons.releaseUnpaid();
    await this.addons.retryRefunds();
    await this.deals.locateMissing();
  }

  @Cron('0 17 * * * *')
  async orderLinks() {
    if (process.env.NODE_ENV === 'test') return;
    const { checked, broken } = await this.links.run();
    if (checked) this.logger.log(`Order links: ${checked} checked, ${broken} broken`);
  }
}

@Module({
  imports: [
    BillingModule,
    MongooseModule.forFeature([
      { name: AddonProduct.name, schema: AddonProductSchema },
      { name: AddonOrder.name, schema: AddonOrderSchema },
      { name: Offer.name, schema: OfferSchema },
      { name: Payment.name, schema: PaymentSchema },
    ]),
  ],
  controllers: [BusinessAddonsController, AddonOrdersController, AdminAddonsController],
  providers: [
    AddonsService,
    AddonsAdminService,
    LocalDealsService,
    OrderLinksService,
    AddonsJobs,
    // Order links are opened with the import robot's SSRF-safe fetcher
    SafeFetchService,
    { provide: NETWORK_POLICY, useFactory: () => networkPolicyFromEnv() },
    { provide: HOST_RESOLVER, useValue: systemResolver },
  ],
})
export class AddonsModule {}
