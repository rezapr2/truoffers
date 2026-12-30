import { Body, Controller, Get, Injectable, Logger, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsEnum, IsIn, IsInt, IsISO8601, IsMongoId, IsNumber, IsOptional, IsString, IsUrl, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { BillingModule } from '../billing/billing.module';
import { BusinessesModule } from '../businesses/businesses.module';
import { AuthUser, CurrentUser } from '../common/decorators';
import { MAX_DEALS_PER_WEEK } from '../common/local-deals';
import { Capability, RequireCapability } from '../common/permissions';
import { OUTWARD_CODE } from '../common/postcode.util';
import { OffersModule } from '../offers/offers.module';
import { systemResolver } from '../scraper/safety/pinned-lookup';
import { networkPolicyFromEnv } from '../scraper/safety/fixture-hosts';
import { SafeFetchService } from '../scraper/safety/safe-fetch.service';
import { HOST_RESOLVER, NETWORK_POLICY } from '../scraper/scraper.tokens';
import { AddonFile, AddonFileSchema, AddonKey, AddonOrder, AddonOrderSchema, AddonOrderStatus, AddonProduct, AddonProductSchema, LEAD_PLACES, LeadPlace } from '../schemas/addon.schema';
import { AnalyticsEvent, AnalyticsEventSchema } from '../schemas/analytics-event.schema';
import { Offer, OfferSchema } from '../schemas/offer.schema';
import { Payment, PaymentSchema } from '../schemas/payment.schema';
import { AddonFilesService, MAX_MENUS, MAX_PHOTOS } from './addon-files.service';
import { AddonsAdminService, STAFF_MOVES } from './addons-admin.service';
import { AddonsService } from './addons.service';
import { AddonFilesController, AdminContentController, ContentOrdersController } from './content-orders.controller';
import { ContentOrdersService } from './content-orders.service';
import { FoodbellLeadsService } from './foodbell-leads.service';
import { LocalDealsService } from './local-deals.service';
import { OrderLinksService } from './order-links.service';
import { OrderStagesService } from './order-stages.service';
import { AdminSetupController, BusinessServicesController, ServiceOrdersController, SetupOrdersController } from './setup-orders.controller';
import { SetupOrdersService } from './setup-orders.service';

class OrderDto {
  @IsEnum(AddonKey) productKey: AddonKey;
  @IsOptional() @IsMongoId() offerId?: string;
  @IsOptional() @IsISO8601() sendAt?: string;
  @IsOptional() @Matches(OUTWARD_CODE, { message: 'Choose an area to send it to' }) area?: string;
  @IsOptional() @IsString() @MaxLength(1000) brief?: string;
  @IsOptional() @IsString() @MaxLength(30) contactPhone?: string;
  // Services
  @IsOptional() @IsArray() @ArrayMaxSize(MAX_PHOTOS) @IsMongoId({ each: true }) photoIds?: string[];
  // Done-for-you setup
  @IsOptional() @IsArray() @ArrayMaxSize(MAX_MENUS) @IsMongoId({ each: true }) menuIds?: string[];
  @IsOptional() @IsString() @MaxLength(500) menuUrl?: string;
  @IsOptional() @IsString() @MaxLength(1000) offersWanted?: string;
  @IsOptional() @IsString() @MaxLength(300) deliveryAddress?: string;
  // Posts and videos
  @IsOptional() @IsMongoId() logoId?: string;
  @IsOptional() @IsBoolean() rights?: boolean;
  // Foodbell, with contactPhone
  @IsOptional() @IsString() @MaxLength(120) takeawayName?: string;
  @IsOptional() @IsString() @MaxLength(80) contactName?: string;
  @IsOptional() @IsBoolean() agreed?: boolean;
  @IsOptional() @IsIn(LEAD_PLACES) place?: LeadPlace;
}

class ReachQuery {
  @IsOptional() @IsISO8601() sendAt?: string;
  @IsOptional() @Matches(OUTWARD_CODE, { message: 'Choose an area to send it to' }) area?: string;
}

class AddonProductDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(60) name?: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.5) @Max(10_000) price?: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10_000) cost?: number | null;
  // Posts and videos
  @IsOptional() @IsInt() @Min(1) @Max(60) deliveryDays?: number;
  // Foodbell. Either may be cleared while it is off sale
  @IsOptional() @ValidateIf((dto: AddonProductDto) => dto.leadEmail !== '') @IsEmail({}, { message: 'Enter an email address for the leads' }) @MaxLength(200) leadEmail?: string;
  @IsOptional() @IsString() @MaxLength(300) setupTerms?: string;
  // The rest is for the alert; the test takeaways are for everything
  @IsOptional() @IsInt() @Min(1) @Max(10_000) minReach?: number;
  @IsOptional() @IsBoolean() approvalRequired?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_DEALS_PER_WEEK) perWeek?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsMongoId({ each: true }) testBusinessIds?: string[];
  @IsOptional() @IsBoolean() active?: boolean;
}

