import { BadRequestException, Body, Controller, Delete, HttpCode, Injectable, Logger, Module, Put } from '@nestjs/common';
import { InjectModel, MongooseModule } from '@nestjs/mongoose';
import { Cron } from '@nestjs/schedule';
import { Throttle } from '@nestjs/throttler';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Model, Types } from 'mongoose';
import { CurrentUser, Public } from '../common/decorators';
import { geocodePostcode, outwardCode } from '../common/postcode.util';
import { FcmService } from '../platform/fcm.service';
import { APP_DEVICE_APPS, APP_DEVICE_PLATFORMS, AppDevice, AppDeviceApp, AppDeviceDocument, AppDevicePlatform } from '../schemas/app-device.schema';
import { Category, CategoryDocument, CategorySchema } from '../schemas/category.schema';
import { NEARBY_MAX_RADIUS_MILES } from '../platform/nearby-alerts.service';

// Firebase installation IDs are 22 URL-safe base64 characters today; allow some room
const INSTALLATION_ID = /^[A-Za-z0-9_-]{16,64}$/;
const DISTRICT = /^[A-Z]{1,2}\d[A-Z\d]?$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** A phone not seen for this long is forgotten. */
export const DEVICE_IDLE_DAYS = 90;

export class RegisterDeviceDto {
  @IsString() @Matches(INSTALLATION_ID, { message: 'installationId is not a Firebase installation ID' }) installationId: string;
  // The phone's previous ID after Firebase gave it a new one (restored backup, cleared data): that record is removed
  @IsOptional() @IsString() @Matches(INSTALLATION_ID) previousInstallationId?: string;
  @IsOptional() @IsIn(APP_DEVICE_PLATFORMS) platform?: AppDevicePlatform;
  // TruOffers Business says so; the customers' app doesn't send this
  @IsOptional() @IsIn(APP_DEVICE_APPS) app?: AppDeviceApp;

  // Where "near you" is: a position (the app looks postcodes up itself), or a postcode for us to look up
  @ValidateIf((o: RegisterDeviceDto) => o.lng !== undefined) @IsLatitude() lat?: number;
  @ValidateIf((o: RegisterDeviceDto) => o.lat !== undefined) @IsLongitude() lng?: number;
  @IsOptional() @IsString() @MaxLength(10) postcode?: string;
  @IsOptional() @IsString() @MaxLength(4) area?: string;

  @IsOptional() @IsInt() @Min(1) @Max(NEARBY_MAX_RADIUS_MILES) radiusMiles?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(40) @IsString({ each: true }) @MaxLength(60, { each: true }) @Matches(SLUG, { each: true }) cuisines?: string[];
  @IsOptional() @IsBoolean() nearbyAlerts?: boolean;
  @IsOptional() @IsBoolean() followAlerts?: boolean;
  @IsOptional() @IsString() @MaxLength(20) appVersion?: string;
  @IsOptional() @IsString() @MaxLength(80) device?: string;
}

export class ForgetDeviceDto {
  @IsString() @Matches(INSTALLATION_ID) installationId: string;
}

/** About 1 km: enough for "near you", without keeping where someone is exactly. */
const round2 = (n: number) => Math.round(n * 100) / 100;

@Injectable()
export class AppDevicesService {
  private readonly logger = new Logger(AppDevicesService.name);

  constructor(
    @InjectModel(AppDevice.name) private readonly devices: Model<AppDeviceDocument>,
    @InjectModel(Category.name) private readonly categories: Model<CategoryDocument>,
    private readonly fcm: FcmService,
  ) {}

