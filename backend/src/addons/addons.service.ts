import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { DateTime } from 'luxon';
import { Model, Types } from 'mongoose';
import Stripe from 'stripe';
import { BillingAdminService } from '../billing/billing-admin.service';
import { BillingService } from '../billing/billing.service';
import { StripeService } from '../billing/stripe.service';
import { BusinessAccessService } from '../common/business-access';
import { normaliseUkPhone } from '../common/business-identity';
import { AuthUser } from '../common/decorators';
import { BusinessStatus, isVerifiedLevel, PaymentStatus, PUBLIC_OFFER_STATUSES } from '../common/enums';
import { DEALS_FROM_HOUR, DEALS_UNTIL_HOUR, DEFAULT_DEALS_PER_WEEK, inDealsHours, postcodeDistrict } from '../common/local-deals';
import { stillOn } from '../common/offer-end';
import { NotificationsService } from '../platform/notifications.service';
import { AuditService } from '../scraper/audit/audit.service';
import { AddonKey, AddonOrder, AddonOrderDocument, AddonOrderStatus, AddonProduct, AddonProductDocument, OPEN_WORK, SERVICE_KEYS } from '../schemas/addon.schema';
import { AnalyticsEvent, AnalyticsEventDocument } from '../schemas/analytics-event.schema';
import { BusinessDocument } from '../schemas/business.schema';
import { Offer, OfferDocument } from '../schemas/offer.schema';
import { Payment, PaymentDocument } from '../schemas/payment.schema';
import { AddonFilesService, MAX_MENUS, MAX_PHOTOS, OwnerFileKind } from './addon-files.service';
import { DEFAULT_ADDON_PRODUCTS, FIRST_WORDING, isContent, isService, isSetup, orderPage } from './addon-products';
import { ContentInput, ContentOrdersService, PROMOTABLE_STATUSES, RIGHTS_WORDING, workingDaysAfter } from './content-orders.service';
import { AlertRules, AlertTarget, LATEST_START_MS, LocalDealsService, offerProblem } from './local-deals.service';
import { orderingNeed } from './order-links.service';
import { OrderStagesService } from './order-stages.service';
import { SetupInput, SetupOrdersService } from './setup-orders.service';

const HOUR = 3600_000;
/** How far ahead an alert can be booked. */
const BOOK_AHEAD_DAYS = 14;
// An unpaid order is let go after this; a payment that still arrives counts (paid())
const UNPAID_HOURS = 2;
// A refund that failed is tried again no more often than this
const REFUND_RETRY_HOURS = 1;
const CANCELLABLE = [AddonOrderStatus.PENDING_APPROVAL, AddonOrderStatus.SCHEDULED, AddonOrderStatus.SENDING, ...OPEN_WORK];

// Asked for or bought once at a time
const ONE_AT_A_TIME = [AddonKey.ORDERING_WEBSITE, AddonKey.DONE_FOR_YOU];
/** Never given away: off sale without Stripe's live key, though test takeaways can still order it. */
const needsStripe = (product: Pick<AddonProduct, 'kind' | 'key'>) => product.kind === 'alert' || isService(product.key);
// Never sent to owners. What the team is drafting is only shown when it's ready (setup-orders.service.ts)
const STAFF_ONLY = '-setup -staffNote -stripeCheckoutSessionId -cursor -lockedUntil -refundTriedAt';

export interface OrderInput extends ContentInput, SetupInput {
  productKey: AddonKey;
  offerId?: string;
  // ISO time, or left out for "now"
  sendAt?: string;
  // Alerts: a postcode district, or left out for everyone within the takeaway's search radius
  area?: string;
  brief?: string;
  contactPhone?: string;
}

