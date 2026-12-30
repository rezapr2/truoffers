import { BadRequestException, ConflictException, HttpException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import sharp from 'sharp';
import { BusinessesService, typedHours } from '../businesses/businesses.service';
import { AuthUser } from '../common/decorators';
import { OfferStatus, PUBLIC_OFFER_STATUSES } from '../common/enums';
import { normaliseUrl } from '../common/order-link';
import { OfferPublishingService } from '../offers/offer-publishing.service';
import { CreateOfferDto } from '../offers/offers.dto';
import { OffersService } from '../offers/offers.service';
import { sameWeek } from '../opening-hours/opening-hours';
import { PlansService } from '../plans/plans.service';
import { StorageService } from '../platform/storage.service';
import { AuditService } from '../scraper/audit/audit.service';
import { AddonFileKind, AddonOrder, AddonOrderDocument, AddonOrderStatus, OPEN_WORK, SetupDraft } from '../schemas/addon.schema';
import { AnalyticsEvent, AnalyticsEventDocument } from '../schemas/analytics-event.schema';
import { Business, BusinessDocument } from '../schemas/business.schema';
import { MenuItem, MenuItemDocument } from '../schemas/menu.schema';
import { Offer, OfferDocument } from '../schemas/offer.schema';
import { AddonFilesService, UPLOAD_BYTES } from './addon-files.service';
import { isSetup } from './addon-products';
import { OrderStagesService, stageWords } from './order-stages.service';

/** What a takeaway's page can be missing, in the order the owner is told. */
export type SetupGap = 'photos' | 'menu' | 'hours' | 'description' | 'offers';

export interface SetupInput {
  photoIds?: string[];
  menuIds?: string[];
  menuUrl?: string;
  offersWanted?: string;
  deliveryAddress?: string;
  contactPhone?: string;
}

/** The page as the team wants it, from the form: anything empty or the same as now is left as it is. */
export interface DraftInput {
  description?: string;
  openingHours?: Record<string, string>;
  logoUrl?: string;
  coverUrl?: string;
  photos?: string[];
  menuPdfUrl?: string;
  menu?: { _id?: string; section?: string; name: string; description?: string; price: number }[];
}

const PAGE_FIELDS = ['description', 'openingHours', 'logoUrl', 'coverUrl', 'photos', 'menuPdfUrl'] as const;
const INTERNAL_OFFER_FIELDS = '-evidence -dedupeKey -contentFingerprint -adapterId -adapterVersion -offerTypeRaw -sources';
// Photos from a phone are far bigger than any screen shows
const PHOTO_SIZE = 2400;
// Publishing takes a moment; if it stops half way, the owner can approve again after this
const PUBLISH_LOCK_MS = 60_000;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const isEmpty = (draft: SetupDraft | undefined) => !draft || !Object.keys(draft).length;

/**
 * Done-for-you setup: the owner sends their menu, photos and what offers they want; the team writes the page in a draft and
 * the offers as draft offers; the owner approves them, which puts them live; the team posts the printed QR poster.
 * The order is done when the owner has approved it and the poster is in the post.
 */
@Injectable()
export class SetupOrdersService {
  private readonly logger = new Logger(SetupOrdersService.name);

  constructor(
    @InjectModel(AddonOrder.name) private readonly orders: Model<AddonOrderDocument>,
    @InjectModel(Business.name) private readonly businessModel: Model<BusinessDocument>,
    @InjectModel(MenuItem.name) private readonly menu: Model<MenuItemDocument>,
    @InjectModel(Offer.name) private readonly offerModel: Model<OfferDocument>,
    @InjectModel(AnalyticsEvent.name) private readonly events: Model<AnalyticsEventDocument>,
    private readonly files: AddonFilesService,
    private readonly stages: OrderStagesService,
    private readonly businesses: BusinessesService,
    private readonly offers: OffersService,
    private readonly publishing: OfferPublishingService,
    private readonly plans: PlansService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  /** What is still missing from a takeaway's page. */
  async missing(business: BusinessDocument): Promise<SetupGap[]> {
    const [dish, offer] = await Promise.all([
      this.menu.exists({ businessId: business._id }),
      this.offerModel.exists({ businessId: business._id, status: { $in: [...PUBLIC_OFFER_STATUSES, OfferStatus.SCHEDULED, OfferStatus.PENDING] } }),
    ]);
    const gaps: Record<SetupGap, boolean> = {
      photos: !business.photos.length && !business.coverUrl,
      menu: !dish && !business.menuPdfUrl,
      hours: !Object.keys(business.openingHours ?? {}).length,
      description: !business.description?.trim(),
      offers: !offer,
    };
    return (Object.keys(gaps) as SetupGap[]).filter((gap) => gaps[gap]);
  }

  /** Checks the order form and ties the uploaded files to the order about to be made. */
  async prepare(orderId: Types.ObjectId, businessId: Types.ObjectId, input: SetupInput): Promise<Partial<AddonOrder>> {
    const [offersWanted, deliveryAddress] = [input.offersWanted?.trim(), input.deliveryAddress?.trim()];
    const menuUrl = input.menuUrl?.trim() ? normaliseUrl(input.menuUrl.trim()) : undefined;
    if (menuUrl === null) throw new BadRequestException('The link to your menu is not a valid web address');
    if (!menuUrl && !input.menuIds?.length) throw new BadRequestException('Upload your menu, or add a link to it');
    if (!offersWanted) throw new BadRequestException('Tell us which offers you want');
    if (!deliveryAddress) throw new BadRequestException('Enter the address to post your QR poster to');
    if (!input.contactPhone?.trim()) throw new BadRequestException('Enter the best number to reach you on');
    await this.files.claim(orderId, businessId, { photo: input.photoIds, menu: input.menuIds });
    return { offersWanted, deliveryAddress, menuUrl };
  }

  // ---------------------------------------------------------------------------------------------------
  // The owner's side
  // ---------------------------------------------------------------------------------------------------

  /** The order for its owner. They see the page and offers once the team has finished them, not while it is still working. */
  async detail(order: AddonOrderDocument) {
    const ready = order.status === AddonOrderStatus.READY_TO_CHECK;
    const [business, files, offers, posterScans] = await Promise.all([
      this.businessModel.findById(order.businessId).select('name slug').lean().orFail(),
      this.files.of([order._id]),
      this.offersOf(ready || order.ownerApprovedAt ? order : { businessId: order.businessId }),
      order.posterSentAt ? this.events.countDocuments({ businessId: order.businessId, eventName: 'qr_scan', 'metadata.source': 'poster' }) : 0,
    ]);
    const full = order.ownerApprovedAt && offers.some((o) => o.status === OfferStatus.DRAFT) ? (await this.room(order.businessId)).room === 0 : false;
    return {
      _id: order._id,
      productKey: order.productKey,
      name: order.name,
      status: order.status,
      ownerSent: order.ownerSent,
      messages: order.messages ?? [],
      test: order.test,
      price: order.price,
      createdAt: (order as unknown as { createdAt: Date }).createdAt,
      cancelReason: order.cancelReason,
      refundDueAt: order.refundDueAt,
      refundedAt: order.refundedAt,
      resultUrl: order.resultUrl,
      business: { name: business.name, slug: business.slug },
      brief: order.brief,
      contactPhone: order.contactPhone,
      offersWanted: order.offersWanted,
      menuUrl: order.menuUrl,
      deliveryAddress: order.deliveryAddress,
      files: files.get(String(order._id)) ?? [],
      readyAt: order.readyAt,
      ownerApprovedAt: order.ownerApprovedAt,
      posterSentAt: order.posterSentAt,
      posterScans,
      page: ready ? (order.setup ?? {}) : undefined,
      offers: offers.map((o) => ({ ...o, notLive: order.ownerApprovedAt ? this.notLive(o, full) : undefined })),
    };
  }

  /** Why an approved offer isn't on the site, if it isn't. */
  private notLive(offer: Pick<Offer, 'status' | 'endsAt'>, full: boolean): string | undefined {
    if (offer.status === OfferStatus.PENDING) return 'Our team is giving it a last check before it goes live.';
    if (offer.status !== OfferStatus.DRAFT) return undefined;
    if (offer.endsAt && offer.endsAt < new Date()) return 'It ended before you approved it. Change its end date to post it.';
    return full ? 'Your plan has no room for another live offer. Pause one, or upgrade, then post it.' : 'It’s still a draft. Open it to post it.';
  }

  /** Puts what the owner was shown live: the page first, then the offers, so followers who hear of an offer find a finished page. */
  async approve(id: string, input: { readyAt: string }, user: AuthUser) {
    const { _id } = await this.load(id, user);
    const now = new Date();
    const shown = { _id, status: AddonOrderStatus.READY_TO_CHECK, readyAt: new Date(input.readyAt) };
    // One approval at a time: a second tap must not tell followers twice
    const order = await this.orders.findOneAndUpdate(
      { ...shown, $or: [{ lockedUntil: { $exists: false } }, { lockedUntil: { $lt: now } }] },
      { $set: { lockedUntil: new Date(now.getTime() + PUBLISH_LOCK_MS) } },
      { new: true },
    );
    if (!order) throw this.stages.moved();
    try {
      await this.publishPage(order, user);
      await this.publishOffers(order, user);
    } catch (err) {
      // Everything it did can be done again: the owner sees what went wrong and can approve again
      await this.orders.updateOne({ _id }, { $unset: { lockedUntil: 1 } });
      throw err;
    }
    const done = !!order.posterSentAt;
    const next = await this.orders.findOneAndUpdate(
      shown,
      {
        $set: { ownerApprovedAt: now, ...(done ? { status: AddonOrderStatus.DONE, finishedAt: now } : { status: AddonOrderStatus.IN_PROGRESS, ownerSent: 'approval', ownerSentAt: now }) },
        $unset: { lockedUntil: 1 },
      },
      { new: true },
    );
    if (!next) throw this.stages.moved();
    const offers = await this.offersOf(next);
    await this.audit.record({ action: 'addon.setup_approved', targetType: 'AddonOrder', targetId: _id, after: { offers: offers.map((o) => ({ id: String(o._id), status: o.status })) } });
    const [pending, drafts] = [OfferStatus.PENDING, OfferStatus.DRAFT].map((status) => offers.filter((o) => o.status === status).length);
    const words = stageWords(next);
    const also = [
      pending ? `Our team is giving ${plural(pending, 'offer')} a last check before ${pending === 1 ? 'it goes' : 'they go'} live.` : '',
      drafts ? `${plural(drafts, 'offer')} ${drafts === 1 ? 'isn’t' : 'aren’t'} live yet: open your order to see why.` : '',
    ].filter(Boolean);
    await this.stages.tell(next, { words: { ...words, message: [words.message, ...also].join(' ') } });
    return this.detail(next);
  }

  /** The owner wants something different. As often as it takes: this is their own page. */
  async requestChanges(id: string, input: { readyAt: string; text: string }, user: AuthUser) {
    const { _id } = await this.load(id, user);
    const text = input.text.trim();
    if (text.length < 3) throw new BadRequestException('Tell us what to change');
    const now = new Date();
    const next = await this.orders.findOneAndUpdate(
      { _id, status: AddonOrderStatus.READY_TO_CHECK, readyAt: new Date(input.readyAt), $or: [{ lockedUntil: { $exists: false } }, { lockedUntil: { $lt: now } }] },
      { $set: { status: AddonOrderStatus.IN_PROGRESS, ownerSent: 'changes', ownerSentAt: now }, $push: { messages: { from: 'owner', text, at: now } } },
      { new: true },
    );
    if (!next) throw this.stages.moved();
    await this.audit.record({ action: 'addon.changes_requested', targetType: 'AddonOrder', targetId: _id, note: text });
    await this.stages.tell(next);
    return this.detail(next);
  }

  private async publishPage(order: AddonOrderDocument, user: AuthUser) {
    const draft = order.setup;
    if (!draft) return;
    const fields = Object.fromEntries(PAGE_FIELDS.filter((f) => draft[f] !== undefined).map((f) => [f, draft[f]]));
    if (Object.keys(fields).length) await this.businesses.update(String(order.businessId), fields, user);
    if (!draft.menu?.length) return;
    // By the draft's own ids: approving again after a failure adds nothing twice
    const last = await this.menu.findOne({ businessId: order.businessId, _id: { $nin: draft.menu.map((d) => d._id) } }).sort({ sortOrder: -1 }).select('sortOrder').lean();
    const from = (last?.sortOrder ?? -1) + 1;
    await this.menu.bulkWrite(
      draft.menu.map(({ _id, ...dish }, i) => ({ updateOne: { filter: { _id, businessId: order.businessId }, update: { $set: { ...dish, sortOrder: from + i } }, upsert: true } })),
    );
    await this.audit.record({ action: 'menu.items_added', targetType: 'Business', targetId: order.businessId, after: { dishes: draft.menu.length, order: String(order._id) } });
  }

  /** An offer that can't go live (the plan's limit was reached meanwhile, or it has ended) stays a draft and doesn't hold up the rest. */
  private async publishOffers(order: AddonOrderDocument, user: AuthUser) {
    for (const offer of await this.offersOf(order)) {
      if (offer.status !== OfferStatus.DRAFT) continue;
      // Written by our team and shown to the owner as it is: it needs no second look, on any plan
      const reviewed = (offer as unknown as { updatedAt: Date }).updatedAt <= order.readyAt!;
      try {
        await this.offers.submit(String(offer._id), user, { reviewed });
      } catch (err) {
        if (!(err instanceof HttpException)) throw err;
        this.logger.warn(`Offer ${String(offer._id)} of order ${String(order._id)} stays a draft: ${err.message}`);
      }
    }
  }

  private async offersOf(order: Pick<AddonOrder, 'offerIds' | 'businessId'>) {
    return this.offerModel
      .find({ _id: { $in: order.offerIds ?? [] }, businessId: order.businessId, status: { $ne: OfferStatus.REMOVED } })
      .select(INTERNAL_OFFER_FIELDS)
      .sort({ createdAt: 1 })
      .lean();
  }

  private async load(id: string, user: AuthUser) {
    const order = await this.stages.load(id, user, true);
    if (!isSetup(order.productKey)) throw new NotFoundException('Order not found');
    return order;
  }

  // ---------------------------------------------------------------------------------------------------
  // The team's side
  // ---------------------------------------------------------------------------------------------------

  /** The takeaway's plan, and how many more offers it can have live. Null: as many as they like. */
  private async room(businessId: Types.ObjectId) {
    const plan = await this.plans.planFor(businessId);
    return { plan, room: await this.publishing.room(businessId, plan) };
  }

  /** Everything the team needs on one screen: what the owner asked for, the page as it is, and the draft. */
  async work(id: string) {
    const order = await this.find(id);
    const [business, files, offers, { plan, room }, dishes, foodbell] = await Promise.all([
      this.businessModel
        .findById(order.businessId)
        .select('name slug town address postcode phone website orderUrl description openingHours logoUrl coverUrl photos menuPdfUrl status verificationLevel delivery collection')
        .lean()
        .orFail(new NotFoundException('Business not found')),
      this.files.of([order._id]),
      this.offersOf(order),
      this.room(order.businessId),
      this.menu.countDocuments({ businessId: order.businessId }),
      this.menu.exists({ businessId: order.businessId, source: 'foodbell' }),
    ]);
    return {
      order: {
        ...Object.fromEntries(
          (
            ['_id', 'name', 'status', 'price', 'test', 'ownerSent', 'ownerSentAt', 'ownerApprovedAt', 'readyAt', 'posterSentAt', 'brief', 'contactPhone', 'offersWanted', 'menuUrl', 'deliveryAddress', 'staffNote'] as const
          ).map((f) => [f, order[f]]),
        ),
        createdAt: (order as unknown as { createdAt: Date }).createdAt,
        messages: order.messages ?? [],
      },
      business,
      files: files.get(String(order._id)) ?? [],
      draft: order.setup ?? {},
      offers,
      plan: { name: plan.name, maxPhotos: plan.limits.maxPhotos, room, autoApprove: plan.autoApprove },
      menu: { dishes, foodbell: !!foodbell },
    };
  }

  async saveDraft(id: string, input: DraftInput) {
    const order = await this.editable(id);
    const business = await this.businessModel.findById(order.businessId).orFail(new NotFoundException('Business not found'));
    const draft: SetupDraft = {};
    const description = input.description?.trim();
    if (description && description !== business.description) draft.description = description;
    for (const field of ['logoUrl', 'coverUrl', 'menuPdfUrl'] as const) if (input[field] && input[field] !== business[field]) draft[field] = input[field];
    const hours = input.openingHours && typedHours(input.openingHours, business.openingHours);
    if (hours && !sameWeek(hours, business.openingHours)) draft.openingHours = hours as Record<string, string>;
    const photos = [...new Set(input.photos ?? [])];
    if (photos.length && JSON.stringify(photos) !== JSON.stringify([...business.photos])) {
      const plan = await this.plans.planFor(business._id);
      const max = plan.limits.maxPhotos;
      if (max >= 0 && photos.length > max) throw new BadRequestException(`The ${plan.name} plan allows ${max} photos. Take ${photos.length - max} off.`);
      draft.photos = photos;
    }
    // Ids are ours: one from outside could point at another takeaway's dish
    const known = new Set((order.setup?.menu ?? []).map((dish) => String(dish._id)));
    const menu = (input.menu ?? []).map((dish) => {
      const about = dish.description?.trim();
      return {
        _id: dish._id && known.delete(dish._id) ? new Types.ObjectId(dish._id) : new Types.ObjectId(),
        section: dish.section?.trim() || 'Menu',
        name: dish.name.trim(),
        ...(about ? { description: about } : {}),
        price: dish.price,
      };
    });
    if (menu.some((dish) => !dish.name)) throw new BadRequestException('Every dish needs a name');
    if (menu.length) draft.menu = menu;
    const saved = await this.orders.updateOne(this.beingWorkedOn(order._id), isEmpty(draft) ? { $unset: { setup: 1 } } : { $set: { setup: draft } });
    if (!saved.matchedCount) throw this.stages.moved();
    await this.audit.record({ action: 'addon.setup_saved', targetType: 'AddonOrder', targetId: order._id, after: { changes: Object.keys(draft), dishes: menu.length } });
    return this.work(id);
  }

  /** Makes one of the owner's private photos, or their menu PDF, a file the page can show. It isn't linked from anywhere until the draft is approved. */
  async copyFile(id: string, fileId: string): Promise<{ url: string }> {
    const order = await this.editable(id);
    const file = await this.files.files.findOne({ _id: fileId, orderId: order._id, kind: { $ne: AddonFileKind.RESULT } }).lean();
    if (!file) throw new NotFoundException('File not found');
    if (file.publicUrl) return { url: file.publicUrl };
    const url = await this.publicCopy(file.storageKey);
    await this.files.files.updateOne({ _id: file._id }, { $set: { publicUrl: url } });
    return { url };
  }

  private async publicCopy(storageKey: string): Promise<string> {
    const { buffer } = await this.storage.read(storageKey);
    if (storageKey.endsWith('.pdf')) return (await this.storage.save('public', buffer, ['pdf'], UPLOAD_BYTES)).url!;
    try {
      const image = sharp(buffer, { limitInputPixels: 100_000_000 });
      const { hasAlpha } = await image.metadata();
      // Turned the right way up and saved again, which leaves out where a phone took it
      const resized = image.rotate().resize({ width: PHOTO_SIZE, height: PHOTO_SIZE, fit: 'inside', withoutEnlargement: true });
      const out = await (hasAlpha ? resized.png() : resized.jpeg({ quality: 86 })).toBuffer();
      return (await this.storage.save('public', out, ['jpg', 'png'], 2 * UPLOAD_BYTES)).url!;
    } catch (err) {
      this.logger.warn(`Could not copy ${storageKey}: ${(err as Error).message}`);
      throw new BadRequestException('That picture can’t be opened. Ask the owner for another copy.');
    }
  }

  /** A draft offer for the owner to approve, as many as their plan has room for. */
  async addOffer(id: string, dto: CreateOfferDto, admin: AuthUser) {
    const order = await this.editable(id);
    const [{ plan, room }, offers] = await Promise.all([this.room(order.businessId), this.offersOf(order)]);
    if (room !== null && offers.filter((o) => o.status === OfferStatus.DRAFT).length >= room) {
      throw new BadRequestException({ message: `The ${plan.name} plan has no room for another live offer.`, code: 'plan_limit' });
    }
    const { offer } = await this.offers.create(String(order.businessId), { ...dto, submit: false }, admin);
    const saved = await this.orders.updateOne(this.beingWorkedOn(order._id), { $addToSet: { offerIds: offer._id } });
    if (!saved.matchedCount) {
      await this.offers.remove(String(offer._id), admin);
      throw this.stages.moved();
    }
    return this.work(id);
  }

  async removeOffer(id: string, offerId: string, admin: AuthUser) {
    const order = await this.editable(id);
    const offer = (await this.offersOf(order)).find((o) => String(o._id) === offerId);
    if (!offer) throw new NotFoundException('Offer not found');
    if (offer.status !== OfferStatus.DRAFT) throw new BadRequestException('The owner has already posted this offer');
    await this.offers.remove(offerId, admin);
    await this.orders.updateOne({ _id: order._id }, { $pull: { offerIds: offer._id } });
    return this.work(id);
  }

  /** Asks the owner to check the page and the offers. */
  async send(id: string, note?: string) {
    const order = await this.editable(id);
    const [{ plan, room }, offers] = await Promise.all([this.room(order.businessId), this.offersOf(order)]);
    const drafts = offers.filter((o) => o.status === OfferStatus.DRAFT);
    if (isEmpty(order.setup) && !offers.length) throw new BadRequestException('Add something to the page, or write an offer, first');
    if (room !== null && drafts.length > room) {
      throw new BadRequestException({ message: `The ${plan.name} plan has room for ${plural(room, 'more live offer')}. Take ${drafts.length - room} off.`, code: 'plan_limit' });
    }
    const over = drafts.find((o) => o.endsAt && o.endsAt < new Date());
    if (over) throw new BadRequestException(`“${over.title}” has already ended. Change its end date, or remove it.`);
    const now = new Date();
    const text = note?.trim();
    const next = await this.orders.findOneAndUpdate(
      this.beingWorkedOn(order._id),
      {
        $set: { status: AddonOrderStatus.READY_TO_CHECK, readyAt: now, startedAt: order.startedAt ?? now },
        $unset: { ownerSent: 1, ownerSentAt: 1 },
        ...(text ? { $push: { messages: { from: 'team', text, at: now } } } : {}),
      },
      { new: true },
    );
    if (!next) throw this.stages.moved();
    await this.audit.record({ action: 'addon.setup_ready', targetType: 'AddonOrder', targetId: order._id, after: { changes: Object.keys(next.setup ?? {}), offers: drafts.length }, note: text });
    await this.stages.tell(next, { note: text });
    return this.work(id);
  }

  /** The QR poster is in the post. It opens the takeaway's page, which is already live, so it can go before the owner approves. */
  async posterSent(id: string) {
    const order = await this.find(id);
    const now = new Date();
    const open = { _id: order._id, status: { $in: OPEN_WORK } };
    const done = await this.orders.findOneAndUpdate(
      { ...open, ownerApprovedAt: { $exists: true } },
      { $set: { posterSentAt: now, status: AddonOrderStatus.DONE, finishedAt: now }, $unset: { ownerSent: 1, ownerSentAt: 1 } },
      { new: true },
    );
    const next = done ?? (await this.orders.findOneAndUpdate(open, { $set: { posterSentAt: now } }, { new: true }));
    if (!next) throw new BadRequestException(`This order is ${order.status.replace(/_/g, ' ')}, so there is no poster to send`);
    await this.audit.record({ action: 'addon.poster_sent', targetType: 'AddonOrder', targetId: order._id, after: { status: next.status } });
    await this.stages.tell(next, done ? {} : { words: { headline: 'your QR poster is in the post', message: `We’ve posted it to ${order.deliveryAddress ?? 'your shop'}. We’ll email you when your page is ready to check.` } });
    return this.work(id);
  }

  private async find(id: string) {
    const order = Types.ObjectId.isValid(id) ? await this.orders.findById(id) : null;
    if (!order || !isSetup(order.productKey)) throw new NotFoundException('Order not found');
    return order;
  }

  /** An order the team can still change what the owner will see on. Changing it is starting on it. */
  private async editable(id: string) {
    const order = await this.find(id);
    if (order.ownerApprovedAt) throw new ConflictException('The owner has approved this. Change the page itself, or its offers.');
    if (order.status === AddonOrderStatus.READY_TO_CHECK) throw new ConflictException('The owner is checking this. Take it back to change it.');
    if (!OPEN_WORK.includes(order.status)) throw new BadRequestException(`This order is ${order.status.replace(/_/g, ' ')}`);
    if (order.status !== AddonOrderStatus.NEW) return order;
    const started = await this.orders.findOneAndUpdate({ _id: order._id, status: AddonOrderStatus.NEW }, { $set: { status: AddonOrderStatus.IN_PROGRESS, startedAt: new Date() } }, { new: true });
    if (!started) throw this.stages.moved();
    await this.audit.record({ action: 'addon.updated', targetType: 'AddonOrder', targetId: order._id, before: { status: order.status }, after: { status: started.status } });
    await this.stages.tell(started);
    return started;
  }

  private beingWorkedOn(id: Types.ObjectId) {
    return { _id: id, status: { $in: [AddonOrderStatus.IN_PROGRESS, AddonOrderStatus.WAITING_FOR_OWNER] }, ownerApprovedAt: { $exists: false } };
  }
}
