import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { BillingService } from '../billing/billing.service';
import { StripeService } from '../billing/stripe.service';
import { AuthUser } from '../common/decorators';
import { can, Capability } from '../common/permissions';
import { NotificationsService } from '../platform/notifications.service';
import { AuditService } from '../scraper/audit/audit.service';
import { AddonKey, AddonOrderStatus } from '../schemas/addon.schema';
import { AddonsService } from './addons.service';
import { ContentOrdersService, isContent, orderPage } from './content-orders.service';
import { LocalDealsService } from './local-deals.service';

export interface AddonProductInput {
  name?: string;
  description?: string;
  price?: number;
  // null takes it off
  cost?: number | null;
  minReach?: number;
  approvalRequired?: boolean;
  perWeek?: number;
  deliveryDays?: number;
  testBusinessIds?: string[];
  active?: boolean;
}

const WORK_STATUSES = [AddonOrderStatus.NEW, AddonOrderStatus.IN_PROGRESS, AddonOrderStatus.DONE];

/**
 * /admin/addons: what is on sale at what price, and the queue of orders and requests for the team. The quiet-day alert
 * is looked after in /admin/promotions.
 */
@Injectable()
export class AddonsAdminService {
  constructor(
    private readonly addons: AddonsService,
    private readonly billing: BillingService,
    private readonly stripe: StripeService,
    private readonly deals: LocalDealsService,
    private readonly content: ContentOrdersService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** Every product with its test takeaways, and whether Stripe lets posts and videos go on sale. */
  async products() {
    await this.addons.catalogue();
    const [products, stripe] = await Promise.all([this.addons.products.find().sort({ sortOrder: 1 }).populate('testBusinessIds', 'name verificationLevel').lean(), this.stripe.mode()]);
    return { products, stripe };
  }

  /** The alert, its test takeaways, and whether Stripe lets it go on sale. */
  async alert() {
    await this.addons.catalogue();
    const [product, stripe] = await Promise.all([
      this.addons.products.findOne({ key: AddonKey.QUIET_DAY_ALERT }).populate('testBusinessIds', 'name slug town verificationLevel').lean(),
      this.stripe.mode(),
    ]);
    if (!product) throw new NotFoundException('Add-on not found');
    return { product, stripe };
  }

  alertAudience() {
    return this.deals.optedInByArea();
  }

  async updateProduct(key: string, input: AddonProductInput) {
    await this.addons.catalogue();
    const product = await this.addons.products.findOne({ key });
    if (!product) throw new NotFoundException('Add-on not found');
    const content = isContent(product.key);
    const values = () => ({
      name: product.name,
      price: product.price,
      cost: product.cost,
      active: product.active,
      ...(product.kind === 'alert' ? { minReach: product.minReach, perWeek: product.perWeek, approvalRequired: product.approvalRequired } : {}),
      ...(content ? { deliveryDays: product.deliveryDays } : {}),
      ...(content || product.kind === 'alert' ? { testBusinessIds: (product.testBusinessIds ?? []).map(String) } : {}),
    });
    const before = values();
    product.set(Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)));
    if (input.cost === null) product.cost = undefined;
    // Compared before VAT, which isn't ours to keep
    const { amount } = await this.billing.breakdown(product.price);
    if (product.cost !== undefined && amount <= product.cost) {
      throw new BadRequestException({ message: `Set the price above what it costs you (£${product.cost.toFixed(2)} before VAT)`, code: 'below_cost' });
    }
    if (content && product.active && !product.deliveryDays) {
      throw new BadRequestException({ message: 'Enter the delivery time first. Owners see it before they pay.', code: 'delivery_needed' });
    }
    if ((content || product.kind === 'alert') && input.active && !before.active && (await this.stripe.mode()) !== 'live') {
      throw new BadRequestException({ message: 'Connect Stripe with a live key first, in Settings. Until then nobody can pay for it.', code: 'stripe_needed' });
    }
    await product.save();
    await this.audit.record({ action: 'addon_product.updated', targetType: 'AddonProduct', targetId: key, before, after: values() });
    return product;
  }

  async orders(query: { status?: string; kind?: 'alert' | 'work'; product?: string; businessId?: string }) {
    const kind = query.kind ? { kind: query.kind === 'alert' ? 'alert' : { $ne: 'alert' } } : {};
    const filter: Record<string, unknown> = { ...kind };
    if (query.status) filter.status = { $in: query.status.split(',') };
    if (query.product) filter.productKey = query.product;
    if (query.businessId && Types.ObjectId.isValid(query.businessId)) filter.businessId = new Types.ObjectId(query.businessId);
    const [items, counts] = await Promise.all([
      this.addons.orders
        .find(filter)
        .sort({ createdAt: -1 })
        .limit(300)
        .select('-cursor -lockedUntil -stripeCheckoutSessionId')
        .populate('businessId', 'name slug town address postcode phone orderUrl logoUrl')
        .populate('offerId', 'title displayLabel status')
        .populate('createdBy', 'name email')
        .lean(),
      this.addons.orders.aggregate<{ _id: string; count: number }>([{ $match: kind }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    ]);
    const [results, files] = await Promise.all([this.addons.results(items), this.content.filesOf(items.filter((o) => isContent(o.productKey)).map((o) => o._id))]);
    return { items: items.map((o) => ({ ...o, results: results.get(String(o._id)), files: files.get(String(o._id)) })), counts: Object.fromEntries(counts.map((c) => [c._id, c.count])) };
  }

  /** Moves work along, keeps a note for staff, and tells the owner when it's finished. */
  async update(id: string, input: { status?: AddonOrderStatus; staffNote?: string; resultUrl?: string }) {
    const order = await this.load(id);
    const before = { status: order.status, resultUrl: order.resultUrl };
    if (input.staffNote !== undefined) order.staffNote = input.staffNote.trim() || undefined;
    if (input.resultUrl !== undefined) order.resultUrl = input.resultUrl.trim() || undefined;
    const moved = input.status !== undefined && input.status !== order.status;
    if (moved) {
      if (order.kind === 'alert' || !WORK_STATUSES.includes(order.status) || !WORK_STATUSES.includes(input.status!)) {
        throw new BadRequestException(`This order is ${order.status.replace('_', ' ')} and can’t be moved`);
      }
      // A post or video is done when the owner approves it. Staff can close it for them once there is a file to download
      if (input.status === AddonOrderStatus.DONE && isContent(order.productKey) && !order.resultFileId) throw new BadRequestException('Upload the finished file first');
      order.status = input.status!;
      order.review = undefined;
      if (order.status === AddonOrderStatus.IN_PROGRESS) order.startedAt ??= new Date();
      order.finishedAt = order.status === AddonOrderStatus.DONE ? new Date() : undefined;
    }
    await order.save();
    await this.audit.record({ action: 'addon.updated', targetType: 'AddonOrder', targetId: order._id, before, after: { status: order.status, resultUrl: order.resultUrl } });
    if (moved && order.status === AddonOrderStatus.DONE) {
      await this.notifications.notifyBusiness(order.businessId, {
        type: 'addon_done',
        title: `Ready: ${order.name}`,
        body: order.resultUrl ? 'Open it from your add-ons page.' : order.resultFileId ? 'You can download it from your order.' : undefined,
        link: orderPage(order),
      }, 'owners');
    }
    return order;
  }

  async approve(id: string) {
    const order = await this.load(id);
    return this.addons.approve(order._id);
  }

  /** Cancels an order, or stops an alert that is going out; a paid one is refunded in full, by a super admin only. */
  async cancel(id: string, reason: string, admin: AuthUser) {
    const order = await this.load(id);
    if (order.paymentId && !can(admin, Capability.BILLING_MANAGE)) throw new ForbiddenException('Only a super admin can cancel a paid order, because it is refunded');
    if (!(await this.addons.cancel(order._id, reason))) throw new BadRequestException(`This order is already ${(await this.load(id)).status.replace('_', ' ')}`);
    return this.load(id);
  }

  private async load(id: string) {
    const order = Types.ObjectId.isValid(id) ? await this.addons.orders.findById(id) : null;
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }
}
