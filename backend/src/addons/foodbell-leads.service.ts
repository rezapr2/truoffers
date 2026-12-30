import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { DateTime } from 'luxon';
import { Model, Types } from 'mongoose';
import { BillingService } from '../billing/billing.service';
import { BusinessStatus, OPEN_BUSINESS_STATUSES } from '../common/enums';
import { orderLinkProblem, OrderLinkProblem } from '../common/order-link';
import { EmailService, siteUrl } from '../platform/email.service';
import { SettingsService } from '../platform/settings.service';
import { AuditService } from '../scraper/audit/audit.service';
import { AddonKey, AddonOrder, AddonOrderDocument, AddonOrderStatus, AddonProduct, AddonProductDocument, FoodbellLead, LEAD_PLACES, LeadPlace, OPEN_WORK } from '../schemas/addon.schema';
import { AnalyticsEvent, AnalyticsEventDocument } from '../schemas/analytics-event.schema';
import { Business, BusinessDocument } from '../schemas/business.schema';
import { BusinessChangeRequest, BusinessChangeRequestDocument } from '../schemas/business-team.schema';
import { isTester } from './addon-products';

/** What the owner agrees to on the form. Kept with each lead as they read it, so change it here only. */
export const CONTACT_WORDING = 'I agree that TruOffers can send these details to the Foodbell team, and that they can contact me about an ordering website.';

/** How long the card stays away after "Not now", and after they asked and we finished with it. */
const REST_DAYS = 30;
const DAY = 24 * 3600_000;

export interface LeadInput {
  takeawayName?: string;
  contactName?: string;
  contactPhone?: string;
  agreed?: boolean;
  place?: LeadPlace;
}

export type FoodbellNeed = 'no_link' | OrderLinkProblem;

const WHY: Record<FoodbellNeed, string> = {
  no_link: 'they have no order link',
  broken: 'their order link didn’t open when we checked it',
  invalid: 'their order link isn’t a web address',
  mismatch: 'their order link isn’t on their own website or an ordering site we know',
};

/**
 * Foodbell, offered to takeaways in their dashboard while customers have nowhere to order online, or while they have the
 * admin's "Order link problem" flag. Never to Foodbell's own customers. An owner's request is an add-on order, and is
 * emailed to the Foodbell team. It has nothing to do with search: being on Foodbell moves nobody up (search.service.ts).
 */
@Injectable()
export class FoodbellLeadsService {
  constructor(
    @InjectModel(AddonProduct.name) private readonly products: Model<AddonProductDocument>,
    @InjectModel(AddonOrder.name) private readonly orders: Model<AddonOrderDocument>,
    @InjectModel(AnalyticsEvent.name) private readonly events: Model<AnalyticsEventDocument>,
    @InjectModel(Business.name) private readonly businesses: Model<BusinessDocument>,
    @InjectModel(BusinessChangeRequest.name) private readonly changeRequests: Model<BusinessChangeRequestDocument>,
    private readonly settings: SettingsService,
    private readonly billing: BillingService,
    private readonly email: EmailService,
    private readonly audit: AuditService,
  ) {}

  async need(b: BusinessDocument): Promise<FoodbellNeed | null> {
    if (b.isFoodbellClient || b.foodbell?.status === 'connected' || !OPEN_BUSINESS_STATUSES.includes(b.status)) return null;
    const problem = b.orderUrl?.trim() ? orderLinkProblem(b, (await this.settings.get()).knownOrderingDomains) : 'no_link';
    // They have given us a link, which a moderator is still to check
    const given = problem && (await this.changeRequests.exists({ businessId: b._id, status: 'pending', changes: { $elemMatch: { field: 'orderUrl', to: { $nin: [null, ''] } } } }));
    return given ? null : problem;
  }

  /** What to show this takeaway about Foodbell, or null. `card`: whether the card may show, or is resting. */
  async offer(business: BusinessDocument) {
    const reason = await this.need(business);
    if (!reason) return null;
    const [product, last] = await Promise.all([
      this.products.findOne({ key: AddonKey.ORDERING_WEBSITE }).lean(),
      this.orders.findOne({ businessId: business._id, productKey: AddonKey.ORDERING_WEBSITE }).sort({ createdAt: -1 }).select('status finishedAt cancelledAt').lean(),
    ]);
    const test = isTester(product, business._id);
    if (!product || !(product.active || test) || (last && OPEN_WORK.includes(last.status))) return null;
    const since = Date.now() - REST_DAYS * DAY;
    const resting = [business.foodbellDismissedAt, last?.finishedAt, last?.cancelledAt].some((at) => at && at.getTime() > since);
    return {
      reason,
      ...(reason === 'no_link' ? {} : { url: business.orderUrl }),
      name: product.name,
      description: product.description,
      per: product.per,
      price: await this.billing.breakdown(product.price),
      setupTerms: product.setupTerms,
      agreement: CONTACT_WORDING,
      card: !resting,
      test,
    };
  }

  /** "Not now": the card stays away for 30 days, for everyone who runs this takeaway. */
  async dismiss(business: BusinessDocument) {
    await this.businesses.updateOne({ _id: business._id }, { $set: { foodbellDismissedAt: new Date() } }, { timestamps: false });
    return { dismissed: true };
  }