class OrdersQuery {
  @IsOptional() @IsIn(['alert', 'work']) kind?: 'alert' | 'work';
  @IsOptional() @IsString() @MaxLength(100) status?: string;
  @IsOptional() @IsEnum(AddonKey) product?: AddonKey;
  @IsOptional() @IsMongoId() businessId?: string;
}

class FoodbellStatsQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(730) days?: number;
}

class UpdateOrderDto {
  @IsOptional() @IsIn(STAFF_MOVES) status?: AddonOrderStatus;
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

  @Get('foodbell')
  foodbell(@Param('businessId') businessId: string, @CurrentUser() user: AuthUser) {
    return this.service.foodbellOffer(businessId, user);
  }

  @Post('foodbell/dismiss')
  dismissFoodbell(@Param('businessId') businessId: string, @CurrentUser() user: AuthUser) {
    return this.service.dismissFoodbell(businessId, user);
  }

  @Get('reach')
  reach(@Param('businessId') businessId: string, @Query() query: ReachQuery, @CurrentUser() user: AuthUser) {
    return this.service.reachAt(businessId, query, user);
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

  @Post(':id/pay')
  pay(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.service.resumePayment(id, user);
  }
}

@Controller('admin/addons')
export class AdminAddonsController {
  constructor(
    private readonly admin: AddonsAdminService,
    private readonly leads: FoodbellLeadsService,
  ) {}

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

  // Shown with the promotions, which all staff can see
  @RequireCapability(Capability.ADMIN_PANEL)
  @Get('alert')
  alert() {
    return this.admin.alert();
  }

  // How many customers said yes to paid alerts, by area
  @RequireCapability(Capability.ADMIN_PANEL)
  @Get('alert-audience')
  alertAudience() {
    return this.admin.alertAudience();
  }

  // Views, clicks and leads from the owners' dashboard
  @RequireCapability(Capability.ADMIN_PANEL)
  @Get('foodbell')
  foodbell(@Query() query: FoodbellStatsQuery) {
    return this.leads.stats(query.days ?? 30);
  }

  @RequireCapability(Capability.BUSINESS_EDIT)
  @Post('orders/:id/send-lead')
  sendLead(@Param('id') id: string) {
    return this.leads.sendAgain(id);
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

  @RequireCapability(Capability.PROMOTIONS_MANAGE)
  @Post('orders/:id/approve')
  approve(@Param('id') id: string) {
    return this.admin.approve(id);
  }

  @RequireCapability(Capability.BUSINESS_EDIT)
  @Post('orders/:id/cancel')
  cancel(@Param('id') id: string, @Body() dto: CancelOrderDto, @CurrentUser() user: AuthUser) {
    return this.admin.cancel(id, dto.reason, user);
  }
}

/** Alerts go out at their time, unpaid orders and unused photos are let go, failed refunds are tried again, order links are checked. */
@Injectable()
export class AddonsJobs {
  private readonly logger = new Logger(AddonsJobs.name);

  constructor(
    private readonly addons: AddonsService,
    private readonly deals: LocalDealsService,
    private readonly links: OrderLinksService,
    private readonly files: AddonFilesService,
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
    await this.files.removeUnused();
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
    BusinessesModule,
    OffersModule,
    MongooseModule.forFeature([
      { name: AddonProduct.name, schema: AddonProductSchema },
      { name: AddonOrder.name, schema: AddonOrderSchema },
      { name: AddonFile.name, schema: AddonFileSchema },
      { name: Offer.name, schema: OfferSchema },
      { name: Payment.name, schema: PaymentSchema },
      { name: AnalyticsEvent.name, schema: AnalyticsEventSchema },
    ]),
  ],
  controllers: [
    BusinessAddonsController,
    BusinessServicesController,
    AddonOrdersController,
    ServiceOrdersController,
    ContentOrdersController,
    SetupOrdersController,
    AdminAddonsController,
    AdminContentController,
    AdminSetupController,
    AddonFilesController,
  ],
  providers: [
    AddonsService,
    AddonsAdminService,
    AddonFilesService,
    OrderStagesService,
    ContentOrdersService,
    SetupOrdersService,
    FoodbellLeadsService,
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
