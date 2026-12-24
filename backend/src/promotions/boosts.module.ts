import { Body, Controller, Get, Injectable, Module, Param, ParseEnumPipe, Post, Put, Query } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsEnum, IsISO8601, IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';
import { CurrentUser } from '../common/decorators';
import { BoostPlace } from '../common/enums';
import { Capability, RequireCapability } from '../common/permissions';
import { Boost, BoostSchema } from '../schemas/boost.schema';
import { Business, BusinessSchema } from '../schemas/business.schema';
import { Offer, OfferSchema } from '../schemas/offer.schema';
import { Promotion, PromotionSchema } from '../schemas/promotion.schema';
import { BoostsService } from './boosts.service';

class UpdateBoostDto {
  @IsOptional() @IsMongoId() offerId?: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @IsEnum(BoostPlace, { each: true }) places: BoostPlace[];
  @IsOptional() @IsBoolean() everyone?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) @MaxLength(10, { each: true }) areas?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsMongoId({ each: true }) categoryIds?: string[];
  @IsOptional() @IsISO8601() startsAt?: string;
  @IsISO8601() endsAt: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  @IsOptional() @IsBoolean() tellOwner?: boolean;
}

class CreateBoostDto extends UpdateBoostDto {
  @IsMongoId() businessId: string;
}

class OrderDto {
  @IsArray() @ArrayMaxSize(500) @IsMongoId({ each: true }) ids: string[];
}

/** Super admins only (promotions.manage); the rest of the team can look. */
@Controller('admin/boosts')
export class AdminBoostsController {
  constructor(private readonly service: BoostsService) {}

  @RequireCapability(Capability.ADMIN_PANEL)
  @Get()
  list(@Query('past') past?: string) {
    return this.service.list(past === 'true');
  }

  @RequireCapability(Capability.PROMOTIONS_MANAGE)
  @Post()
  create(@Body() dto: CreateBoostDto, @CurrentUser('userId') userId: string) {
    return this.service.create(dto, userId);
  }

  @RequireCapability(Capability.PROMOTIONS_MANAGE)
  @Put('order/:place')
  reorder(@Param('place', new ParseEnumPipe(BoostPlace)) place: BoostPlace, @Body() dto: OrderDto) {
    return this.service.reorder(place, dto.ids);
  }

  @RequireCapability(Capability.PROMOTIONS_MANAGE)
  @Put(':id')
  update(@Param('id') id: string, @Body() dto: UpdateBoostDto) {
    return this.service.update(id, dto);
  }

  @RequireCapability(Capability.PROMOTIONS_MANAGE)
  @Post(':id/stop')
  stop(@Param('id') id: string) {
    return this.service.stop(id);
  }
}

/** Boosts start and stop showing by their times alone; this only tells the owners. */
@Injectable()
export class BoostsJobs {
  constructor(private readonly service: BoostsService) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  run() {
    return this.service.announceDue();
  }
}

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Boost.name, schema: BoostSchema },
      { name: Business.name, schema: BusinessSchema },
      { name: Offer.name, schema: OfferSchema },
      { name: Promotion.name, schema: PromotionSchema },
    ]),
  ],
  controllers: [AdminBoostsController],
  providers: [BoostsService, BoostsJobs],
  exports: [BoostsService],
})
export class BoostsModule {}
