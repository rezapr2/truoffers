import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Patch, Post, Query } from '@nestjs/common';
import { InjectModel, MongooseModule } from '@nestjs/mongoose';
import { IsBoolean, IsIn, IsMongoId, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import * as bcrypt from 'bcryptjs';
import { Model, Types } from 'mongoose';
import { User, UserDocument } from '../schemas/user.schema';
import { Business, BusinessDocument, BusinessSchema } from '../schemas/business.schema';
import { Offer, OfferDocument, OfferSchema } from '../schemas/offer.schema';
import { UserSchema } from '../schemas/user.schema';
import { CurrentUser, Public } from '../common/decorators';
import { AdminModule } from '../admin/admin.module';
import { AdminUsersService } from '../admin/admin-users.service';
import { checkSignedValue } from '../platform/crypto';
import { PhoneVerificationService } from '../platform/phone-verification.service';
import { readTextOptOutToken } from '../platform/text-opt-out';
import { normaliseUkPhone } from '../common/business-identity';
import { BusinessStatus, PUBLIC_OFFER_STATUSES } from '../common/enums';
import { localDealsPoint, postcodeDistrict } from '../common/local-deals';
import { PUBLIC_OFFER_PROJECTION } from '../common/public-offer';
import { AnalyticsModule, AnalyticsService } from '../analytics/analytics.module';
import { AddonProduct, AddonProductSchema } from '../schemas/addon.schema';
import { LocalDealsConsentService } from './local-deals-consent.service';

class FollowDto {
  @IsMongoId() businessId: string;
}

class AlertPhoneDto {
  @IsString() @MaxLength(30) phone: string;
}

class AlertCodeDto {
  @IsString() @MinLength(4) @MaxLength(8) code: string;
}

class SaveOfferDto {
  @IsMongoId() offerId: string;
}

class UpdateMeDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(80) name?: string;
  @IsOptional() @IsString() @MaxLength(10) postcode?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  // Alerts when a followed takeaway posts an offer: email, and text (once a mobile is confirmed)
  @IsOptional() @IsBoolean() offerAlerts?: boolean;
  @IsOptional() @IsBoolean() offerAlertsSms?: boolean;
  // Marketing consent per channel (campaigns)
  @IsOptional() @IsBoolean() marketingEmails?: boolean;
  @IsOptional() @IsBoolean() marketingSms?: boolean;
  // Deals that takeaways nearby pay to send (src/addons)
  @IsOptional() @IsBoolean() localDeals?: boolean;
  // The question as it was shown (GET users/local-deals), sent with a yes
  @IsOptional() @IsString() @MaxLength(500) localDealsWording?: string;
}

class UnsubscribeDto {
  @IsOptional() @IsMongoId() u?: string;
  @IsOptional() @IsString() @MaxLength(64) s?: string;
  @IsOptional() @IsIn(['email', 'sms', 'deals']) c?: 'email' | 'sms' | 'deals';
  // The short link in texts has everything in one token
  @IsOptional() @IsString() @MaxLength(64) t?: string;
}