  /** The owner's checked details, and what they agreed to. */
  prepare(reason: FoodbellNeed, business: BusinessDocument, input: LeadInput): { lead: FoodbellLead } {
    const line = (value?: string) => value?.replace(/\s+/g, ' ').trim() ?? '';
    const [takeaway, name] = [line(input.takeawayName), line(input.contactName)];
    if (!takeaway) throw new BadRequestException('Enter your takeaway’s name');
    if (!name) throw new BadRequestException('Enter your name');
    if (!input.contactPhone?.trim()) throw new BadRequestException('Enter a phone number to reach you on');
    if (!input.agreed) throw new BadRequestException('Tick the box to agree to be contacted');
    return {
      lead: { takeaway, name, agreedAt: new Date(), wording: CONTACT_WORDING, place: input.place ?? 'addons', reason, ...(reason === 'no_link' ? {} : { orderUrl: business.orderUrl }) },
    };
  }

  /**
   * Emails a lead to the address in Add-ons > Prices, or says that the owner took it back. The lead is in the admin's queue
   * either way, with what became of the email.
   */
  async send(order: AddonOrderDocument, { cancelled = false } = {}) {
    const [product, business] = await Promise.all([this.products.findOne({ key: order.productKey }).select('leadEmail').lean(), this.businesses.findById(order.businessId).lean()]);
    const lead = order.lead!;
    const to = product?.leadEmail;
    const headline = cancelled ? 'Foodbell lead cancelled' : 'Foodbell lead';
    const message = cancelled
      ? `${lead.name} doesn’t want a call about a Foodbell ordering website any more.`
      : `${lead.name} asked about a Foodbell ordering website, and agreed to be contacted about it.`;
    const result = to
      ? (
          await this.email.send({
            to,
            template: 'foodbell_lead',
            vars: {
              headline: order.test ? `Test: ${headline}` : headline,
              message: order.test ? `This is a test.\n\n${message}` : message,
              takeaway: lead.takeaway,
              name: lead.name,
              phone: order.contactPhone,
              listing: [business?.name, business?.address, business?.town, business?.postcode].filter(Boolean).join(', '),
              why: `${WHY[lead.reason as FoodbellNeed]}${lead.orderUrl ? ` (${lead.orderUrl})` : ''}`,
              askedAt: DateTime.fromJSDate(lead.agreedAt, { zone: 'Europe/London' }).setLocale('en-GB').toFormat('cccc d LLLL yyyy, HH:mm'),
              page: business && business.status === BusinessStatus.ACTIVE ? `Their page on TruOffers:\n\n${siteUrl(`/takeaway/${business.slug}`)}` : undefined,
            },
          })
        ).status
      : 'no_address';
    if (!cancelled) await this.orders.updateOne({ _id: order._id }, { $set: { 'lead.emailedTo': to, 'lead.emailedAt': new Date(), 'lead.emailResult': result } });
    return result;
  }

  /** The owner took their request back: whoever has it by email shouldn't call them. */
  async takeBack(order: AddonOrderDocument) {
    if (order.lead?.emailedTo) await this.send(order, { cancelled: true });
  }

  async sendAgain(id: string) {
    const order = Types.ObjectId.isValid(id) ? await this.orders.findOne({ _id: id, lead: { $exists: true } }) : null;
    if (!order) throw new NotFoundException('Lead not found');
    if (!OPEN_WORK.includes(order.status) || !order.lead?.name) throw new BadRequestException('This lead is closed');
    const result = await this.send(order);
    await this.audit.record({ action: 'foodbell_lead.sent', targetType: 'AddonOrder', targetId: order._id, after: { result } });
    return { result };
  }

  /** How often owners saw it, tapped "Ask about Foodbell" and asked, by where in the dashboard. Tests are counted apart. */
  async stats(days: number) {
    const since = new Date(Date.now() - days * DAY);
    const [product, seen, asked] = await Promise.all([
      this.products.findOne({ key: AddonKey.ORDERING_WEBSITE }).select('active leadEmail').lean(),
      this.events.aggregate<{ _id: { event: string; place: string; test: boolean; business: Types.ObjectId }; count: number }>([
        { $match: { eventName: { $in: ['foodbell_view', 'foodbell_click'] }, createdAt: { $gte: since }, 'metadata.place': { $in: [...LEAD_PLACES] } } },
        { $group: { _id: { event: '$eventName', place: '$metadata.place', test: { $eq: ['$metadata.test', true] }, business: '$businessId' }, count: { $sum: 1 } } },
      ]),
      this.orders
        .find({ productKey: AddonKey.ORDERING_WEBSITE, createdAt: { $gte: since }, status: { $ne: AddonOrderStatus.PENDING_PAYMENT } })
        .select('businessId lead.place test')
        .lean(),
    ]);
    type Row = { kind: 'views' | 'clicks' | 'leads'; place: string; test: boolean; business: string; count: number };
    const rows: Row[] = [
      ...seen.map(({ _id, count }) => ({ kind: _id.event === 'foodbell_view' ? ('views' as const) : ('clicks' as const), place: _id.place, test: _id.test, business: String(_id.business), count })),
      // Asked on the add-ons page, before there was a form
      ...asked.map((o) => ({ kind: 'leads' as const, place: o.lead?.place ?? 'addons', test: !!o.test, business: String(o.businessId), count: 1 })),
    ];
    const count = (of: Row[]) => {
      const [views, clicks, leads] = (['views', 'clicks', 'leads'] as const).map((kind) => {
        const own = of.filter((r) => r.kind === kind);
        return { total: own.reduce((sum, r) => sum + r.count, 0), takeaways: new Set(own.map((r) => r.business)).size };
      });
      return { views, clicks, leads };
    };
    const real = rows.filter((r) => !r.test);
    return {
      days,
      onSale: !!product?.active,
      leadEmail: product?.leadEmail,
      all: count(real),
      places: LEAD_PLACES.map((place) => ({ place, ...count(real.filter((r) => r.place === place)) })),
      tests: count(rows.filter((r) => r.test)),
    };
  }
}
