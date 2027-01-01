import { BadRequestException, ConflictException, HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Cron, CronExpression } from '@nestjs/schedule';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Model, Types } from 'mongoose';
import { BusinessesService } from '../businesses/businesses.service';
import { ClaimsAdminService } from '../claims/claims-admin.service';
import { ClaimsService } from '../claims/claims.service';
import { ActorContext } from '../common/actor-context';
import { BusinessAccessService } from '../common/business-access';
import { normaliseUkPhone } from '../common/business-identity';
import { AuthUser } from '../common/decorators';
import { BusinessMemberRole, ClaimStatus, isVerifiedLevel, OfferStatus, Role, VerificationLevel } from '../common/enums';
import { ActorKind } from '../common/scraper.enums';
import { isTownNear } from '../common/towns';
import { CreateOfferDto } from '../offers/offers.dto';
import { OfferPublishingService } from '../offers/offer-publishing.service';
import { OffersService } from '../offers/offers.service';
import { SettingsService } from '../platform/settings.service';
import { AuditService } from '../scraper/audit/audit.service';
import { AnalyticsEvent, AnalyticsEventDocument } from '../schemas/analytics-event.schema';
import { Business, BusinessDocument } from '../schemas/business.schema';
import { MenuItem, MenuItemDocument } from '../schemas/menu.schema';
import { Offer, OfferDocument } from '../schemas/offer.schema';
import { User, UserDocument, UserStatus } from '../schemas/user.schema';
import { FoodbellError, NOT_FROM_API, SYNC_UNFINISHED } from './foodbell.error';
import { dealToOffer, FoodbellSnapshot, FoodbellStore, offerHash, openingHoursFrom, storeAsText } from './foodbell.mapping';
import { SIGNATURE_HEADER, signRequest, verifyRequest } from './foodbell.signature';

const PROVIDER = 'foodbell';
const DAY = 24 * 3600_000;
// The periodic re-sync is a safety net for changes Foodbell couldn't announce.
const RESYNC_AFTER_MS = 6 * 3600_000;
const CONNECT_RETRY_MS = 2 * DAY;
// Someone is waiting on the page for this one
const LOOKUP_TIMEOUT_MS = 6_000;
// Offer statuses a sync leaves alone: ended, removed, or turned down by a moderator.
const FINAL = [OfferStatus.EXPIRED, OfferStatus.REMOVED];

/** A detail without what doesn't make it a different one: spacing, capitals, and how a phone number is written. */
const comparable = (field: string, value: string) => (field === 'phone' && normaliseUkPhone(value)) || value.replace(/\s+/g, '').toLowerCase();

interface FoodbellEvent {
  id: string;
  type: 'store.updated' | 'store.disconnected' | 'order.completed';
  storeId: string;
  data?: Record<string, unknown>;
}

export interface SyncSummary {
  at: string;
  menuItems: number;
  offers: { created: number; updated: number; unchanged: number; ended: number };
  // Deals that didn't become offers, and why (plan limits, coupon codes on Free, Foodbell-side reasons)
  skipped: { id: string; title?: string; reason: string }[];
  // Identity fields Foodbell has that differ from the listing: changed by the owner, not by a sync
  differences: { field: string; listing: string | null; foodbell: string | null }[];
}

/**
 * Blueprint §27, the Foodbell integration. An owner connects their Foodbell store with a one-time code from the
 * Foodbell dashboard; from then on the listing mirrors the store's profile, hours, menu and the deals the owner
 * publishes there. Foodbell tells us when something changes (webhook) and when an order we sent is done, so the
 * owner sees orders and revenue from TruOffers.
 *
 * Synced deals become offers through OffersService, as the owner: they obey the same plan limits, coupon-code
 * rules, moderation rules and verification holds as offers typed into the editor. The one difference is that they
 * don't wait for a moderator just because the business is on the Free plan (OfferPublishingService.decide).
 *
 * A connection also completes the owner's verification when the store is clearly the same takeaway (verifyOwner).
 */
@Injectable()
export class FoodbellService {
  private readonly logger = new Logger(FoodbellService.name);