/** What people did with an alert. Counted without knowing who they are. */
export interface AlertResults {
  opened: number;
  orderClicks: number;
  callClicks: number;
}
type SentAlert = Pick<AddonOrder, 'kind' | 'startedAt' | 'businessId' | 'sentPush' | 'sentEmail'> & { _id: Types.ObjectId };
const RESULT_EVENTS: Record<string, keyof AlertResults> = { alert_open: 'opened', order_click: 'orderClicks', call_click: 'callClicks' };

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
    @InjectModel(AnalyticsEvent.name) private readonly events: Model<AnalyticsEventDocument>,
    private readonly billing: BillingService,
    private readonly stripe: StripeService,
    private readonly billingAdmin: BillingAdminService,
    private readonly access: BusinessAccessService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly deals: LocalDealsService,
    private readonly files: AddonFilesService,
    private readonly stages: OrderStagesService,
    private readonly contentOrders: ContentOrdersService,
    private readonly setupOrders: SetupOrdersService,
  ) {}

  async onModuleInit() {
    this.billing.registerCheckoutHandler('addon', (session) => this.paid(session));
    // The alert was on sale from its first release (December 2026). Once only: it is off until an admin switches it on
    await this.products.updateOne(
      { key: AddonKey.QUIET_DAY_ALERT, approvalRequired: { $exists: false } },
      { $set: { active: false, approvalRequired: true, perWeek: DEFAULT_DEALS_PER_WEEK } },
    );
    // So were the services, before they had an order form. Once only too; a name or description an admin wrote stays
    for (const product of await this.products.find({ key: { $in: SERVICE_KEYS }, testBusinessIds: { $exists: false } })) {
      const [first, now] = [FIRST_WORDING[product.key]!, DEFAULT_ADDON_PRODUCTS.find((p) => p.key === product.key)!];
      if (product.name === first.name) product.name = now.name;
      if (product.description === first.description) product.description = now.description;
      product.set({ active: false, testBusinessIds: [] });
      await product.save();
    }
    // A post or video waiting for its owner was still "in progress" in the first version of these orders
    const orders = this.orders.collection;
    await orders.updateMany({ review: 'waiting' }, { $set: { status: AddonOrderStatus.READY_TO_CHECK }, $unset: { review: '' } });
    await orders.updateMany({ review: 'changes' }, [{ $set: { ownerSent: 'changes', ownerSentAt: '$changeRequest.at' } }, { $unset: 'review' }]);
  }

  /** All the products, creating the defaults on a fresh database. */
  async catalogue() {
    if ((await this.products.estimatedDocumentCount()) === 0) await this.products.insertMany(DEFAULT_ADDON_PRODUCTS).catch(() => undefined);
    return this.products.find().sort({ sortOrder: 1 }).lean();
  }

  /** Whether a takeaway can buy it now. Alerts and services also need Stripe taking real payments, or every one would be free. */
  private async onSale(product: AddonProduct): Promise<boolean> {
    if (!product.active || (isContent(product.key) && !product.deliveryDays)) return false;
    return !needsStripe(product) || (await this.stripe.mode()) === 'live';
  }

  /** On the product's test list: it can order while the product is off sale. Only its team and our staff are sent its alerts. */
  private isTester(product: AddonProduct | undefined | null, businessId: Types.ObjectId): boolean {
    return !!product && needsStripe(product) && !!product.testBusinessIds?.some((id) => String(id) === String(businessId));
  }

  private alertProduct() {
    return this.products.findOne({ key: AddonKey.QUIET_DAY_ALERT }).lean();
  }

  private rules(product: Pick<AddonProduct, 'minReach' | 'perWeek'> | null | undefined): AlertRules {
    return { minReach: product?.minReach ?? 0, perWeek: product?.perWeek ?? DEFAULT_DEALS_PER_WEEK };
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
    const alert = products.find((p) => p.key === AddonKey.QUIET_DAY_ALERT);
    const test = this.isTester(alert, business._id);
    const offered = await Promise.all(products.map(async (p) => (p.key === AddonKey.ORDERING_WEBSITE && !need ? false : this.isTester(p, business._id) || (await this.onSale(p)))));
    const results = await this.results(orders);
    return {
      products: await Promise.all(
        products
          .filter((_, i) => offered[i])
          .map((p) => this.forSale(p, business._id)),
      ),
      orders: orders.map((o) => ({ ...o, results: results.get(String(o._id)) })),
      offers: live.filter((o) => stillOn(o, now)).map((o) => ({ _id: o._id, title: o.title, displayLabel: o.displayLabel, startsAt: o.startsAt, endsAt: o.endsAt })),
      alert: {
        ...(await this.reachOf(business, now, alert, { test })),
        perWeek: this.rules(alert).perWeek,
        fromHour: DEALS_FROM_HOUR,
        untilHour: DEALS_UNTIL_HOUR,
        bookAheadDays: BOOK_AHEAD_DAYS,
        approval: !!alert?.approvalRequired,
        test,
      },
      ordering: need ? { reason: need, url: need === 'broken_link' ? business.orderUrl : undefined } : null,
      business: { verified: isVerifiedLevel(business.verificationLevel), live: business.status === BusinessStatus.ACTIVE, address: [business.address, business.town, business.postcode].filter(Boolean).join(', '), phone: business.phone },
    };
  }

  /** A product as owners see it: never what it costs us, or who is testing it. */
  private async forSale(p: AddonProduct, businessId: Types.ObjectId) {
    return {
      key: p.key,
      kind: p.kind,
      name: p.name,
      description: p.description,
      per: p.per,
      price: await this.billing.breakdown(p.price),
      ...(isService(p.key) ? { test: this.isTester(p, businessId) } : {}),
      ...(isContent(p.key) ? { deliveryDays: p.deliveryDays, readyBy: p.deliveryDays && workingDaysAfter(new Date(), p.deliveryDays) } : {}),
    };
  }

  /** The posts and videos a takeaway can order, and what their order form needs. */
  async content(businessId: string, user: AuthUser) {
    const business = await this.access.load(businessId, user, 'owner');
    const products = await this.offered(business, isContent);
    const offers = products.length ? await this.offers.find({ businessId: business._id, status: { $in: PROMOTABLE_STATUSES } }).sort({ createdAt: -1 }).limit(100).lean() : [];
    return {
      products: await Promise.all(products.map((p) => this.forSale(p, business._id))),
      offers: offers.filter((o) => stillOn(o)).map((o) => ({ _id: o._id, title: o.title, status: o.status, endsAt: o.endsAt })),
      logoUrl: business.logoUrl,
      verified: isVerifiedLevel(business.verificationLevel),
      rights: RIGHTS_WORDING,
      maxPhotos: MAX_PHOTOS,
    };
  }

  /** The done-for-you setup for one takeaway: what its page is missing, and what the order form needs. */
  async setup(businessId: string, user: AuthUser) {
    const business = await this.access.load(businessId, user, 'owner');
    const [[product], missing, order] = await Promise.all([
      this.offered(business, isSetup),
      this.setupOrders.missing(business),
      this.orders.findOne({ businessId: business._id, productKey: AddonKey.DONE_FOR_YOU, status: { $in: OPEN_WORK } }).select('status').lean(),
    ]);
    return {
      product: product ? await this.forSale(product, business._id) : null,
      missing,
      order,
      verified: isVerifiedLevel(business.verificationLevel),
      address: [business.name, business.address, business.town, business.postcode].filter(Boolean).join(', '),
      phone: business.phone,
      maxPhotos: MAX_PHOTOS,
      maxMenus: MAX_MENUS,
    };
  }

  /** The products of a kind that a takeaway can order now. */
  private async offered(business: BusinessDocument, of: (key: AddonKey) => boolean) {
    const products = (await this.catalogue()).filter((p) => of(p.key));
    const offered = await Promise.all(products.map(async (p) => this.isTester(p, business._id) || (await this.onSale(p))));
    return products.filter((_, i) => offered[i]);
  }

  /** A file for an order they are filling in, or to answer the team on one they have. */
  async uploadFile(businessId: string, kind: OwnerFileKind, file: { buffer: Buffer; originalname: string } | undefined, user: AuthUser) {
    const business = await this.access.load(businessId, user, 'owner', { write: true });
    const asked = await this.orders.exists({ businessId: business._id, productKey: { $in: SERVICE_KEYS }, status: AddonOrderStatus.WAITING_FOR_OWNER });
    if (!asked && (!isVerifiedLevel(business.verificationLevel) || !(await this.offered(business, isService)).length)) {
      throw new BadRequestException('That add-on is not available right now');
    }
    return this.files.upload(business._id, kind, file, user);
  }

  /** Whether to offer the ordering website, for the dashboard's home page (staff see it too). */
  async orderingWebsite(businessId: string, user: AuthUser) {
    const business = await this.access.load(businessId, user);
    const need = orderingNeed(business);
    if (!need) return { reason: null };
    const [product, asked] = await Promise.all([
      this.catalogue().then((all) => all.find((p) => p.key === AddonKey.ORDERING_WEBSITE && p.active)),
      this.orders.exists({ businessId: business._id, productKey: AddonKey.ORDERING_WEBSITE, status: { $in: OPEN_WORK } }),
    ]);
    if (!product || asked) return { reason: null };
    return { reason: need, url: need === 'broken_link' ? business.orderUrl : undefined, name: product.name, per: product.per, price: await this.billing.breakdown(product.price) };
  }

  /**
   * How many people an alert could reach, everywhere near the takeaway or in one district, and the districts it can pick.
   * Below the least we sell it for, only that: a handful could be recognised.
   */
  private async reachOf(business: BusinessDocument, at: Date, product: AddonProduct | null | undefined, target: AlertTarget) {
    const rules = this.rules(product);
    const { total, areas } = await this.deals.reach(business, at, rules, { test: target.test });
    const least = this.deals.least(rules, target);
    const people = target.area ? (areas.find((a) => a.area === target.area)?.people ?? 0) : total;
    // "About 40": it moves as people join, leave and get other alerts
    const about = (n: number) => (n >= 100 ? Math.floor(n / 10) * 10 : n >= 25 ? Math.floor(n / 5) * 5 : n);
    return {
      enough: people >= least,
      reach: people >= least ? about(people) : null,
      areas: areas.map((a) => ({ area: a.area, reach: about(a.people) })),
      ownArea: postcodeDistrict(business.postcode),
      minReach: least,
      radiusMiles: this.deals.radiusMiles(business),
    };
  }

  async reachAt(businessId: string, input: { sendAt?: string; area?: string }, user: AuthUser) {
    const business = await this.access.load(businessId, user, 'owner');
    const product = await this.alertProduct();
    return this.reachOf(business, this.sendTime(input.sendAt), product, { area: input.area && postcodeDistrict(input.area)!, test: this.isTester(product, business._id) });
  }

  /** What each alert that went out led to: opened, then ordered or called from the deal or the takeaway's page. */
  async results(orders: SentAlert[]): Promise<Map<string, AlertResults>> {
    const sent = new Map(orders.filter((o) => o.kind === 'alert' && o.startedAt).map((o) => [String(o._id), o]));
    const results = new Map([...sent.keys()].map((id) => [id, { opened: 0, orderClicks: 0, callClicks: 0 }]));
    if (!sent.size) return results;
    // Populated on the admin's list
    const shop = (o: Pick<AddonOrder, 'businessId'>) => new Types.ObjectId(String((o.businessId as { _id?: Types.ObjectId } | null)?._id ?? o.businessId));
    const counts = await this.events.aggregate<{ _id: { alert: string; shop: Types.ObjectId; event: string }; count: number }>([
      { $match: { businessId: { $in: [...sent.values()].map(shop) }, eventName: { $in: Object.keys(RESULT_EVENTS) }, 'metadata.alertId': { $in: [...sent.keys()] } } },
      // Twice in one visit is one person; without consent to analytics there is no visit to go by
      { $group: { _id: { alert: '$metadata.alertId', shop: '$businessId', event: '$eventName', visit: { $ifNull: ['$sessionId', '$_id'] } } } },
      { $group: { _id: { alert: '$_id.alert', shop: '$_id.shop', event: '$_id.event' }, count: { $sum: 1 } } },
    ]);
    for (const { _id, count } of counts) {
      const order = sent.get(_id.alert)!;
      // The id is in the link, so another takeaway's page could be opened with it
      if (String(shop(order)) !== String(_id.shop)) continue;
      const reached = (order.sentPush ?? 0) + (order.sentEmail ?? 0);
      // Someone can open it on two devices: never more people than it was sent to
      results.get(_id.alert)![RESULT_EVENTS[_id.event]] = Math.min(count, reached);
    }
    return results;
  }

  private sendTime(input: string | undefined, now = new Date()): Date {
    const at = input ? new Date(input) : now;
    if (Number.isNaN(at.getTime())) throw new BadRequestException('Choose a time to send it');
    if (at.getTime() > now.getTime() + BOOK_AHEAD_DAYS * 24 * HOUR) throw new BadRequestException(`Choose a time in the next ${BOOK_AHEAD_DAYS} days`);
    if (at.getTime() < now.getTime() - 5 * 60_000) throw new BadRequestException('That time has passed. Choose a later one.');
    const time = at < now ? now : at;
    if (!inDealsHours(time)) {
      throw new BadRequestException({ message: `Alerts go out between ${DEALS_FROM_HOUR}am and ${DEALS_UNTIL_HOUR - 12}pm. Choose a time in between.`, code: 'quiet_hours' });
    }
    return time;
  }

  async order(businessId: string, input: OrderInput, user: AuthUser) {
    const business = await this.access.load(businessId, user, 'owner', { write: true });
    await this.catalogue();
    const product = await this.products.findOne({ key: input.productKey }).lean();
    const test = this.isTester(product, business._id);
    if (!product || !(test || (await this.onSale(product)))) throw new BadRequestException('That add-on is not available right now');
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
    const details: Partial<AddonOrder> = { offerId: offer?._id, brief: input.brief?.trim() || undefined, contactPhone, ...(test ? { test } : {}) };
    if (product.kind === 'alert') {
      if (business.status !== BusinessStatus.ACTIVE) throw new ForbiddenException('Your listing is not live, so its deals can’t be sent');
      if (!offer) throw new BadRequestException('Choose the deal to send');
      const sendAt = this.sendTime(input.sendAt);
      const problem = offerProblem(offer, sendAt);
      if (problem) throw new BadRequestException(`${problem}. Choose another deal or time.`);
      const area = input.area && postcodeDistrict(input.area)!;
      const reach = await this.reachOf(business, sendAt, product, { area, test });
      if (!reach.enough) {
        const message = test
          ? 'Nobody can get this test yet. Someone on your team needs to turn on deal alerts in their account, with a postcode near the takeaway.'
          : `Fewer than ${reach.minReach} people ${area ? `in ${area}` : 'near you'} can get an alert then, so we won’t charge you for one yet.`;
        throw new BadRequestException({ message, code: 'too_few' });
      }
      Object.assign(details, { sendAt, area });
    }
    const orderId = new Types.ObjectId();
    if (isContent(product.key)) Object.assign(details, { deliveryDays: product.deliveryDays }, await this.contentOrders.prepare(orderId, business._id, offer, input));
    if (isSetup(product.key)) Object.assign(details, await this.setupOrders.prepare(orderId, business._id, input));

    const order = await this.orders.create({
      _id: orderId,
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
    await this.audit.record({ action: 'addon.ordered', targetType: 'AddonOrder', targetId: order._id, after: { product: product.key, price: product.price, offer: offer && String(offer._id), sendAt: details.sendAt, area: details.area, test: details.test } });
    if (product.kind === 'enquiry') return { mode: 'enquiry', orderId: order._id };
    // A trial pays only when Stripe is on a test key, with a test card
    if (test && (await this.stripe.mode()) !== 'test') {
      await this.confirm(order);
      return { mode: 'test', orderId: order._id };
    }

    const description = (offer ? `${product.name}: ${offer.title}` : product.name).slice(0, 120);
    const session = await this.billing.oneOffCheckout({
      business,
      email: user.email,
      description,
      net: product.price,
      metadata: { type: 'addon', orderId: String(order._id), businessId: String(business._id) },
      successPath: `${orderPage(order)}?checkout=success`,
      cancelPath: `${orderPage(order)}?checkout=cancelled`,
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

  /** Back to the payment page of an order that isn't paid yet. The same one, so it can't be paid twice. */
  async resumePayment(id: string, user: AuthUser) {
    const order = Types.ObjectId.isValid(id) ? await this.orders.findById(id) : null;
    if (!order) throw new NotFoundException('Order not found');
    await this.access.load(String(order.businessId), user, 'owner', { write: true });
    const stripe = order.status === AddonOrderStatus.PENDING_PAYMENT && order.stripeCheckoutSessionId ? await this.stripe.client() : null;
    const session = await stripe?.checkout.sessions.retrieve(order.stripeCheckoutSessionId!).catch(() => null);
    if (session?.status !== 'open' || !session.url) throw new BadRequestException('This order can’t be paid for any more. Please order again.');
    return { url: session.url };
  }

  /** The Stripe webhook confirmed payment. It counts even after the unpaid order was let go: they have paid. */
  async paid(session: Stripe.Checkout.Session) {
    const id = session.metadata?.orderId;
    const order = id && Types.ObjectId.isValid(id) ? await this.orders.findById(id) : null;
    if (!order || order.paymentId || ![AddonOrderStatus.PENDING_PAYMENT, AddonOrderStatus.CANCELLED].includes(order.status)) return;
    const payment = await this.billing.recordCheckoutPayment(session, 'addon', order.name, order.businessId);
    await this.confirm(order, payment._id);
  }

  private async confirm(order: AddonOrderDocument, paymentId?: Types.ObjectId) {
    const approval = order.kind === 'alert' && !!(await this.alertProduct())?.approvalRequired;
    const status = order.kind !== 'alert' ? AddonOrderStatus.NEW : approval ? AddonOrderStatus.PENDING_APPROVAL : AddonOrderStatus.SCHEDULED;
    const dueAt = order.deliveryDays ? workingDaysAfter(new Date(), order.deliveryDays) : undefined;
    const confirmed = await this.orders.updateOne(
      { _id: order._id, paymentId: { $exists: false } },
      { $set: { status, ...(paymentId ? { paymentId, paidAt: new Date() } : {}), ...(dueAt ? { dueAt } : {}) }, $unset: { cancelledAt: 1, cancelReason: 1 } },
    );
    if (!confirmed.modifiedCount) return;
    await this.files.keep(order._id);
    await this.audit.record({ action: 'addon.paid', targetType: 'AddonOrder', targetId: order._id, after: { status } });
    if (order.kind === 'service') await this.stages.tell({ ...order.toObject(), status, dueAt });
  }

  /** An admin has looked at an alert: it goes out at its time, or in the next minute when that has come. */
  async approve(id: Types.ObjectId | string, now = new Date()) {
    const waiting = await this.orders.findOne({ _id: id, status: AddonOrderStatus.PENDING_APPROVAL }).select('sendAt').lean();
    if (!waiting) throw new BadRequestException('This alert isn’t waiting for approval');
    if (waiting.sendAt! < now && (!inDealsHours(now) || now.getTime() - waiting.sendAt!.getTime() > LATEST_START_MS)) {
      throw new BadRequestException({ message: 'It’s too late to send this one. Stop it, and the owner gets their money back.', code: 'too_late' });
    }
    const order = await this.orders.findOneAndUpdate({ _id: id, status: AddonOrderStatus.PENDING_APPROVAL }, { $set: { status: AddonOrderStatus.SCHEDULED, approvedAt: now } }, { new: true });
    if (!order) throw new BadRequestException('This alert isn’t waiting for approval');
    await this.audit.record({ action: 'addon.approved', targetType: 'AddonOrder', targetId: order._id });
    const at = DateTime.fromJSDate(order.sendAt!, { zone: 'Europe/London' }).setLocale('en-GB');
    await this.notifications.notifyBusiness(order.businessId, {
      type: 'addon_alert_approved',
      title: `Your ${order.name.toLowerCase()} is approved`,
      body: order.sendAt! <= now ? 'It’s going out now.' : `It goes out on ${at.toFormat('cccc d LLLL')} at ${at.toFormat('HH:mm')}.`,
      link: '/dashboard/addons',
    }, 'owners');
    return order;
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
   * `from` statuses any more. An alert that is going out stops after the few people it is being sent to.
   */
  async cancel(id: Types.ObjectId | string, reason: string, { from = CANCELLABLE, unsent = false }: { from?: AddonOrderStatus[]; unsent?: boolean } = {}): Promise<boolean> {
    const now = new Date();
    const paid = await this.orders.exists({ _id: id, paymentId: { $exists: true } });
    // Out of the queue first, so two cancellations can't both refund it
    const order = await this.orders.findOneAndUpdate(
      { _id: id, status: { $in: from } },
      { $set: { status: AddonOrderStatus.CANCELLED, cancelledAt: now, cancelReason: reason, ...(paid ? { refundDueAt: now } : {}) }, $unset: { lockedUntil: 1, ownerSent: 1, ownerSentAt: 1 } },
      { new: true },
    );
    if (!order) return false;
    const refunded = paid ? await this.refund(order) : false;
    await this.audit.record({ action: 'addon.cancelled', targetType: 'AddonOrder', targetId: order._id, after: { refunded }, note: reason });
    const why = `${reason.replace(/\.?$/, '.')}${paid ? ` ${refunded ? 'We’ve refunded you in full.' : 'We’re refunding you in full.'}` : order.test ? ' It was a test, so nothing was charged.' : ''}`;
    if (order.kind === 'service') {
      await this.stages.tell(order, { words: { headline: 'cancelled', message: why } });
      return true;
    }
    await this.notifications.notifyBusiness(order.businessId, {
      type: 'addon_cancelled',
      title: order.kind !== 'alert' ? `Your order was cancelled: ${order.name}` : `Your ${order.name.toLowerCase()} ${order.startedAt && !unsent ? 'was stopped' : 'wasn’t sent'}`,
      body: why,
      link: orderPage(order),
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
    const outcome = await this.deals.process(id, this.rules(await this.alertProduct()), now);
    if (!outcome) return;
    if (outcome.problem || !outcome.reached) {
      await this.cancel(id, outcome.problem ?? 'It couldn’t be delivered to anyone', { from: [AddonOrderStatus.SENDING], unsent: true });
      return;
    }
    const order = await this.orders.findOneAndUpdate({ _id: id, status: AddonOrderStatus.SENDING }, { $set: { status: AddonOrderStatus.DONE, finishedAt: now }, $unset: { lockedUntil: 1 } }, { new: true });
    if (!order) return;
    await this.audit.record({ action: 'addon.alert_sent', targetType: 'AddonOrder', targetId: order._id, after: { audience: order.audience, push: order.sentPush, email: order.sentEmail } });
    await this.notifications.notifyBusiness(order.businessId, {
      type: 'addon_alert_sent',
      title: `Your ${order.name.toLowerCase()} reached ${outcome.reached} ${outcome.reached === 1 ? 'person' : 'people'} nearby`,
      body: 'See how many opened it, and tapped to order or call.',
      link: '/dashboard/addons',
    }, 'owners');
  }

  async sendDueAlerts(now = new Date()) {
    const missed = await this.orders
      .find({ kind: 'alert', status: AddonOrderStatus.PENDING_APPROVAL, sendAt: { $lt: new Date(now.getTime() - LATEST_START_MS) } })
      .limit(10)
      .select('_id')
      .lean();
    for (const { _id } of missed) await this.cancel(_id, 'We didn’t get to check it in time', { from: [AddonOrderStatus.PENDING_APPROVAL] });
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
