import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import Stripe from 'stripe';
import { BillingAdminService } from '../billing/billing-admin.service';
import { BillingService } from '../billing/billing.service';
import { BusinessAccessService } from '../common/business-access';
import { normaliseUkPhone } from '../common/business-identity';
import { AuthUser } from '../common/decorators';
import { BusinessStatus, isVerifiedLevel, PaymentStatus, PUBLIC_OFFER_STATUSES } from '../common/enums';
import { LOCAL_DEALS_PER_WEEK } from '../common/local-deals';
import { stillOn } from '../common/offer-end';
import { isQuietHours, QUIET_FROM_HOUR, QUIET_UNTIL_HOUR } from '../platform/nearby-alerts.service';
import { NotificationsService } from '../platform/notifications.service';
import { AuditService } from '../scraper/audit/audit.service';
import { AddonKey, AddonOrder, AddonOrderDocument, AddonOrderStatus, AddonProduct, AddonProductDocument } from '../schemas/addon.schema';
import { BusinessDocument } from '../schemas/business.schema';
import { Offer, OfferDocument } from '../schemas/offer.schema';
import { Payment, PaymentDocument } from '../schemas/payment.schema';
import { DEFAULT_ADDON_PRODUCTS } from './addon-products';
import { LocalDealsService, offerProblem } from './local-deals.service';
import { orderingNeed } from './order-links.service';

const HOUR = 3600_000;
/** How far ahead an alert can be booked. */
const BOOK_AHEAD_DAYS = 14;
// An unpaid order is let go after this; a payment that still arrives counts (paid())
const UNPAID_HOURS = 2;
// A refund that failed is tried again no more often than this
const REFUND_RETRY_HOURS = 1;
const OPEN_WORK = [AddonOrderStatus.NEW, AddonOrderStatus.IN_PROGRESS];

// Asked for or bought once at a time
const ONE_AT_A_TIME = [AddonKey.ORDERING_WEBSITE, AddonKey.DONE_FOR_YOU];
// Never sent to owners
const STAFF_ONLY = '-staffNote -stripeCheckoutSessionId -cursor -lockedUntil -refundTriedAt';

export interface OrderInput {
  productKey: AddonKey;
  offerId?: string;
  // ISO time, or left out for "now"
  sendAt?: string;
  brief?: string;
  contactPhone?: string;
}

/**
 * Extras an owner can buy or ask for: a quiet-day alert to customers nearby (LocalDealsService sends it), work the team
 * does for them, and a Foodbell ordering website. Paid through the same checkout, invoices and refunds as promotions.
 */
@Injectable()
export class AddonsService implements OnModuleInit {
  private readonly logger = new Logger(AddonsService.name);

  constructor(
    @InjectModel(AddonProduct.name) readonly products: Model<AddonProductDocument>,
    @InjectModel(AddonOrder.name) readonly orders: Model<AddonOrderDocument>,
    @InjectModel(Offer.name) private readonly offers: Model<OfferDocument>,
    @InjectModel(Payment.name) private readonly payments: Model<PaymentDocument>,
    private readonly billing: BillingService,
    private readonly billingAdmin: BillingAdminService,
    private readonly access: BusinessAccessService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly deals: LocalDealsService,
  ) {}

  onModuleInit() {
    this.billing.registerCheckoutHandler('addon', (session) => this.paid(session));
  }

  /** The products, creating the defaults on a fresh database. */
  async catalogue(includeInactive = false) {
    if ((await this.products.estimatedDocumentCount()) === 0) {
      await this.products.insertMany(DEFAULT_ADDON_PRODUCTS.map((p) => ({ active: true, ...p }))).catch(() => undefined);
    }
    return this.products.find(includeInactive ? {} : { active: true }).sort({ sortOrder: 1 }).lean();
  }

  // ---------------------------------------------------------------------------------------------------
  // For owners
  // ---------------------------------------------------------------------------------------------------

