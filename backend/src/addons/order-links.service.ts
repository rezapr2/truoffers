import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { BusinessStatus, VerificationLevel } from '../common/enums';
import { NotificationsService } from '../platform/notifications.service';
import { FetchFailedError } from '../scraper/safety/errors';
import { SafeFetchService } from '../scraper/safety/safe-fetch.service';
import { Business, BusinessDocument } from '../schemas/business.schema';

const DAY = 24 * 3600_000;
const TIMEOUT_MS = 20_000;
/** Checks in a row, a day or more apart, before a link counts as broken: a site can be down for an hour. */
export const BROKEN_AFTER = 2;

type LinkResult = 'works' | 'gone' | 'no_site' | 'unknown';
type OrderingFields = Pick<Business, 'orderUrl' | 'orderLinkCheck' | 'isFoodbellClient' | 'foodbell'>;

export const orderLinkBroken = (b: Pick<Business, 'orderUrl' | 'orderLinkCheck'>): boolean =>
  !!b.orderUrl && b.orderLinkCheck?.url === b.orderUrl && (b.orderLinkCheck.failures ?? 0) >= BROKEN_AFTER;

/** Why a takeaway could do with an ordering website, or null when it has one that works, or is on Foodbell already. */
export function orderingNeed(b: OrderingFields): 'no_link' | 'broken_link' | null {
  if (b.isFoodbellClient || b.foodbell?.status === 'connected') return null;
  if (!b.orderUrl?.trim()) return 'no_link';
  return orderLinkBroken(b) ? 'broken_link' : null;
}

/**
 * Opens the order link of each claimed takeaway once a week, and daily while it is failing, with the import robot's
 * SSRF-safe fetcher. Only a missing page, a server error or a domain that doesn't exist counts as broken: a site that
 * turns robots away, or one we never open (Just Eat, Facebook), is left alone.
 */
@Injectable()
export class OrderLinksService {
  private readonly logger = new Logger(OrderLinksService.name);

  constructor(
    @InjectModel(Business.name) private readonly businesses: Model<BusinessDocument>,
    private readonly fetcher: SafeFetchService,
    private readonly notifications: NotificationsService,
  ) {}

  async check(url: string): Promise<LinkResult> {
    try {
      const { status } = await this.fetcher.fetch(url, { purpose: 'page', signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (status >= 200 && status < 300) return 'works';
      // 503 is also how some sites turn robots away
      return status === 404 || status === 410 || (status >= 500 && status !== 503) ? 'gone' : 'unknown';
    } catch (err) {
      if (!(err instanceof FetchFailedError)) return 'unknown';
      if (err.code === 'dns') return 'no_site';
      // It answered, with something that isn't a page
      return err.code === 'content_type' || err.code === 'too_large' ? 'works' : 'unknown';
    }
  }

  private due(now: Date) {
    const before = (days: number) => new Date(now.getTime() - days * DAY);
    return {
      status: { $in: [BusinessStatus.ACTIVE, BusinessStatus.PENDING] },
      verificationLevel: { $gte: VerificationLevel.CLAIM_PENDING },
      orderUrl: { $exists: true, $nin: [null, ''] },
      isFoodbellClient: { $ne: true },
      $or: [
        { orderLinkCheck: { $exists: false } },
        { 'orderLinkCheck.checkedAt': { $lt: before(7) } },
        { 'orderLinkCheck.failures': { $gt: 0 }, 'orderLinkCheck.checkedAt': { $lt: before(1) } },
        { $expr: { $ne: ['$orderLinkCheck.url', '$orderUrl'] } },
      ],
    };
  }

  /** Checks the links that are due, a few at a time. */
  async run(now = new Date(), limit = 20) {
    const due = await this.businesses.find(this.due(now)).sort({ 'orderLinkCheck.checkedAt': 1 }).limit(limit).select('name orderUrl orderLinkCheck').lean();
    const results = await Promise.all(due.map(async (business) => ({ business, url: business.orderUrl!, result: await this.check(business.orderUrl!) })));
    // Every domain missing at once is our own connection
    const offline = results.length > 1 && results.every((r) => r.result === 'no_site');
    if (offline) {
      this.logger.warn('No order link could be looked up; trying again next time');
      return { checked: 0, broken: 0 };
    }
    let broken = 0;
    for (const { business, url, result } of results) {
      const earlier = business.orderLinkCheck?.url === url ? (business.orderLinkCheck.failures ?? 0) : 0;
      const failures = result === 'works' ? 0 : result === 'unknown' ? earlier : earlier + 1;
      const saved = await this.businesses.updateOne({ _id: business._id, orderUrl: url }, { $set: { orderLinkCheck: { url, failures, checkedAt: now } } }, { timestamps: false });
      if (!saved.matchedCount || failures < BROKEN_AFTER) continue;
      broken++;
      if (earlier < BROKEN_AFTER) {
        await this.notifications.notifyBusiness(business._id, {
          type: 'order_link_broken',
          title: 'Your order link isn’t working',
          body: `${url} didn’t open when we checked it. Change it in your profile, or see how to get your own ordering website.`,
          link: '/dashboard/addons',
        }, 'owners');
      }
    }
    return { checked: results.length, broken };
  }
}
