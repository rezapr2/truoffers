import { Body, Controller, Delete, Get, Param, Patch, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsISO8601, IsMongoId, IsNumber, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { IMAGE_URL } from '../businesses/businesses.dto';
import { AuthUser, CurrentUser } from '../common/decorators';
import { Capability, RequireCapability } from '../common/permissions';
import { CreateOfferDto } from '../offers/offers.dto';
import { MAX_MENUS, MAX_PHOTOS, OWNER_FILE_KINDS, OwnerFileKind, UPLOAD_BYTES } from './addon-files.service';
import { isContent } from './addon-products';
import { AddonsService } from './addons.service';
import { ContentOrdersService } from './content-orders.service';
import { OrderStagesService } from './order-stages.service';
import { SetupOrdersService } from './setup-orders.service';

class UploadDto {
  @IsIn(OWNER_FILE_KINDS) kind: OwnerFileKind;
}

class ReplyDto {
  @IsOptional() @IsString() @MaxLength(2000) text?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(MAX_PHOTOS) @IsMongoId({ each: true }) photoIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(MAX_MENUS) @IsMongoId({ each: true }) menuIds?: string[];
}

// `readyAt` is the version the owner was looking at
class ApproveSetupDto {
  @IsISO8601() readyAt: string;
}

class SetupChangesDto {
  @IsISO8601() readyAt: string;
  @IsString() @MaxLength(2000) text: string;
}

class AskDto {
  // The owner reads this
  @IsString() @MinLength(3) @MaxLength(2000) text: string;
}

class SendDto {
  // The owner reads this
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

class CopyFileDto {
  @IsMongoId() fileId: string;
}

class DraftDishDto {
  @IsOptional() @IsMongoId() _id?: string;
  @IsOptional() @IsString() @MaxLength(60) section?: string;
  @IsString() @MinLength(1) @MaxLength(120) name: string;
  @IsOptional() @IsString() @MaxLength(400) description?: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10_000) price: number;
}

class DraftDto {
  @IsOptional() @IsString() @MaxLength(1500) description?: string;
  @IsOptional() @IsObject() openingHours?: Record<string, string>;
  @IsOptional() @Matches(IMAGE_URL, { message: 'Upload the logo again' }) logoUrl?: string;
  @IsOptional() @Matches(IMAGE_URL, { message: 'Upload the cover photo again' }) coverUrl?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @Matches(IMAGE_URL, { each: true, message: 'Upload the photos again' }) photos?: string[];
  @IsOptional() @Matches(/^\/api\/files\/public\/\S+\.pdf$/, { message: 'Upload the menu PDF again' }) menuPdfUrl?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => DraftDishDto) menu?: DraftDishDto[];
}

/** What a takeaway can order from our team, and the files it sends with an order. */
@Controller('businesses/:businessId/addons')
export class BusinessServicesController {
  constructor(private readonly addons: AddonsService) {}

  @Get('content')
  content(@Param('businessId') businessId: string, @CurrentUser() user: AuthUser) {
    return this.addons.content(businessId, user);
  }

  @Get('setup')
  setup(@Param('businessId') businessId: string, @CurrentUser() user: AuthUser) {
    return this.addons.setup(businessId, user);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('files')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: UPLOAD_BYTES } }))
  upload(@Param('businessId') businessId: string, @Body() dto: UploadDto, @UploadedFile() file: { buffer: Buffer; originalname: string } | undefined, @CurrentUser() user: AuthUser) {
    return this.addons.uploadFile(businessId, dto.kind, file, user);
  }
}

/** One order for its owner, whatever the team is making. */
@Controller('addon-orders')
export class ServiceOrdersController {
  constructor(
    private readonly stages: OrderStagesService,
    private readonly content: ContentOrdersService,
    private readonly setup: SetupOrdersService,
  ) {}

  @Get(':id')
  async detail(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    const order = await this.stages.load(id, user);
    return isContent(order.productKey) ? this.content.detail(order) : this.setup.detail(order);
  }

  @Post(':id/reply')
  async reply(@Param('id') id: string, @Body() dto: ReplyDto, @CurrentUser() user: AuthUser) {
    const order = await this.stages.reply(id, dto, user);
    return isContent(order.productKey) ? this.content.detail(order) : this.setup.detail(order);
  }
}

/** The owner's answer to a finished setup. */
@Controller('addon-orders/:id/setup')
export class SetupOrdersController {
  constructor(private readonly setup: SetupOrdersService) {}

  @Post('approve')
  approve(@Param('id') id: string, @Body() dto: ApproveSetupDto, @CurrentUser() user: AuthUser) {
    return this.setup.approve(id, dto, user);
  }

  @Post('changes')
  changes(@Param('id') id: string, @Body() dto: SetupChangesDto, @CurrentUser() user: AuthUser) {
    return this.setup.requestChanges(id, dto, user);
  }
}

/** The team's screen for one setup. Asking the owner something works for posts and videos too. */
@RequireCapability(Capability.BUSINESS_EDIT)
@Controller('admin/addons/orders/:id')
export class AdminSetupController {
  constructor(
    private readonly stages: OrderStagesService,
    private readonly setup: SetupOrdersService,
  ) {}

  @Post('ask')
  async ask(@Param('id') id: string, @Body() dto: AskDto) {
    const { _id, status } = await this.stages.ask(id, dto.text);
    return { _id, status };
  }

  @Get('setup')
  work(@Param('id') id: string) {
    return this.setup.work(id);
  }

  @Patch('setup')
  save(@Param('id') id: string, @Body() dto: DraftDto) {
    return this.setup.saveDraft(id, dto);
  }

  @Post('setup/files')
  copy(@Param('id') id: string, @Body() dto: CopyFileDto) {
    return this.setup.copyFile(id, dto.fileId);
  }

  @Post('setup/offers')
  addOffer(@Param('id') id: string, @Body() dto: CreateOfferDto, @CurrentUser() user: AuthUser) {
    return this.setup.addOffer(id, dto, user);
  }

  @Delete('setup/offers/:offerId')
  removeOffer(@Param('id') id: string, @Param('offerId') offerId: string, @CurrentUser() user: AuthUser) {
    return this.setup.removeOffer(id, offerId, user);
  }

  @Post('setup/send')
  send(@Param('id') id: string, @Body() dto: SendDto) {
    return this.setup.send(id, dto.note);
  }

  @Post('setup/poster-sent')
  posterSent(@Param('id') id: string) {
    return this.setup.posterSent(id);
  }
}