  async overview(businessId: string, user: AuthUser) {
    const business = await this.access.load(businessId, user, 'owner');
    const now = new Date();
    const [products, orders, live] = await Promise.all([
      this.catalogue(),
      this.orders.find({ businessId: business._id }).sort({ createdAt: -1 }).limit(50).select(STAFF_ONLY).populate('offerId', 'title displayLabel').lean(),
      this.offers.find({ businessId: business._id, status: { $in: PUBLIC_OFFER_STATUSES } }).sort({ createdAt: -1 }).limit(100).lean(),
    ]);
    const need = orderingNeed(business);
    return {
      products: await Promise.all(
        products
          .filter((p) => p.key !== AddonKey.ORDERING_WEBSITE || need)
          .map(async (p) => ({ key: p.key, kind: p.kind, name: p.name, description: p.description, per: p.per, price: await this.billing.breakdown(p.price) })),
      ),
      orders,
      offers: live.filter((o) => stillOn(o, now)).map((o) => ({ _id: o._id, title: o.title, displayLabel: o.displayLabel, startsAt: o.startsAt, endsAt: o.endsAt })),
      alert: { ...(await this.reachOf(business, now)), perWeek: LOCAL_DEALS_PER_WEEK, quietFrom: QUIET_FROM_HOUR, quietUntil: QUIET_UNTIL_HOUR, bookAheadDays: BOOK_AHEAD_DAYS },
      ordering: need ? { reason: need, url: need === 'broken_link' ? business.orderUrl : undefined } : null,
      business: { verified: isVerifiedLevel(business.verificationLevel), live: business.status === BusinessStatus.ACTIVE, address: [business.address, business.town, business.postcode].filter(Boolean).join(', '), phone: business.phone },
    };
  }

  /** Whether to offer the ordering website, for the dashboard's home page (staff see it too). */
  async orderingWebsite(businessId: string, user: AuthUser) {
    const business = await this.access.load(businessId, user);
    const need = orderingNeed(business);
    if (!need) return { reason: null };
    const [product, asked] = await Promise.all([
      this.catalogue().then((all) => all.find((p) => p.key === AddonKey.ORDERING_WEBSITE)),
      this.orders.exists({ businessId: business._id, productKey: AddonKey.ORDERING_WEBSITE, status: { $in: OPEN_WORK } }),
    ]);
    if (!product || asked) return { reason: null };
    return { reason: need, url: need === 'broken_link' ? business.orderUrl : undefined, name: product.name, per: product.per, price: await this.billing.breakdown(product.price) };
  }

  private async minReach() {
    return (await this.products.findOne({ key: AddonKey.QUIET_DAY_ALERT }).select('minReach').lean())?.minReach ?? 0;
  }

  /** How many people an alert could reach. Below the least we sell it for, only that: a handful could be recognised. */
  private async reachOf(business: BusinessDocument, at: Date) {
    const [reach, minReach] = await Promise.all([this.deals.reach(business, at), this.minReach()]);
    const enough = reach >= Math.max(1, minReach);
    // "About 40": it moves as people join, leave and get other alerts
    const rounded = reach >= 100 ? Math.floor(reach / 10) * 10 : reach >= 25 ? Math.floor(reach / 5) * 5 : reach;
    return { enough, reach: enough ? rounded : null, minReach, radiusMiles: this.deals.radiusMiles(business) };
  }

  async reachAt(businessId: string, sendAt: string | undefined, user: AuthUser) {
    const business = await this.access.load(businessId, user, 'owner');
    return this.reachOf(business, this.sendTime(sendAt));
  }

  private sendTime(input: string | undefined, now = new Date()): Date {
    const at = input ? new Date(input) : now;
    if (Number.isNaN(at.getTime())) throw new BadRequestException('Choose a time to send it');
    if (at.getTime() > now.getTime() + BOOK_AHEAD_DAYS * 24 * HOUR) throw new BadRequestException(`Choose a time in the next ${BOOK_AHEAD_DAYS} days`);
    if (at.getTime() < now.getTime() - 5 * 60_000) throw new BadRequestException('That time has passed. Choose a later one.');
    const time = at < now ? now : at;
    if (isQuietHours(time)) {
      throw new BadRequestException({ message: `Alerts go out between ${QUIET_UNTIL_HOUR}am and ${QUIET_FROM_HOUR - 12}pm. Choose a time in between.`, code: 'quiet_hours' });
    }
    return time;
  }