  /**
   * The app sends its whole state each time something changes and when it opens: its installation ID, where "near you" is,
   * the distance, cuisines and which alerts are on. A signed-in request links the phone to the account; one without
   * a session unlinks it. `linked` tells the app which happened, so it can notice a session that has expired.
   * The business app has no place, cuisines or offer alerts: whatever it sends of those is left out.
   */
  async register(input: RegisterDeviceDto, userId?: string) {
    const business = input.app === 'business';
    const dto: RegisterDeviceDto = business
      ? {
          installationId: input.installationId,
          previousInstallationId: input.previousInstallationId,
          platform: input.platform,
          appVersion: input.appVersion,
          device: input.device,
          nearbyAlerts: false,
          followAlerts: false,
        }
      : input;
    let location: { type: 'Point'; coordinates: [number, number] } | undefined;
    let area = dto.area?.trim().toUpperCase() || undefined;
    if (area && !DISTRICT.test(area)) area = undefined;
    if (dto.lat !== undefined && dto.lng !== undefined) {
      location = { type: 'Point', coordinates: [round2(dto.lng), round2(dto.lat)] };
    } else if (dto.postcode?.trim()) {
      const geo = await geocodePostcode(dto.postcode);
      if (!geo) throw new BadRequestException('We could not find that postcode. Try a full postcode like M14 5TQ.');
      location = { type: 'Point', coordinates: [round2(geo.lng), round2(geo.lat)] };
      area = geo.area || outwardCode(dto.postcode);
    }

    const cuisines = [...new Set(dto.cuisines ?? [])];
    const categoryIds = cuisines.length ? (await this.categories.find({ slug: { $in: cuisines } }).select('_id').lean()).map((c) => c._id) : [];

    if (dto.previousInstallationId && dto.previousInstallationId !== dto.installationId) {
      await this.devices.deleteOne({ installationId: dto.previousInstallationId });
    }

    const set: Record<string, unknown> = {
      platform: dto.platform ?? 'android',
      app: business ? 'business' : 'customer',
      radiusMiles: dto.radiusMiles ?? 5,
      cuisines,
      categoryIds,
      nearbyAlerts: dto.nearbyAlerts ?? true,
      followAlerts: dto.followAlerts ?? true,
      appVersion: dto.appVersion,
      device: dto.device,
      lastSeenAt: new Date(),
    };
    const unset: Record<string, 1> = {};
    if (location) {
      set.location = location;
      set.area = area;
    } else {
      // No place chosen (yet): no nearby alerts
      unset.location = 1;
      unset.area = 1;
    }
    if (userId && Types.ObjectId.isValid(userId)) set.userId = new Types.ObjectId(userId);
    else unset.userId = 1;
    for (const key of Object.keys(set)) if (set[key] === undefined) delete set[key];

    const saved = await this.devices
      .findOneAndUpdate({ installationId: dto.installationId }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { upsert: true, new: true })
      .lean();
    return {
      registered: true,
      linked: !!saved?.userId,
      // Whether the server can send at all (false until Firebase is set up)
      pushEnabled: this.fcm.enabled,
      area: saved?.area ?? null,
      radiusMiles: saved?.radiusMiles,
      cuisines: saved?.cuisines ?? [],
      nearbyAlerts: saved?.nearbyAlerts,
      followAlerts: saved?.followAlerts,
    };
  }

  /** "Turn off notifications on this phone": the record goes, with its area and preferences. */
  async forget(installationId: string) {
    await this.devices.deleteOne({ installationId });
    return { forgotten: true };
  }

  /** Data minimisation: phones that haven't opened the app for 90 days (uninstalled, replaced) are deleted. */
  @Cron('30 4 * * *', { timeZone: 'Europe/London' })
  async forgetIdle(now = new Date()) {
    const cutoff = new Date(now.getTime() - DEVICE_IDLE_DAYS * 24 * 60 * 60 * 1000);
    const { deletedCount } = await this.devices.deleteMany({ lastSeenAt: { $lt: cutoff } });
    if (deletedCount) this.logger.log(`Forgot ${deletedCount} phone(s) not seen for ${DEVICE_IDLE_DAYS} days`);
    return deletedCount;
  }
}

/** The phones with our Android apps: register (anonymous or signed in) and forget. */
@Controller('app/devices')
export class AppDevicesController {
  constructor(private readonly service: AppDevicesService) {}

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Put()
  register(@Body() dto: RegisterDeviceDto, @CurrentUser('userId') userId?: string) {
    return this.service.register(dto, userId);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(200)
  @Delete()
  forget(@Body() dto: ForgetDeviceDto) {
    return this.service.forget(dto.installationId);
  }
}

@Module({
  imports: [MongooseModule.forFeature([{ name: Category.name, schema: CategorySchema }])],
  controllers: [AppDevicesController],
  providers: [AppDevicesService],
})
export class AppDevicesModule {}