class DeleteMeDto {
  // Accounts with a password confirm with it; social sign-in accounts type DELETE
  @IsOptional() @IsString() @MaxLength(200) password?: string;
  @IsOptional() @IsString() confirm?: string;
}

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
    @InjectModel(Business.name) private businessModel: Model<BusinessDocument>,
    @InjectModel(Offer.name) private offerModel: Model<OfferDocument>,
    private readonly analytics: AnalyticsService,
    private readonly phoneVerification: PhoneVerificationService,
    private readonly dealsConsent: LocalDealsConsentService,
  ) {}

  /** Text alerts, step one: send a code to the mobile that should get them. */
  async alertPhoneStart(userId: string, rawPhone: string) {
    const phone = normaliseUkPhone(rawPhone);
    if (!phone) throw new BadRequestException('Enter a UK mobile number, e.g. 07700 900123');
    const started = await this.phoneVerification.start(phone, 'sms');
    await this.userModel.updateOne({ _id: userId }, { $set: { pendingAlertPhone: phone, ...(started.codeHash ? { pendingAlertCodeHash: started.codeHash } : {}) }, ...(started.codeHash ? {} : { $unset: { pendingAlertCodeHash: 1 } }) });
    return { sent: true, phoneHint: `•••• ${phone.slice(-3)}`, ...(started.devCode && process.env.NODE_ENV !== 'production' ? { devCode: started.devCode } : {}) };
  }

  /** Step two: the code proves the number, and text alerts switch on. */
  async alertPhoneVerify(userId: string, code: string) {
    const user = await this.userModel.findById(userId).select('+pendingAlertPhone +pendingAlertCodeHash');
    if (!user?.pendingAlertPhone) throw new BadRequestException('Enter your mobile number first');
    if (!(await this.phoneVerification.check(user.pendingAlertPhone, code.trim(), user.pendingAlertCodeHash))) {
      throw new BadRequestException('That code is not right');
    }
    user.set({ offerAlertPhone: user.pendingAlertPhone, offerAlertsSms: true, pendingAlertPhone: undefined, pendingAlertCodeHash: undefined });
    await user.save();
    return this.alertSettings(user);
  }

  alertSettings(user: Pick<UserDocument, 'offerAlerts' | 'offerAlertsSms' | 'offerAlertPhone'>) {
    return {
      offerAlerts: user.offerAlerts !== false,
      offerAlertsSms: !!(user.offerAlertsSms && user.offerAlertPhone),
      offerAlertPhoneHint: user.offerAlertPhone ? `•••• ${user.offerAlertPhone.slice(-3)}` : null,
    };
  }

  async toggleFollow(userId: string, businessId: string) {
    const user = await this.userModel.findById(userId);
    if (!user) throw new NotFoundException('User not found');
    const business = await this.businessModel.exists({ _id: businessId, status: BusinessStatus.ACTIVE });
    const following = user.followedBusinesses.includes(businessId);
    if (!following && !business) throw new BadRequestException('That takeaway is not listed');
    user.followedBusinesses = following ? user.followedBusinesses.filter((b) => b !== businessId) : [...user.followedBusinesses, businessId];
    await user.save();
    await this.businessModel.findByIdAndUpdate(businessId, { $inc: { followerCount: following ? -1 : 1 } });
    await this.analytics.record(following ? 'unfollow' : 'follow', { businessId });
    return { following: !following, followedBusinesses: user.followedBusinesses };
  }

  async toggleSaveOffer(userId: string, offerId: string) {
    const user = await this.userModel.findById(userId);
    if (!user) throw new NotFoundException('User not found');
    const saved = user.savedOffers.includes(offerId);
    user.savedOffers = saved ? user.savedOffers.filter((o) => o !== offerId) : [...user.savedOffers, offerId];
    await user.save();
    return { saved: !saved, savedOffers: user.savedOffers };
  }

  async updateMe(userId: string, dto: UpdateMeDto) {
    const user = await this.userModel.findById(userId);
    if (!user) throw new NotFoundException('User not found');
    const before = { postcode: user.postcode, localDeals: !!user.localDeals };
    if (dto.name) user.name = dto.name;
    if (dto.postcode !== undefined) user.postcode = dto.postcode.toUpperCase().trim() || undefined;
    if (dto.phone !== undefined) user.phone = dto.phone.trim() || undefined;
    if (dto.offerAlerts !== undefined) user.offerAlerts = dto.offerAlerts;
    if (dto.offerAlertsSms !== undefined) {
      if (dto.offerAlertsSms && !user.offerAlertPhone) throw new BadRequestException('Confirm your mobile number first');
      user.offerAlertsSms = dto.offerAlertsSms;
    }
    if (dto.marketingEmails !== undefined || dto.marketingSms !== undefined) {
      if (dto.marketingEmails !== undefined) user.marketingEmails = dto.marketingEmails;
      if (dto.marketingSms !== undefined) user.marketingSms = dto.marketingSms;
      user.marketingConsentAt = new Date();
    }
    if (dto.localDeals !== undefined) user.localDeals = dto.localDeals;
    if (user.localDeals && !user.postcode) {
      if (dto.localDeals) throw new BadRequestException({ message: 'Add your postcode first, so we know which takeaways are near you.', code: 'postcode_needed' });
      // The postcode was taken off: nowhere is local any more
      user.localDeals = false;
    }
    if (user.localDeals && !before.localDeals) {
      const { wording, perWeek } = await this.dealsConsent.agreed(dto.localDealsWording);
      user.set({ localDealsConsentAt: new Date(), localDealsWording: wording, localDealsPerWeek: perWeek, localDealsEndedAt: undefined });
    }
    if (!user.localDeals && before.localDeals) user.localDealsEndedAt = new Date();
    if (user.localDeals) user.localDealsArea = postcodeDistrict(user.postcode) ?? undefined;
    if (!user.localDeals) user.localDealsPoint = undefined;
    else if (!user.localDealsPoint || user.postcode !== before.postcode) {
      const point = await localDealsPoint(user.postcode!);
      if (!point && !before.localDeals) throw new BadRequestException({ message: 'We couldn’t find that postcode. Check it and try again.', code: 'postcode_needed' });
      // A new postcode that can't be looked up just now is tried again by LocalDealsService.locateMissing
      user.localDealsPoint = point ?? undefined;
    }
    await user.save();
    return {
      name: user.name,
      postcode: user.postcode,
      phone: user.phone,
      ...this.alertSettings(user),
      marketingEmails: user.marketingEmails,
      marketingSms: user.marketingSms,
      localDeals: user.localDeals,
    };
  }

  /** The unsubscribe link in emails and texts works without signing in; the signature proves who it's for. */
  async unsubscribe(input: UnsubscribeDto) {
    const { userId, channel } = this.unsubscribeTarget(input);
    const off = {
      email: { marketingEmails: false, marketingConsentAt: new Date() },
      sms: { marketingSms: false, marketingConsentAt: new Date() },
      alerts_sms: { offerAlertsSms: false },
      deals: { localDeals: false },
    }[channel];
    const result = await this.userModel.updateOne({ _id: userId }, { $set: off, ...(channel === 'deals' ? { $unset: { localDealsPoint: 1 } } : {}) });
    if (!result.matchedCount) throw new NotFoundException('Account not found');
    // The day they first turned it off: the same link can be opened again
    if (channel === 'deals') await this.userModel.updateOne({ _id: userId, localDealsConsentAt: { $exists: true }, localDealsEndedAt: { $exists: false } }, { $set: { localDealsEndedAt: new Date() } });
    return { unsubscribed: true, channel };
  }

  private unsubscribeTarget(input: UnsubscribeDto): { userId: string; channel: 'email' | 'sms' | 'alerts_sms' | 'deals' } {
    const text = input.t ? readTextOptOutToken(input.t) : null;
    if (text) return { userId: text.userId, channel: text.kind === 'alerts' ? 'alerts_sms' : 'sms' };
    const channel = input.c ?? 'email';
    if (!input.t && input.u && input.s && checkSignedValue(`unsubscribe:${channel}`, input.u, input.s)) return { userId: input.u, channel };
    throw new BadRequestException('This unsubscribe link is not valid. Sign in and change your preferences on your account page.');
  }

  async checkDeletion(userId: string, dto: DeleteMeDto) {
    const user = await this.userModel.findById(userId).select('+passwordHash');
    if (!user) throw new NotFoundException('User not found');
    if (user.passwordHash) {
      if (!dto.password || !(await bcrypt.compare(dto.password, user.passwordHash))) throw new ForbiddenException('That password is not right');
    } else if (dto.confirm !== 'DELETE') {
      throw new BadRequestException('Type DELETE to confirm');
    }
  }

  /** The customer's saved offers and followed takeaways, without those of a takeaway that is off the site. */
  async saved(userId: string) {
    const user = await this.userModel.findById(userId).lean();
    if (!user) throw new NotFoundException('User not found');
    const offerIds = user.savedOffers.filter((id) => Types.ObjectId.isValid(id));
    const [offers, businesses] = await Promise.all([
      this.offerModel
        .find({ _id: { $in: offerIds }, status: { $in: PUBLIC_OFFER_STATUSES } })
        .select(PUBLIC_OFFER_PROJECTION)
        .populate({ path: 'businessId', match: { status: BusinessStatus.ACTIVE }, select: 'name slug town postcodeArea verificationLevel isFoodbellClient reviews logoUrl coverUrl photos openingHours holidayHours categories', populate: { path: 'categories', select: 'name slug emoji' } })
        .lean(),
      this.followedTakeaways(user.followedBusinesses),
    ]);
    // The populate leaves businessId empty when the takeaway isn't public
    return { offers: offers.filter((o) => o.businessId), businesses };
  }

  /** The followed takeaways that are on the site, with what their card shows: on Following and on Account. */
  private followedTakeaways(ids: string[]) {
    return this.businessModel
      .find({ _id: { $in: ids.filter((id) => Types.ObjectId.isValid(id)) }, status: BusinessStatus.ACTIVE })
      .select('name slug town postcodeArea logoUrl verificationLevel isFoodbellClient reviews activeOfferCount followerCount categories')
      .populate('categories', 'name slug emoji')
      .lean();
  }

  /**
   * The customer's Following feed, where they land after signing in: live offers from the takeaways they follow
   * (newest first), and those takeaways.
   */
  async following(userId: string) {
    const user = await this.userModel.findById(userId).select('followedBusinesses').lean();
    if (!user) throw new NotFoundException('User not found');
    const businesses = await this.followedTakeaways(user.followedBusinesses);
    const offers = await this.offerModel
      .find({ businessId: { $in: businesses.map((b) => b._id) }, status: { $in: PUBLIC_OFFER_STATUSES } })
      .select(PUBLIC_OFFER_PROJECTION)
      .sort({ createdAt: -1 })
      .limit(60)
      .populate({ path: 'businessId', select: 'name slug town postcodeArea verificationLevel isFoodbellClient reviews logoUrl coverUrl photos openingHours holidayHours categories', populate: { path: 'categories', select: 'name slug emoji' } })
      .lean();
    return { offers, businesses };
  }
}