  constructor(
    @InjectModel(Business.name) private readonly businesses: Model<BusinessDocument>,
    @InjectModel(Offer.name) private readonly offers: Model<OfferDocument>,
    @InjectModel(MenuItem.name) private readonly menu: Model<MenuItemDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
    @InjectModel(AnalyticsEvent.name) private readonly events: Model<AnalyticsEventDocument>,
    private readonly settings: SettingsService,
    private readonly access: BusinessAccessService,
    private readonly businessesService: BusinessesService,
    private readonly offersService: OffersService,
    private readonly publishing: OfferPublishingService,
    private readonly audit: AuditService,
    private readonly claims: ClaimsService,
    private readonly claimsAdmin: ClaimsAdminService,
  ) {}

  // ---------------------------------------------------------------------------------------------------
  // Talking to Foodbell
  // ---------------------------------------------------------------------------------------------------

  private async config() {
    const settings = await this.settings.get();
    const url = (process.env.FOODBELL_API_URL || settings.foodbellApiUrl || '').replace(/\/+$/, '');
    const secret = await this.settings.secret('foodbellSharedSecret');
    return url && secret ? { url, secret } : null;
  }

  async configured(): Promise<boolean> {
    return (await this.config()) !== null;
  }

  /** Whether owners can be verified with a code to the number Foodbell has on file. */
  async verificationEnabled(): Promise<boolean> {
    return (await this.settings.get()).foodbellVerification && (await this.configured());
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown, timeoutMs = 20_000): Promise<T> {
    const config = await this.config();
    if (!config) throw new ServiceUnavailableException('The Foodbell connection is not set up yet. Please try again later.');
    const url = new URL(`${config.url}${path}`);
    const raw = body === undefined ? '' : JSON.stringify(body);
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'TruOffers-Foodbell/1.0',
          [SIGNATURE_HEADER]: signRequest(config.secret, method, url.pathname + url.search, raw),
        },
        body: raw || undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      this.logger.warn(`Foodbell ${method} ${path} failed: ${(err as Error).message}`);
      throw new ServiceUnavailableException('We could not reach Foodbell. Please try again in a few minutes.');
    }
    const payload = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
    if (!res.ok) throw this.refused(method, path, res.status, payload ? payload.code : NOT_FROM_API, payload?.message);
    return (payload ?? {}) as T;
  }

  /** A call answered with a store snapshot. A web page or anything else (a wrong API address, say) is an error. */
  private async callForSnapshot(method: 'GET' | 'POST', path: string, body?: unknown): Promise<FoodbellSnapshot> {
    const snapshot = await this.call<Partial<FoodbellSnapshot>>(method, path, body);
    if (!snapshot.store?.id) throw this.refused(method, path, 200, NOT_FROM_API, 'The answer has no store in it. Is the Foodbell API address right?');
    return { ...snapshot, store: storeAsText(snapshot.store) } as FoodbellSnapshot;
  }

  /** Stores with this phone number, web address, or postcode and name. Foodbell answers with none when none fit. */
  async lookup(query: { phone?: string; domain?: string; postcode?: string; name?: string }): Promise<FoodbellStore[]> {
    const path = '/partners/truoffers/lookup';
    const answer = await this.call<{ stores?: FoodbellStore[] }>('POST', path, query, LOOKUP_TIMEOUT_MS);
    if (!Array.isArray(answer.stores)) throw this.refused('POST', path, 200, NOT_FROM_API, 'The answer has no list of stores in it.');
    return answer.stores.filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string');
  }

  /** Logs what Foodbell answered, which the owner's message leaves out, and returns the error to throw. */
  private refused(method: string, path: string, status: number, code?: string, message?: string): FoodbellError {
    const reason = message ? String(message).replace(/\s+/g, ' ').slice(0, 300) : `Foodbell answered ${status}`;
    this.logger.warn(`Foodbell ${method} ${path} answered ${status}${code ? ` ${code}` : ''}: ${reason}`);
    return new FoodbellError(status, code, reason);
  }

  // ---------------------------------------------------------------------------------------------------
  // Owner actions
  // ---------------------------------------------------------------------------------------------------

  private publicConnection(business: Pick<Business, 'foodbell'>) {
    const fb = business.foodbell;
    if (!fb) return null;
    return {
      storeId: fb.storeId,
      domain: fb.domain ?? null,
      status: fb.status,
      connectedAt: fb.connectedAt ?? null,
      lastSyncAt: fb.lastSyncAt ?? null,
      lastSyncError: fb.lastSyncError ? SYNC_UNFINISHED : null,
      summary: fb.lastSyncSummary ?? null,
    };
  }

  /** The owner's Foodbell page: the connection, what the last sync did, and orders Foodbell reported. */
  async status(businessId: string, user: AuthUser) {
    const business = await this.access.load(businessId, user, 'staff');
    const since = new Date(Date.now() - 30 * DAY);
    const [offers, orders] = await Promise.all([
      this.offers
        .find({ businessId: business._id, 'external.provider': PROVIDER })
        .select('title displayLabel status moderationFlags submitWhenVerified createdAt')
        .sort({ createdAt: -1 })
        .lean(),
      this.events.aggregate([
        { $match: { businessId: business._id, eventName: 'partner_order', createdAt: { $gte: since } } },
        { $group: { _id: null, count: { $sum: 1 }, revenue: { $sum: '$metadata.total' } } },
      ]),
    ]);
    return {
      configured: await this.configured(),
      verified: isVerifiedLevel(business.verificationLevel),
      connection: this.publicConnection(business),
      offers,
      last30Days: { orders: orders[0]?.count ?? 0, revenue: Math.round((orders[0]?.revenue ?? 0) * 100) / 100 },
    };
  }

  async connect(businessId: string, code: string, user: AuthUser) {
    const business = await this.access.load(businessId, user, 'owner', { write: true });
    if (business.foodbell?.status === 'connected') throw new ConflictException('This business is already connected to Foodbell. Disconnect it first.');
    let snapshot: FoodbellSnapshot;
    try {
      snapshot = await this.callForSnapshot('POST', '/partners/truoffers/connect', {
        code: code.trim(),
        businessId: String(business._id),
        businessName: business.name,
      });
    } catch (err) {
      if (err instanceof FoodbellError && err.foodbellStatus === 404 && err.foodbellCode !== NOT_FROM_API) throw new BadRequestException('That code is not valid or has expired. Create a new one in your Foodbell dashboard.');
      throw err;
    }
    const linked = await this.link(business, snapshot, user.userId);
    // Connected even if this fails: it is tried again, and the page says it didn't finish
    await this.apply(linked, snapshot).catch((err: Error) => this.syncFailed(linked, err));
    return this.status(businessId, user);
  }

  /**
   * Connects the store of an owner who was just verified through Foodbell, with no code to copy: Foodbell checks
   * that the number they answered is the one it has on file. The menu and deals follow in the background.
   */
  async connectVerified(businessId: Types.ObjectId, store: { storeId: string; verificationPhone: string }, userId: string) {
    const business = await this.businesses.findById(businessId);
    if (!business || business.foodbell?.status === 'connected') return;
    const path = `/partners/truoffers/stores/${encodeURIComponent(store.storeId)}/connect`;
    const snapshot = await this.callForSnapshot('POST', path, { businessId: String(business._id), businessName: business.name, verifiedPhone: store.verificationPhone });
    if (snapshot.store.id !== store.storeId) throw this.refused('POST', path, 200, undefined, 'Foodbell connected a different store');
    const linked = await this.link(business, snapshot, userId);
    setImmediate(() => void this.apply(linked, snapshot).catch((err: Error) => this.syncFailed(linked, err)));
  }

  private async link(business: BusinessDocument, snapshot: FoodbellSnapshot, userId: string): Promise<BusinessDocument> {
    // One Foodbell store mirrors into one listing. Foodbell only connects a store that isn't connected, so another
    // listing still marked connected here missed its disconnection: the store's owner chose this one.
    const others = await this.businesses.find({ _id: { $ne: business._id }, 'foodbell.storeId': snapshot.store.id, 'foodbell.status': 'connected' });
    for (const other of others) await this.markDisconnected(other, `Foodbell store connected to ${business.name} instead`);

    business.set({
      foodbell: {
        storeId: snapshot.store.id,
        domain: snapshot.store.domain ?? undefined,
        status: 'connected',
        connectedBy: new Types.ObjectId(userId),
        connectedAt: new Date(),
      },
      isFoodbellClient: true,
    });
    await business.save();
    await this.audit.record({ action: 'business.foodbell_connected', targetType: 'Business', targetId: business._id, after: { storeId: snapshot.store.id, domain: snapshot.store.domain } });
    return business;
  }

  /**
   * An owner who proved the shop line and runs the matching Foodbell store needs no moderator. Also catches owners who
   * connected before this rule, or whose details didn't match until they were put right in Foodbell. A claim where a
   * moderator has asked a question stays with the moderator.
   */
  private async verifyOwner(business: BusinessDocument, store: FoodbellSnapshot['store']): Promise<BusinessDocument> {
    if (isVerifiedLevel(business.verificationLevel) || store.verified === false || !business.foodbell?.connectedBy) return business;
    try {
      const claim = await this.claims.claims.findOne({
        businessId: business._id,
        userId: business.foodbell.connectedBy,
        phoneOtpPassed: true,
        status: { $in: [ClaimStatus.DRAFT, ClaimStatus.PENDING] },
      });
      if (!claim) return business;
      const { approved } = await this.claimsAdmin.approveForFoodbell(claim, { storeId: store.id, name: store.name, postcode: store.postcode, phone: store.phone });
      return approved ? ((await this.businesses.findById(business._id)) ?? business) : business;
    } catch (err) {
      // The sync goes on; the claim is still there for a moderator
      this.logger.warn(`Verifying ${String(business._id)} through Foodbell failed: ${(err as Error).message}`);
      return business;
    }
  }

  /** "Sync now" on the owner's page, and the admin's. */
  async syncNow(businessId: string, user?: AuthUser) {
    const business = user ? await this.access.load(businessId, user, 'owner', { write: true }) : await this.businesses.findById(businessId);
    if (!business) throw new NotFoundException('Business not found');
    if (business.foodbell?.status !== 'connected') throw new BadRequestException('This business is not connected to Foodbell');
    await this.sync(business, user ? 'owner' : 'admin');
    const fresh = await this.businesses.findById(business._id).lean();
    return this.publicConnection(fresh!);
  }

  async disconnect(businessId: string, user: AuthUser) {
    const business = await this.access.load(businessId, user, 'owner', { write: true });
    if (business.foodbell?.status !== 'connected') throw new BadRequestException('This business is not connected to Foodbell');
    // Tell Foodbell; disconnect here either way, so a Foodbell outage can't keep the owner connected.
    await this.call('POST', `/partners/truoffers/stores/${business.foodbell.storeId}/disconnect`, { businessId: String(business._id) }).catch((err: Error) =>
      this.logger.warn(`Foodbell disconnect for ${String(business._id)} failed: ${err.message}`),
    );
    await this.markDisconnected(business, 'Disconnected by the owner');
    return this.status(businessId, user);
  }

  // ---------------------------------------------------------------------------------------------------
  // Sync
  // ---------------------------------------------------------------------------------------------------

  /** `waiting` is who asked for it and is told when it fails. */
  private async sync(business: BusinessDocument, waiting?: 'owner' | 'admin') {
    const storeId = business.foodbell!.storeId;
    try {
      const snapshot = await this.callForSnapshot('GET', `/partners/truoffers/stores/${storeId}/snapshot?businessId=${business._id}`);
      await this.apply(business, snapshot);
    } catch (err) {
      if (err instanceof FoodbellError && err.foodbellStatus === 404 && err.foodbellCode === 'NOT_CONNECTED') {
        await this.markDisconnected(business, 'Disconnected in Foodbell');
        if (waiting) throw new BadRequestException('Foodbell says this store is no longer connected.');
        return;
      }
      await this.syncFailed(business, err as Error);
      if (waiting === 'owner') throw new ServiceUnavailableException(SYNC_UNFINISHED);
      if (waiting) throw err;
    }
  }

  private async syncFailed(business: BusinessDocument, err: Error) {
    const reason = err instanceof FoodbellError ? err.reason : err.message;
    await this.businesses.updateOne({ _id: business._id }, { $set: { 'foodbell.lastSyncError': reason.slice(0, 300) } });
    this.logFailure(`Foodbell sync for ${String(business._id)} failed`, err, reason);
  }

  /** An error we didn't expect is a fault of ours: logged with where it happened. */
  private logFailure(what: string, err: Error, reason = err.message) {
    if (err instanceof HttpException) this.logger.warn(`${what}: ${reason}`);
    else this.logger.error(`${what}: ${reason}`, err.stack);
  }

  /** Why one part of a sync was left out, for the owner's page. Only messages written for people are shown there. */
  private leftOut(what: string, err: Error): string {
    this.logFailure(what, err);
    return err instanceof HttpException ? err.message : 'Something went wrong on our side with this one';
  }

  /** An owner of the business, to act as: the one who connected it while they still own it. */
  private async actingOwner(business: BusinessDocument): Promise<AuthUser> {
    const owners = (business.members ?? []).filter((m) => m.role === BusinessMemberRole.OWNER).map((m) => String(m.userId));
    const preferred = business.foodbell?.connectedBy && owners.includes(String(business.foodbell.connectedBy)) ? String(business.foodbell.connectedBy) : owners[0];
    const user = preferred ? await this.users.findOne({ _id: preferred, status: UserStatus.ACTIVE }).select('name email role').lean() : null;
    if (!user) throw new BadRequestException('The business has no active owner to sync for');
    return { userId: String(user._id), email: user.email, role: user.role as Role, name: user.name };
  }

  /** Mirrors one snapshot into the listing, as its owner. */
  private async apply(connected: BusinessDocument, snapshot: FoodbellSnapshot) {
    // First, so the deals below go live instead of waiting as drafts
    const business = await this.verifyOwner(connected, snapshot.store);
    const owner = await this.actingOwner(business);
    const summary: SyncSummary = { at: new Date().toISOString(), menuItems: 0, offers: { created: 0, updated: 0, unchanged: 0, ended: 0 }, skipped: [], differences: [] };
    await ActorContext.run({ kind: ActorKind.MERCHANT, userId: owner.userId, role: owner.role }, async () => {
      await this.applyProfile(business, snapshot, owner, summary);
      summary.menuItems = await this.applyMenu(business._id, snapshot);
      await this.applyDeals(business, snapshot, owner, summary);
    });
    for (const s of snapshot.skipped ?? []) summary.skipped.push({ id: s.id, ...(typeof s.title === 'string' && { title: s.title.slice(0, 120) }), reason: s.reason });
    await this.businesses.updateOne(
      { _id: business._id },
      { $set: { 'foodbell.lastSyncAt': new Date(), 'foodbell.lastSyncSummary': summary, 'foodbell.domain': snapshot.store.domain ?? undefined }, $unset: { 'foodbell.lastSyncError': 1 } },
    );
    return summary;
  }

  private async applyProfile(business: BusinessDocument, snapshot: FoodbellSnapshot, owner: AuthUser, summary: SyncSummary) {
    const s = snapshot.store;
    const fields: Record<string, unknown> = { delivery: s.delivery, collection: s.collection };
    const hours = openingHoursFrom(s.openingHours);
    if (hours) fields.openingHours = hours;
    if (!business.description && s.description) fields.description = s.description.slice(0, 1500);
    if (!business.email && s.email) fields.email = s.email;
    if (!business.logoUrl && s.logo?.startsWith('https://')) fields.logoUrl = s.logo;
    const social = { ...(business.socialLinks ?? {}) } as Record<string, string | undefined>;
    let socialChanged = false;
    for (const key of ['facebook', 'instagram', 'x'] as const) {
      if (!social[key] && s.socialLinks?.[key]) {
        social[key] = s.socialLinks[key]!;
        socialChanged = true;
      }
    }
    if (socialChanged) fields.socialLinks = social;
    // Name, address and phone are the listing's identity, checked when it was verified: filled in when empty,
    // never overwritten. A difference is shown to the owner, who changes it the usual way.
    const identity: [keyof Business, string | null][] = [
      ['name', s.name],
      ['address', s.address],
      ['town', s.town],
      ['postcode', s.postcode],
      ['phone', s.phone],
    ];
    for (const [field, value] of identity) {
      const current = business[field] as string | undefined;
      if (!value) continue;
      if (!current) {
        if (business.verificationLevel >= VerificationLevel.VERIFIED || field === 'phone') continue;
        // Left out, or it would be refused along with everything else in the profile
        if (field === 'town' && !(await isTownNear(value, business.postcode))) summary.skipped.push({ id: 'town', title: 'Town', reason: `“${value}” isn’t a town we can find near ${business.postcode}` });
        else fields[field] = value;
      } else if (comparable(field, current) !== comparable(field, value)) {
        summary.differences.push({ field, listing: current, foodbell: value });
      }
    }
    try {
      await this.businessesService.update(String(business._id), fields as never, owner);
      if (hours) await this.businesses.updateOne({ _id: business._id }, { $set: { openingHoursSource: 'foodbell' }, $unset: { openingHoursCheckedAt: 1 } });
    } catch (err) {
      // One bad value (an email Foodbell accepts and we don't, say) must not stop the menu and deals syncing.
      summary.skipped.push({ id: 'profile', title: 'Profile', reason: this.leftOut(`Foodbell profile for ${String(business._id)} left out`, err as Error) });
    }

    // The order link is the store's own Foodbell site. The connection itself proved the owner runs that store
    // (the code came from its dashboard), so it is set directly rather than waiting for a moderator.
    if (s.orderUrl && business.orderUrl !== s.orderUrl) {
      const before = business.orderUrl;
      await this.businesses.updateOne({ _id: business._id }, { $set: { orderUrl: s.orderUrl, ...(business.website ? {} : { website: s.orderUrl }) } });
      business.orderUrl = s.orderUrl;
      await this.audit.record({ action: 'business.order_link_from_foodbell', targetType: 'Business', targetId: business._id, before: { orderUrl: before }, after: { orderUrl: s.orderUrl } });
    }
  }

  /** The Foodbell menu replaces the items that came from Foodbell; the owner's own items stay. */
  private async applyMenu(businessId: Types.ObjectId, snapshot: FoodbellSnapshot) {
    const items = (snapshot.menu?.items ?? []).slice(0, 1000).flatMap((item, i) => {
      const base = { businessId, section: item.category || 'Menu', source: PROVIDER, imageUrl: item.image?.startsWith('https://') ? item.image : undefined };
      // A sized dish ("Margherita" 10"/12") lists from its cheapest size, with the sizes in its description.
      const sizes = (item.sizes ?? []).filter((s) => s.price > 0);
      const price = sizes.length ? Math.min(...sizes.map((s) => s.price)) : item.price;
      const sizeText = sizes.length > 1 ? sizes.map((s) => `${s.label} £${s.price.toFixed(2)}`).join(' · ') : '';
      const description = [item.description, sizeText].filter(Boolean).join(' — ').slice(0, 400) || undefined;
      return price > 0 || item.mealDeal ? [{ ...base, name: item.name.slice(0, 120), description, price: Math.max(0, price), sortOrder: i }] : [];
    });
    await this.menu.deleteMany({ businessId, source: PROVIDER });
    if (items.length) await this.menu.insertMany(items);
    return items.length;
  }

  private async applyDeals(business: BusinessDocument, snapshot: FoodbellSnapshot, owner: AuthUser, summary: SyncSummary) {
    const existing = await this.offers.find({ businessId: business._id, 'external.provider': PROVIDER });
    const byDeal = new Map(existing.map((o) => [o.external!.id, o]));
    const seen = new Set<string>();

    for (const deal of snapshot.deals ?? []) {
      seen.add(deal.id);
      const dto = dealToOffer(deal, snapshot.store.orderUrl);
      const hash = offerHash(dto);
      const current = byDeal.get(deal.id);
      try {
        const problems = await validate(plainToInstance(CreateOfferDto, dto));
        if (problems.length) throw new BadRequestException(Object.values(problems[0].constraints ?? {})[0] ?? 'Not a valid offer');
        if (current && !FINAL.includes(current.status)) {
          // Held back earlier for a reason that may be gone: the plan's review, the plan's limit, or verification
          const saved = current.status === OfferStatus.DRAFT && !!current.submitWhenVerified && isVerifiedLevel(business.verificationLevel);
          const waiting = saved || (current.status === OfferStatus.PENDING && !current.moderationFlags?.length);
          if (current.external?.hash === hash && !waiting) {
            summary.offers.unchanged++;
            continue;
          }
          // A paused offer stays paused (the owner paused it on TruOffers); one a moderator rejected is resubmitted.
          const { offer } = await this.offersService.update(String(current._id), { ...dto, submit: saved || current.status === OfferStatus.REJECTED } as CreateOfferDto, owner, { fromSource: true });
          await this.offers.updateOne({ _id: offer._id }, { $set: { 'external.hash': hash } });
          summary.offers.updated++;
        } else {
          if (current) await this.offers.updateOne({ _id: current._id }, { $unset: { external: 1 } });
          await this.offersService.create(String(business._id), { ...dto, submit: true } as CreateOfferDto, owner, { external: { provider: PROVIDER, id: deal.id, hash } });
          summary.offers.created++;
        }
      } catch (err) {
        summary.skipped.push({ id: deal.id, title: deal.title, reason: this.leftOut(`Foodbell deal ${deal.id} for ${String(business._id)} left out`, err as Error) });
      }
    }

    // Deals no longer published in Foodbell end here too.
    for (const offer of existing) {
      if (seen.has(offer.external!.id) || FINAL.includes(offer.status)) continue;
      await this.endOffer(offer, 'No longer published in Foodbell');
      summary.offers.ended++;
    }
  }

  private async endOffer(offer: OfferDocument, reason: string) {
    const previous = offer.status;
    offer.set({ status: OfferStatus.EXPIRED, endsAt: new Date() });
    await offer.save();
    await this.publishing.afterStatusChange(offer, previous);
    await this.audit.record({ action: 'offer.ended_at_source', targetType: 'Offer', targetId: offer._id, before: { status: previous }, after: { status: offer.status }, note: reason });
  }

  private async markDisconnected(business: BusinessDocument, reason: string) {
    const owner = await this.actingOwner(business).catch(() => null);
    const end = async () => {
      const offers = await this.offers.find({ businessId: business._id, 'external.provider': PROVIDER, status: { $nin: FINAL } });
      for (const offer of offers) await this.endOffer(offer, reason);
      return offers.length;
    };
    const ended = owner ? await ActorContext.run({ kind: ActorKind.MERCHANT, userId: owner.userId, role: owner.role }, end) : await end();
    // The menu stays: the Foodbell copy becomes the owner's own, unless they have items of their own to show again.
    if (await this.menu.exists({ businessId: business._id, source: { $ne: PROVIDER } })) await this.menu.deleteMany({ businessId: business._id, source: PROVIDER });
    else await this.menu.updateMany({ businessId: business._id, source: PROVIDER }, { $unset: { source: 1 } });
    await this.businesses.updateOne({ _id: business._id }, { $set: { 'foodbell.status': 'disconnected', isFoodbellClient: false } });
    await this.audit.record({ action: 'business.foodbell_disconnected', targetType: 'Business', targetId: business._id, after: { offersEnded: ended }, note: reason });
  }

  // ---------------------------------------------------------------------------------------------------
  // Webhook and orders
  // ---------------------------------------------------------------------------------------------------

  /** Events from Foodbell. Answered quickly; a sync it asks for runs after the reply. */
  async handleWebhook(rawBody: Buffer | undefined, signature: string | undefined, path: string) {
    const config = await this.config();
    const reason = verifyRequest(config?.secret ?? '', signature, 'POST', path, rawBody?.toString('utf8') ?? '');
    if (reason) {
      this.logger.warn(`Rejected Foodbell webhook: ${reason}`);
      throw new BadRequestException('Invalid signature');
    }
    let event: FoodbellEvent;
    try {
      event = JSON.parse(rawBody!.toString('utf8')) as FoodbellEvent;
    } catch {
      throw new BadRequestException('Invalid payload');
    }
    const business = await this.businesses.findOne({ 'foodbell.storeId': String(event.storeId), 'foodbell.status': 'connected' });
    // Not (or no longer) connected here: acknowledged, so Foodbell stops retrying.
    if (!business) return { received: true, ignored: true };

    switch (event.type) {
      case 'store.updated':
        setImmediate(() => void this.sync(business));
        break;
      case 'store.disconnected':
        await this.markDisconnected(business, 'Disconnected in Foodbell');
        break;
      case 'order.completed':
        await this.recordOrder(business, event.data ?? {});
        break;
      default:
        return { received: true, ignored: true };
    }
    return { received: true };
  }

  /** An order TruOffers sent to the store's Foodbell site, now done: counted in the owner's insights. */
  private async recordOrder(business: BusinessDocument, data: Record<string, unknown>) {
    const orderId = typeof data.orderId === 'string' ? data.orderId : null;
    if (!orderId) return;
    if (await this.events.exists({ businessId: business._id, eventName: 'partner_order', 'metadata.orderId': orderId })) return;
    const campaign = typeof data.campaign === 'string' && Types.ObjectId.isValid(data.campaign) ? new Types.ObjectId(data.campaign) : undefined;
    const offer = campaign ? await this.offers.exists({ _id: campaign, businessId: business._id }) : null;
    const total = Number(data.total);
    await this.events.create({
      eventName: 'partner_order',
      businessId: business._id,
      offerId: offer ? campaign : undefined,
      metadata: {
        provider: PROVIDER,
        orderId,
        clickId: typeof data.clickId === 'string' ? data.clickId.slice(0, 64) : undefined,
        orderType: typeof data.orderType === 'string' ? data.orderType : undefined,
        total: Number.isFinite(total) && total >= 0 ? Math.round(total * 100) / 100 : 0,
      },
    });
  }

  /** Safety net: re-sync connected stores whose last sync failed, or is old (changes Foodbell couldn't announce). */
  @Cron(CronExpression.EVERY_30_MINUTES)
  async resync() {
    if (process.env.NODE_ENV === 'test' || !(await this.configured())) return;
    const stale = await this.businesses
      .find({ 'foodbell.status': 'connected', $or: [{ 'foodbell.lastSyncError': { $exists: true } }, { 'foodbell.lastSyncAt': { $exists: false } }, { 'foodbell.lastSyncAt': { $lt: new Date(Date.now() - RESYNC_AFTER_MS) } }] })
      .limit(100);
    for (const business of stale) await this.sync(business);
    await this.connectMissed();
  }

  /** Owners verified through Foodbell whose store couldn't be connected at the time (Foodbell was down, say). */
  async connectMissed() {
    const claims = await this.claims.claims
      .find({ status: ClaimStatus.APPROVED, 'foodbellCheck.passedAt': { $gt: new Date(Date.now() - CONNECT_RETRY_MS) } })
      .select('businessId userId foodbell');
    for (const claim of claims) {
      // Connected since, or disconnected by the owner: either way it has been dealt with
      if (!claim.foodbell || (await this.businesses.exists({ _id: claim.businessId, foodbell: { $exists: true } }))) continue;
      await this.connectVerified(claim.businessId, claim.foodbell, String(claim.userId)).catch((err: Error) => this.logger.warn(`Connecting Foodbell store ${claim.foodbell!.storeId} failed again: ${err.message}`));
    }
  }
}
