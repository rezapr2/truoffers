import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { DateTime } from 'luxon';
import { Model, Types } from 'mongoose';
import { BusinessAccessService } from '../common/business-access';
import { AuthUser } from '../common/decorators';
import { siteUrl } from '../platform/email.service';
import { NotificationsService } from '../platform/notifications.service';
import { AuditService } from '../scraper/audit/audit.service';
import { AddonFileKind, AddonOrder, AddonOrderDocument, AddonOrderStatus, OPEN_WORK, OrderMessage } from '../schemas/addon.schema';
import { Business, BusinessDocument } from '../schemas/business.schema';
import { AddonFilesService } from './addon-files.service';
import { isService, isSetup, orderPage } from './addon-products';

const ukDay = (at: Date) => DateTime.fromJSDate(at, { zone: 'Europe/London' }).setLocale('en-GB').toFormat('cccc d LLLL');
const sentence = (text: string) => text.trim().replace(/([^.!?…])$/, '$1.');

type Told = Pick<
  AddonOrder,
  'businessId' | 'productKey' | 'name' | 'status' | 'dueAt' | 'ownerSent' | 'ownerApprovedAt' | 'posterSentAt' | 'deliveryAddress' | 'resultUrl' | 'resultFileId' | 'cancelReason'
> & { _id: Types.ObjectId };

/** What the owner is told when their order reaches a stage. `headline` follows the product's name. */
export function stageWords(order: Told, note?: string): { headline: string; message: string } {
  const setup = isSetup(order.productKey);
  const poster = order.deliveryAddress ? ` to ${order.deliveryAddress}` : '';
  const approved = setup && !!order.ownerApprovedAt;
  const next = approved ? 'we’ll email you when your QR poster is in the post.' : 'we’ll email you when it’s ready to check.';
  switch (order.status) {
    case AddonOrderStatus.NEW:
      return {
        headline: 'we’ve got your order',
        message: `${order.dueAt ? `It should be ready to check by ${ukDay(order.dueAt)}. ` : ''}Our team will start on it soon, and we’ll email you at every step.`,
      };
    case AddonOrderStatus.WAITING_FOR_OWNER:
      return { headline: 'we need something from you', message: note ?? '' };
    case AddonOrderStatus.IN_PROGRESS:
      if (order.ownerSent === 'approval') return { headline: 'your page is live', message: `Thank you for checking it. We’re printing your QR poster and will post it${poster}.` };
      if (order.ownerSent === 'changes') return { headline: 'we’re making your changes', message: 'We’ll email you when it’s ready to check again.' };
      if (order.ownerSent === 'reply') return { headline: 'we’ve got your answer', message: `Thank you. We’re carrying on, and ${next}` };
      return { headline: 'we’re working on it', message: next[0].toUpperCase() + next.slice(1) };
    case AddonOrderStatus.READY_TO_CHECK:
      return {
        headline: 'ready to check',
        message: `Have a look at ${setup ? 'your page and offers. Nothing goes live until you approve it' : 'it, then approve it to download it'}.${note ? `\n\nFrom our team: ${note}` : ''}`,
      };
    case AddonOrderStatus.DONE:
      if (approved) return { headline: 'all done', message: `Your page is live${order.posterSentAt ? `, and your QR poster is in the post${poster}` : ''}.` };
      if (order.resultFileId) return { headline: 'all done', message: 'You can download it from your order.' };
      return { headline: 'all done', message: order.resultUrl ? 'You can open it from your order.' : 'If you think something is missing, please contact us.' };
    default:
      return { headline: 'cancelled', message: sentence(order.cancelReason ?? 'This order was cancelled') };
  }
}

/** The stages the team's work goes through, what the owner is told at each one, and what the two of them ask each other. */
@Injectable()
export class OrderStagesService {
  constructor(
    @InjectModel(AddonOrder.name) private readonly orders: Model<AddonOrderDocument>,
    @InjectModel(Business.name) private readonly businesses: Model<BusinessDocument>,
    private readonly access: BusinessAccessService,
    private readonly files: AddonFilesService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** A service's order, for its owner. */
  async load(id: string, user: AuthUser, write = false) {
    const order = Types.ObjectId.isValid(id) ? await this.orders.findById(id) : null;
    if (!order || !isService(order.productKey)) throw new NotFoundException('Order not found');
    await this.access.load(String(order.businessId), user, 'owner', { write });
    return order;
  }

  /** Someone else, or another tab, moved the order on first. */
  moved() {
    return new ConflictException({ message: 'This order has changed since you opened it. Reload the page to see the latest.', code: 'order_changed' });
  }

  /** Tells the owners, in their dashboard and by email, what stage their order is at. `words`: instead of the usual ones. */
  async tell(order: Told, options: { note?: string; words?: { headline: string; message: string } } = {}) {
    const { headline, message } = options.words ?? stageWords(order, options.note);
    const business = await this.businesses.findById(order.businessId).select('name').lean();
    if (!business) return;
    const link = orderPage(order);
    await this.notifications.notifyBusiness(order.businessId, {
      type: 'addon_stage',
      title: `${order.name}: ${headline}`,
      body: message,
      link,
      email: { template: 'addon_stage', vars: { businessName: business.name, product: order.name.toLowerCase(), headline, message, link: siteUrl(link) } },
    }, 'owners');
  }

  /** The team needs something before it can go on. */
  async ask(id: string, text: string) {
    const message: OrderMessage = { from: 'team', text: text.trim(), at: new Date() };
    const order = await this.orders.findOneAndUpdate(
      { _id: id, kind: 'service', status: { $in: OPEN_WORK }, ownerApprovedAt: { $exists: false } },
      { $set: { status: AddonOrderStatus.WAITING_FOR_OWNER }, $push: { messages: message }, $unset: { ownerSent: 1, ownerSentAt: 1 } },
      { new: true },
    );
    if (!order) throw new BadRequestException('You can only ask about an order that is still being worked on');
    await this.audit.record({ action: 'addon.asked_owner', targetType: 'AddonOrder', targetId: order._id, note: message.text });
    await this.tell(order, { note: message.text });
    return order;
  }

  /** The owner's answer, with more photos or menu files when they were missing. The team carries on. */
  async reply(id: string, input: { text?: string; photoIds?: string[]; menuIds?: string[] }, user: AuthUser) {
    const order = await this.load(id, user, true);
    if (order.status !== AddonOrderStatus.WAITING_FOR_OWNER) throw this.moved();
    const sent = (input.photoIds?.length ?? 0) + (input.menuIds?.length ?? 0);
    const text = input.text?.trim() || (sent ? `Sent ${sent} ${sent === 1 ? 'file' : 'files'}` : '');
    if (!text) throw new BadRequestException('Write an answer, or add a file');
    await this.files.claim(order._id, order.businessId, { [AddonFileKind.PHOTO]: input.photoIds, [AddonFileKind.MENU]: input.menuIds });
    await this.files.keep(order._id);
    const now = new Date();
    const next = await this.orders.findOneAndUpdate(
      { _id: order._id, status: AddonOrderStatus.WAITING_FOR_OWNER },
      { $set: { status: AddonOrderStatus.IN_PROGRESS, startedAt: order.startedAt ?? now, ownerSent: 'reply', ownerSentAt: now }, $push: { messages: { from: 'owner', text, at: now } } },
      { new: true },
    );
    if (!next) throw this.moved();
    await this.audit.record({ action: 'addon.owner_replied', targetType: 'AddonOrder', targetId: order._id, note: text });
    await this.tell(next);
    return next;
  }
}