@Controller('users')
export class UsersController {
  constructor(
    private readonly service: UsersService,
    private readonly adminUsers: AdminUsersService,
    private readonly dealsConsent: LocalDealsConsentService,
  ) {}

  @Post('me/alert-phone')
  alertPhoneStart(@CurrentUser('userId') userId: string, @Body() dto: AlertPhoneDto) {
    return this.service.alertPhoneStart(userId, dto.phone);
  }

  @Post('me/alert-phone/verify')
  alertPhoneVerify(@CurrentUser('userId') userId: string, @Body() dto: AlertCodeDto) {
    return this.service.alertPhoneVerify(userId, dto.code);
  }

  @Post('me/follow')
  toggleFollow(@CurrentUser('userId') userId: string, @Body() dto: FollowDto) {
    return this.service.toggleFollow(userId, dto.businessId);
  }

  @Post('me/save-offer')
  toggleSave(@CurrentUser('userId') userId: string, @Body() dto: SaveOfferDto) {
    return this.service.toggleSaveOffer(userId, dto.offerId);
  }

  // Asked at sign-up too, before there is an account
  @Public()
  @Get('local-deals')
  localDealsQuestion() {
    return this.dealsConsent.question();
  }

  @Patch('me')
  updateMe(@CurrentUser('userId') userId: string, @Body() dto: UpdateMeDto) {
    return this.service.updateMe(userId, dto);
  }