  async order(businessId: string, input: OrderInput, user: AuthUser) {
    const business = await this.access.load(businessId, user, 'owner', { write: true });
    await this.catalogue();
    const product = await this.products.findOne({ key: input.productKey }).lean();
    if (!product?.active) throw new BadRequestException('That add-on is not available right now');
    if (product.kind !== 'enquiry' && !isVerifiedLevel(business.verificationLevel)) {
      throw new ForbiddenException({ message: 'Add-ons are for verified businesses. Finish verification first.', code: 'not_verified' });
    }
    if (product.key === AddonKey.ORDERING_WEBSITE && !orderingNeed(business)) throw new BadRequestException('You already have an ordering link that works');
    if (ONE_AT_A_TIME.includes(product.key) && (await this.orders.exists({ businessId: business._id, productKey: product.key, status: { $in: OPEN_WORK } }))) {
      throw new ConflictException('We’re already working on this for you');
    }

    const offer = input.offerId ? await this.offers.findOne({ _id: input.offerId, businessId: business._id }).lean() : null;
    if (input.offerId && !offer) throw new NotFoundException('Offer not found');
    const contactPhone = input.contactPhone?.trim() || undefined;
    if (contactPhone && !normaliseUkPhone(contactPhone)) throw new BadRequestException('Enter a UK phone number');
    const details: Partial<AddonOrder> = { offerId: offer?._id, brief: input.brief?.trim() || undefined, contactPhone };
    if (product.kind === 'alert') {
      if (business.status !== BusinessStatus.ACTIVE) throw new ForbiddenException('Your listing is not live, so its deals can’t be sent');
      if (!offer) throw new BadRequestException('Choose the deal to send');
      const sendAt = this.sendTime(input.sendAt);
      const problem = offerProblem(offer, sendAt);
      if (problem) throw new BadRequestException(`${problem}. Choose another deal or time.`);
      if (!(await this.reachOf(business, sendAt)).enough) {
        throw new BadRequestException({ message: `Fewer than ${product.minReach} people near you can get an alert then, so we won’t charge you for one yet.`, code: 'too_few' });
      }
      details.sendAt = sendAt;
    }

    const order = await this.orders.create({
      businessId: business._id,
      productKey: product.key,
      kind: product.kind,
      name: product.name,
      price: product.price,
      per: product.per,
      status: product.kind === 'enquiry' ? AddonOrderStatus.NEW : AddonOrderStatus.PENDING_PAYMENT,
      createdBy: new Types.ObjectId(user.userId),
      ...details,
    });
    await this.audit.record({ action: 'addon.ordered', targetType: 'AddonOrder', targetId: order._id, after: { product: product.key, price: product.price, offer: offer && String(offer._id), sendAt: details.sendAt } });
    if (product.kind === 'enquiry') return { mode: 'enquiry', orderId: order._id };

    const description = (offer ? `${product.name}: ${offer.title}` : product.name).slice(0, 120);
    const session = await this.billing.oneOffCheckout({
      business,
      email: user.email,
      description,
      net: product.price,
      metadata: { type: 'addon', orderId: String(order._id), businessId: String(business._id) },
      successPath: '/dashboard/addons?checkout=success',
      cancelPath: '/dashboard/addons?checkout=cancelled',
    });
    if (session) {
      await this.orders.updateOne({ _id: order._id }, { $set: { stripeCheckoutSessionId: session.id } });
      return { mode: 'stripe', url: session.url, orderId: order._id };
    }
    // Mock mode: paid at once
    const payment = await this.billing.recordMockPayment(business._id, null, description, product.price, undefined, undefined, undefined, 'addon');
    await this.confirm(order, payment._id);
    return { mode: 'mock', orderId: order._id };
  }

