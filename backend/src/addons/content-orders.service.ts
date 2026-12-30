import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { DateTime } from 'luxon';
import { Model, Types } from 'mongoose';
import { BusinessAccessService } from '../common/business-access';
import { AuthUser } from '../common/decorators';
import { OfferStatus, PUBLIC_OFFER_STATUSES } from '../common/enums';
import { stillOn } from '../common/offer-end';
import { isBankHoliday } from '../opening-hours/bank-holidays';
import { checkSignedValue, signValue } from '../platform/crypto';
import { siteUrl } from '../platform/email.service';
import { NotificationsService } from '../platform/notifications.service';
import { FileKind, IMAGE_KINDS, MIME, StorageService } from '../platform/storage.service';
import { AuditService } from '../scraper/audit/audit.service';
import { AddonFile, AddonFileDocument, AddonFileKind, AddonKey, AddonOrder, AddonOrderDocument, AddonOrderStatus, CONTENT_KEYS } from '../schemas/addon.schema';
import { OfferDocument } from '../schemas/offer.schema';

const MB = 1024 * 1024;
const DAY = 24 * 3600_000;

export const MAX_PHOTOS = 10;
export const PHOTO_BYTES = 15 * MB;
export const RESULT_BYTES = 100 * MB;
/** What the finished file can be. MP4 is the one kind of video every phone and browser plays. */
const RESULT_KINDS: Partial<Record<AddonKey, FileKind[]>> = {
  [AddonKey.SOCIAL_POST]: [...IMAGE_KINDS, 'mp4'],
  [AddonKey.PROMO_VIDEO]: ['mp4'],
};

// Kept with each answer, so change them here only
export const RIGHTS_WORDING = 'I have the right to use these photos and logo, and TruOffers can use them to make this for me.';
export const SOCIAL_WORDING = 'TruOffers can also post this on its own social media pages.';

// Photos nobody ordered with, and those of an order nobody paid for. A payment can be confirmed days late
const UNUSED_HOURS = 24;
const UNPAID_DAYS = 7;
const MAX_UNUSED = 40;

const OPEN_WORK = [AddonOrderStatus.NEW, AddonOrderStatus.IN_PROGRESS];
/** Offers a post or video can be about: on the site, or on their way there. */
export const PROMOTABLE_STATUSES = [...PUBLIC_OFFER_STATUSES, OfferStatus.SCHEDULED, OfferStatus.PENDING];

export const isContent = (key: AddonKey | string) => (CONTENT_KEYS as string[]).includes(key);
export const orderPage = (order: { _id: unknown; productKey: AddonKey }) => (isContent(order.productKey) ? `/dashboard/addons/orders/${String(order._id)}` : '/dashboard/addons');

/** The end of the day some working days after a date (England's bank holidays: the team's). */
export function workingDaysAfter(from: Date, days: number): Date {
  let day = DateTime.fromJSDate(from, { zone: 'Europe/London' }).endOf('day');
  for (let left = days; left > 0; ) {
    day = day.plus({ days: 1 });
    if (day.weekday <= 5 && !isBankHoliday(day.toISODate()!)) left--;
  }
  return day.toJSDate();
}

export interface ContentInput {
  logoId?: string;
  photoIds?: string[];
  rights?: boolean;
}

export interface FileView {
  _id: Types.ObjectId;
  kind: AddonFileKind;
  name: string;
  mime: string;
  size: number;
  note?: string;
  createdAt: Date;
  url: string;
  downloadUrl: string;
}

/**
 * A link that opens one private file without signing in, because a <video> or <img> can't send a session. It is only given
 * to people who may see the order and works for one to two days; it stays the same all day, so a reload doesn't
 * restart a video.
 */
function fileLink(id: unknown, now = Date.now()): string {
  const until = (Math.floor(now / DAY) + 2) * DAY;
  return `/api/addon-files/${String(id)}?until=${until}&s=${signValue('addon-file', `${String(id)}:${until}`)}`;
}

function viewOf(file: AddonFile & { _id: Types.ObjectId }): FileView {
  const url = fileLink(file._id);
  return {
    _id: file._id,
    kind: file.kind,
    name: file.name,
    mime: MIME[file.storageKey.split('.').pop() as FileKind],
    size: file.size,
    note: file.note,
    createdAt: (file as unknown as { createdAt: Date }).createdAt,
    url,
    downloadUrl: `${url}&download=1`,
  };
}