  // GDPR: delete my account (anonymised, like an admin erasure)
  @Delete('me')
  async deleteMe(@CurrentUser('userId') userId: string, @Body() dto: DeleteMeDto) {
    await this.service.checkDeletion(userId, dto);
    return this.adminUsers.eraseSelf(userId);
  }

  // From the link in an email or text, or the List-Unsubscribe one-click button (a POST from the mail provider)
  @Public()
  @HttpCode(200)
  @Post('unsubscribe')
  unsubscribe(@Query() query: UnsubscribeDto, @Body() body: UnsubscribeDto) {
    return this.service.unsubscribe({ u: body?.u ?? query.u, s: body?.s ?? query.s, c: body?.c ?? query.c, t: body?.t ?? query.t });
  }

  @Get('me/saved')
  saved(@CurrentUser('userId') userId: string) {
    return this.service.saved(userId);
  }

  @Get('me/following')
  following(@CurrentUser('userId') userId: string) {
    return this.service.following(userId);
  }
}

@Module({
  imports: [
    AnalyticsModule,
    AdminModule,
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: Business.name, schema: BusinessSchema },
      { name: Offer.name, schema: OfferSchema },
      { name: AddonProduct.name, schema: AddonProductSchema },
    ]),
  ],
  controllers: [UsersController],
  providers: [UsersService, LocalDealsConsentService],
})
export class UsersModule {}