  /** The Stripe webhook confirmed payment. It counts even after the unpaid order was let go: they have paid. */
  async paid(session: Stripe.Checkout.Session) {
    const id = session.metadata?.orderId;
    const order = id && Types.ObjectId.isValid(id) ? await this.orders.findById(id) : null;
    if (!order || order.paymentId || ![AddonOrderStatus.PENDING_PAYMENT, AddonOrderStatus.CANCELLED].includes(order.status)) return;
    const payment = await this.billing.recordCheckoutPayment(session, 'addon', order.name, order.businessId);
    await this.confirm(order, payment._id);
  }

  private async confirm(order: AddonOrderDocument, paymentId: Types.ObjectId) {
    const status = order.kind === 'alert' ? AddonOrderStatus.SCHEDULED : AddonOrderStatus.NEW;
    const confirmed = await this.orders.updateOne({ _id: order._id, paymentId: { $exists: false } }, { $set: { status, paymentId, paidAt: new Date() }, $unset: { cancelledAt: 1, cancelReason: 1 } });
    if (!confirmed.modifiedCount) return;
    await this.audit.record({ action: 'addon.paid', targetType: 'AddonOrder', targetId: order._id, after: { status } });
    if (order.kind === 'alert') return;
    await this.notifications.notifyBusiness(order.businessId, {
      type: 'addon_ordered',
      title: `We’ve got your order: ${order.name}`,
      body: 'Our team will be in touch if they need anything from you.',
      link: '/dashboard/addons',
    }, 'owners');
  }

  /** The owner gives up an unpaid order, or takes back a request nobody has started on. */
  async withdraw(id: string, user: AuthUser) {
    const order = Types.ObjectId.isValid(id) ? await this.orders.findById(id) : null;
    if (!order) throw new NotFoundException('Order not found');
    await this.access.load(String(order.businessId), user, 'owner', { write: true });
    const open = { _id: order._id, $or: [{ status: AddonOrderStatus.PENDING_PAYMENT }, { status: AddonOrderStatus.NEW, kind: 'enquiry' }] };
    const { modifiedCount } = await this.orders.updateOne(open, { $set: { status: AddonOrderStatus.CANCELLED, cancelledAt: new Date() } });
    if (!modifiedCount) throw new BadRequestException('Paid orders can only be cancelled by our team; contact us');
    await this.audit.record({ action: 'addon.withdrawn', targetType: 'AddonOrder', targetId: order._id });
    return { cancelled: true };
  }

  // ---------------------------------------------------------------------------------------------------
  // Cancelling with a refund (an admin, or an alert that couldn't go out)
  // ---------------------------------------------------------------------------------------------------

  /**
   * Cancels a paid order or a request, pays it back in full, and tells the owner why. False when it isn't in one of the
   * `from` statuses any more: an alert that is going out can only be stopped by its own sender.
   */
  async cancel(id: Types.ObjectId | string, reason: string, from: AddonOrderStatus[] = [AddonOrderStatus.SCHEDULED, ...OPEN_WORK]): Promise<boolean> {
    const now = new Date();
    const paid = await this.orders.exists({ _id: id, paymentId: { $exists: true } });
    // Out of the queue first, so two cancellations can't both refund it
    const order = await this.orders.findOneAndUpdate(
      { _id: id, status: { $in: from } },
      { $set: { status: AddonOrderStatus.CANCELLED, cancelledAt: now, cancelReason: reason, ...(paid ? { refundDueAt: now } : {}) }, $unset: { lockedUntil: 1 } },
      { new: true },
    );
    if (!order) return false;
    const refunded = paid ? await this.refund(order) : false;
    await this.audit.record({ action: 'addon.cancelled', targetType: 'AddonOrder', targetId: order._id, after: { refunded }, note: reason });
    await this.notifications.notifyBusiness(order.businessId, {
      type: 'addon_cancelled',
      title: order.kind === 'alert' ? `Your ${order.name.toLowerCase()} wasn’t sent` : `Your order was cancelled: ${order.name}`,
      body: `${reason.replace(/\.?$/, '.')}${paid ? ` ${refunded ? 'We’ve refunded you in full.' : 'We’re refunding you in full.'}` : ''}`,
      link: '/dashboard/addons',
    }, 'owners');
    return true;
  }