/**
 * Social posts and promo videos: the owner sends photos with the order, the team uploads the finished file, and the owner
 * approves it or asks for changes once. Ordering, paying and refunds are the same as for every add-on (AddonsService).
 */
@Injectable()
export class ContentOrdersService {
  private readonly logger = new Logger(ContentOrdersService.name);

  constructor(
    @InjectModel(AddonOrder.name) private readonly orders: Model<AddonOrderDocument>,
    @InjectModel(AddonFile.name) private readonly files: Model<AddonFileDocument>,
    private readonly storage: StorageService,
    private readonly access: BusinessAccessService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------------------------------------------
  // Ordering
  // ---------------------------------------------------------------------------------------------------

  /** One photo or logo, before the order it is for exists. */
  async upload(businessId: Types.ObjectId, kind: AddonFileKind.LOGO | AddonFileKind.PHOTO, file: { buffer: Buffer; originalname: string } | undefined, user: AuthUser) {
    if (!file) throw new BadRequestException('Choose a photo to upload');
    if ((await this.files.countDocuments({ businessId, orderId: { $exists: false } })) >= MAX_UNUSED) {
      throw new BadRequestException('You’ve uploaded a lot of photos without ordering. Try again tomorrow, or contact us.');
    }
    const saved = await this.storage.save('private', file.buffer, IMAGE_KINDS, PHOTO_BYTES);
    const created = await this.files.create({
      businessId,
      kind,
      storageKey: saved.key,
      name: file.originalname.slice(-120),
      size: saved.size,
      uploadedBy: new Types.ObjectId(user.userId),
      removeAfter: new Date(Date.now() + UNUSED_HOURS * 3600_000),
    });
    return viewOf(created.toObject());
  }

  /** Checks what a post or video needs and ties the photos to the order about to be made. */
  async prepare(orderId: Types.ObjectId, businessId: Types.ObjectId, offer: Pick<OfferDocument, 'status'> | null, input: ContentInput): Promise<Partial<AddonOrder>> {
    if (!offer) throw new BadRequestException('Choose the offer to promote');
    if (!PROMOTABLE_STATUSES.includes(offer.status) || !stillOn(offer as OfferDocument)) throw new BadRequestException('That offer has ended or isn’t live. Choose another one.');
    const photos = [...new Set(input.photoIds ?? [])];
    if (!photos.length) throw new BadRequestException('Add at least one photo');
    if (photos.length > MAX_PHOTOS) throw new BadRequestException(`Add up to ${MAX_PHOTOS} photos`);
    if (input.rights !== true) throw new BadRequestException('Confirm that you have the right to use the photos');

    const wanted = [
      { kind: AddonFileKind.PHOTO, _id: { $in: photos.map((id) => new Types.ObjectId(id)) } },
      ...(input.logoId ? [{ kind: AddonFileKind.LOGO, _id: new Types.ObjectId(input.logoId) }] : []),
    ];
    const claimed = await this.files.updateMany(
      { businessId, orderId: { $exists: false }, $or: wanted },
      { $set: { orderId, removeAfter: new Date(Date.now() + UNPAID_DAYS * DAY) } },
    );
    if (claimed.modifiedCount !== photos.length + (input.logoId ? 1 : 0)) {
      // Another order took some of them (a second tap on Pay), or they were deleted after a day
      await this.files.updateMany({ orderId }, { $unset: { orderId: 1 }, $set: { removeAfter: new Date(Date.now() + UNUSED_HOURS * 3600_000) } });
      throw new ConflictException({ message: 'Some photos are no longer there, or are already on another order. Look in your orders, or upload them again.', code: 'photos_gone' });
    }
    return { rightsConfirmedAt: new Date(), rightsWording: RIGHTS_WORDING };
  }

  /** The order is paid for: its photos stay. */
  async keepFiles(orderId: Types.ObjectId) {
    await this.files.updateMany({ orderId }, { $unset: { removeAfter: 1 } });
  }

  // ---------------------------------------------------------------------------------------------------
  // The owner's side
  // ---------------------------------------------------------------------------------------------------

  async detail(id: string, user: AuthUser) {
    const order = await this.load(id, user);
    const [full, files] = await Promise.all([this.orders.findById(order._id).populate<{ offerId: { _id: Types.ObjectId; title: string } | null }>('offerId', 'title').lean(), this.filesOf([order._id])]);
    const all = files.get(String(order._id)) ?? [];
    return {
      _id: order._id,
      productKey: order.productKey,
      name: order.name,
      status: order.status,
      review: order.review,
      test: order.test,
      price: order.price,
      createdAt: (order as unknown as { createdAt: Date }).createdAt,
      dueAt: order.dueAt,
      offer: full?.offerId ?? null,
      brief: order.brief,
      cancelReason: order.cancelReason,
      refundDueAt: order.refundDueAt,
      refundedAt: order.refundedAt,
      // Done before finished files were uploaded here
      resultUrl: order.resultUrl,
      photos: all.filter((f) => f.kind !== AddonFileKind.RESULT),
      file: all.find((f) => String(f._id) === String(order.resultFileId)) ?? null,
      changeRequest: order.changeRequest && { text: order.changeRequest.text, at: order.changeRequest.at },
      ownerApprovedAt: order.ownerApprovedAt,
      social: { question: SOCIAL_WORDING, allowed: order.socialUse?.allowed ?? null },
    };
  }

  /** Approves the file the owner was looking at, never a newer one, with their answer about our social media. */
  async approve(id: string, input: { fileId: string; social: boolean }, user: AuthUser) {
    const order = await this.load(id, user, true);
    const now = new Date();
    const { modifiedCount } = await this.orders.updateOne(this.waiting(order._id, input.fileId), {
      $set: { status: AddonOrderStatus.DONE, finishedAt: now, ownerApprovedAt: now, socialUse: this.answer(input.social, user, now) },
      $unset: { review: 1 },
    });
    if (!modifiedCount) throw this.moved();
    await this.audit.record({ action: 'addon.content_approved', targetType: 'AddonOrder', targetId: order._id, after: { fileId: input.fileId, social: input.social } });
    return this.detail(id, user);
  }

  /** The one round of changes in the price. */
  async requestChanges(id: string, input: { fileId: string; text: string }, user: AuthUser) {
    const order = await this.load(id, user, true);
    if (order.changeRequest) throw new BadRequestException({ message: 'You’ve already used your round of changes. Contact us if something is still wrong.', code: 'changes_used' });
    const text = input.text.trim();
    if (text.length < 3) throw new BadRequestException('Tell us what to change');
    const { modifiedCount } = await this.orders.updateOne(
      { ...this.waiting(order._id, input.fileId), changeRequest: { $exists: false } },
      { $set: { review: 'changes', changeRequest: { text, at: new Date(), by: new Types.ObjectId(user.userId) } } },
    );
    if (!modifiedCount) throw this.moved();
    await this.audit.record({ action: 'addon.changes_requested', targetType: 'AddonOrder', targetId: order._id, note: text });
    return this.detail(id, user);
  }

  /** They can change their mind about our social media at any time. */
  async setSocialUse(id: string, allowed: boolean, user: AuthUser) {
    const order = await this.load(id, user, true);
    if (order.status !== AddonOrderStatus.DONE || !order.resultFileId) throw new BadRequestException('Approve the file first');
    await this.orders.updateOne({ _id: order._id }, { $set: { socialUse: this.answer(allowed, user, new Date()) } });
    await this.audit.record({ action: 'addon.social_use', targetType: 'AddonOrder', targetId: order._id, before: { allowed: order.socialUse?.allowed }, after: { allowed } });
    return this.detail(id, user);
  }

  private waiting(id: Types.ObjectId, fileId: string) {
    return { _id: id, status: AddonOrderStatus.IN_PROGRESS, review: 'waiting' as const, resultFileId: new Types.ObjectId(fileId) };
  }

  private moved() {
    return new ConflictException({ message: 'This order has changed since you opened it. Reload the page to see the latest.', code: 'order_changed' });
  }

  private answer(allowed: boolean, user: AuthUser, at: Date) {
    return { allowed, at, by: new Types.ObjectId(user.userId), wording: SOCIAL_WORDING };
  }

  private async load(id: string, user: AuthUser, write = false) {
    const order = Types.ObjectId.isValid(id) ? await this.orders.findById(id) : null;
    if (!order || !isContent(order.productKey)) throw new NotFoundException('Order not found');
    await this.access.load(String(order.businessId), user, 'owner', { write });
    return order;
  }

  // ---------------------------------------------------------------------------------------------------
  // The team's side
  // ---------------------------------------------------------------------------------------------------

  /** The finished file, or a new version of it, for the owner to approve. `file` is a temporary file the caller deletes. */
  async deliver(id: string, file: { path: string } | undefined, note: string | undefined, admin: AuthUser) {
    const order = Types.ObjectId.isValid(id)
      ? await this.orders.findById(id).populate<{ businessId: { _id: Types.ObjectId; name: string; slug: string } | null }>('businessId', 'name slug').populate<{ offerId: { title: string } | null }>('offerId', 'title').lean()
      : null;
    if (!order || !order.businessId || !isContent(order.productKey)) throw new NotFoundException('Order not found');
    if (!OPEN_WORK.includes(order.status)) throw new BadRequestException(`This order is ${order.status.replace('_', ' ')}, so it can’t get a new file`);
    if (!file) throw new BadRequestException('Choose the finished file');
    const saved = await this.storage.saveFile('private', file.path, RESULT_KINDS[order.productKey]!, RESULT_BYTES);
    const version = (await this.files.countDocuments({ orderId: order._id, kind: AddonFileKind.RESULT })) + 1;
    const created = await this.files.create({
      businessId: order.businessId._id,
      orderId: order._id,
      kind: AddonFileKind.RESULT,
      storageKey: saved.key,
      // What the owner's download is called
      name: `${order.businessId.slug}-${order.productKey.replace(/_/g, '-')}${version > 1 ? `-v${version}` : ''}.${saved.kind}`,
      size: saved.size,
      note: note?.trim() || undefined,
      uploadedBy: new Types.ObjectId(admin.userId),
    });
    const { modifiedCount } = await this.orders.updateOne(
      { _id: order._id, status: { $in: OPEN_WORK } },
      { $set: { status: AddonOrderStatus.IN_PROGRESS, startedAt: order.startedAt ?? new Date(), resultFileId: created._id, review: 'waiting' } },
    );
    if (!modifiedCount) {
      // Approved or cancelled while the file was on its way
      await this.storage.remove(saved.key);
      await created.deleteOne();
      throw this.moved();
    }
    await this.audit.record({ action: 'addon.file_delivered', targetType: 'AddonOrder', targetId: order._id, after: { fileId: String(created._id), version } });
    const product = order.name.toLowerCase();
    const changes = order.changeRequest ? 'Approve it to download it. If something is still wrong, contact us.' : 'If you’d like something changed, one round of changes is included.';
    await this.notifications.notifyBusiness(order.businessId._id, {
      type: 'addon_ready',
      title: `Your ${product} is ready to check`,
      body: order.changeRequest ? 'We’ve made a new version. Approve it to download it.' : 'Approve it to download it, or ask for changes.',
      link: orderPage(order),
      email: { template: 'content_ready', vars: { businessName: order.businessId.name, product, offerTitle: order.offerId?.title ?? 'your offer', changes, link: siteUrl(orderPage(order)) } },
    }, 'owners');
    return { fileId: created._id };
  }

  /** The files of some orders, oldest first, with links to them. */
  async filesOf(orderIds: Types.ObjectId[]): Promise<Map<string, FileView[]>> {
    const map = new Map<string, FileView[]>();
    if (!orderIds.length) return map;
    for (const file of await this.files.find({ orderId: { $in: orderIds } }).sort({ createdAt: 1, _id: 1 }).lean()) {
      map.set(String(file.orderId), [...(map.get(String(file.orderId)) ?? []), viewOf(file)]);
    }
    return map;
  }

  // ---------------------------------------------------------------------------------------------------
  // Files
  // ---------------------------------------------------------------------------------------------------

  /** The file behind a link from fileLink(), while the link lasts. */
  async openLink(id: string, until: string, signature: string, range?: string) {
    if (!Types.ObjectId.isValid(id) || !checkSignedValue('addon-file', `${id}:${until}`, signature) || !(Number(until) > Date.now())) {
      throw new ForbiddenException('This link has run out. Open the order again to get a new one.');
    }
    const file = await this.files.findById(id).lean();
    if (!file) throw new NotFoundException('File not found');
    return { view: viewOf(file), opened: await this.storage.open(file.storageKey, range) };
  }

  /** Deletes photos nobody ordered with, and those of orders nobody paid for. */
  async removeUnused(now = new Date()) {
    const due = await this.files.find({ removeAfter: { $lt: now } }).limit(200).lean();
    for (const file of due) {
      await this.storage.remove(file.storageKey);
      await this.files.deleteOne({ _id: file._id });
    }
    if (due.length) this.logger.log(`Deleted ${due.length} unused photo(s)`);
    return due.length;
  }
}