  /** Pays an order back. False when it didn't work: retryRefunds tries again. */
  private async refund(order: Pick<AddonOrder, 'paymentId' | 'cancelReason'> & { _id: Types.ObjectId }): Promise<boolean> {
    try {
      const payment = await this.payments.findById(order.paymentId).select('status').lean();
      // Already paid back from the payments page, or by a try whose answer got lost
      if (payment?.status !== PaymentStatus.REFUNDED) await this.billingAdmin.refund(String(order.paymentId), { reason: order.cancelReason });
      await this.orders.updateOne({ _id: order._id }, { $set: { refundedAt: new Date() } });
      return true;
    } catch (err) {
      this.logger.error(`Refunding add-on order ${String(order._id)} failed: ${(err as Error).message}`);
      await this.orders.updateOne({ _id: order._id }, { $set: { refundTriedAt: new Date() } });
      return false;
    }
  }

  async retryRefunds(now = new Date()) {
    const since = new Date(now.getTime() - REFUND_RETRY_HOURS * HOUR);
    const owed = await this.orders
      .find({ refundDueAt: { $lt: since }, refundedAt: { $exists: false }, $or: [{ refundTriedAt: { $exists: false } }, { refundTriedAt: { $lt: since } }] })
      .select('paymentId cancelReason')
      .limit(20)
      .lean();
    for (const order of owed) await this.refund(order);
  }

  // ---------------------------------------------------------------------------------------------------
  // Alerts going out
  // ---------------------------------------------------------------------------------------------------

  /** Sends one due alert and tells the owner how it went, or refunds it when it couldn't go out. */
  async sendAlert(id: Types.ObjectId | string, now = new Date()) {
    const outcome = await this.deals.process(id, await this.minReach(), now);
    if (!outcome) return;
    if (outcome.problem || !outcome.reached) {
      await this.cancel(id, outcome.problem ?? 'It couldn’t be delivered to anyone', [AddonOrderStatus.SENDING]);
      return;
    }
    const order = await this.orders.findOneAndUpdate({ _id: id, status: AddonOrderStatus.SENDING }, { $set: { status: AddonOrderStatus.DONE, finishedAt: now }, $unset: { lockedUntil: 1 } }, { new: true });
    if (!order) return;
    await this.audit.record({ action: 'addon.alert_sent', targetType: 'AddonOrder', targetId: order._id, after: { audience: order.audience, push: order.sentPush, email: order.sentEmail } });
    await this.notifications.notifyBusiness(order.businessId, {
      type: 'addon_alert_sent',
      title: `Your ${order.name.toLowerCase()} reached ${outcome.reached} ${outcome.reached === 1 ? 'person' : 'people'} nearby`,
      body: 'See views and redeem taps for the deal in Insights.',
      link: '/dashboard/insights',
    }, 'owners');
  }

  async sendDueAlerts(now = new Date()) {
    const due = await this.orders
      .find({ kind: 'alert', $or: [{ status: AddonOrderStatus.SCHEDULED, sendAt: { $lte: now } }, { status: AddonOrderStatus.SENDING, lockedUntil: { $lt: now } }] })
      .sort({ sendAt: 1 })
      .limit(10)
      .select('_id')
      .lean();
    for (const { _id } of due) await this.sendAlert(_id, now).catch((err: Error) => this.logger.error(`Alert ${String(_id)} failed: ${err.message}`));
  }

  async releaseUnpaid(now = new Date()) {
    await this.orders.updateMany(
      { status: AddonOrderStatus.PENDING_PAYMENT, createdAt: { $lt: new Date(now.getTime() - UNPAID_HOURS * HOUR) } },
      { $set: { status: AddonOrderStatus.CANCELLED, cancelledAt: now } },
    );
  }
}
