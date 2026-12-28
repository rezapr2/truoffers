import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { BillingService } from '../billing/billing.service';
import { AuthUser } from '../common/decorators';
import { can, Capability } from '../common/permissions';
import { NotificationsService } from '../platform/notifications.service';
import { AuditService } from '../scraper/audit/audit.service';
import { AddonOrderStatus } from '../schemas/addon.schema';
import { AddonsService } from './addons.service';

export interface AddonProductInput {
  name?: string;
  description?: string;
  price?: number;
  // null takes it off
  cost?: number | null;
  minReach?: number;
  active?: boolean;
}

const WORK_STATUSES = [AddonOrderStatus.NEW, AddonOrderStatus.IN_PROGRESS, AddonOrderStatus.DONE];

/** /admin/addons: what is on sale at what price, and the queue of orders and requests for the team. */
@Injectable()
export class AddonsAdminService {
  constructor(
    private readonly addons: AddonsService,
    private readonly billing: BillingService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  products() {
    return this.addons.catalogue(true);
  }

  async updateProduct(key: string, input: AddonProductInput) {
    await this.addons.catalogue(true);
    const product = await this.addons.products.findOne({ key });
    if (!product) throw new NotFoundException('Add-on not found');
    const values = () => ({ name: product.name, price: product.price, cost: product.cost, minReach: product.minReach, active: product.active });
    const before = values();
    product.set(Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)));
    if (input.cost === null) product.cost = undefined;
    // Compared before VAT, which isn't ours to keep
    const { amount } = await this.billing.breakdown(product.price);
    if (product.cost !== undefined && amount <= product.cost) {
      throw new BadRequestException({ message: `Set the price above what it costs you (£${product.cost.toFixed(2)} before VAT)`, code: 'below_cost' });
    }
    await product.save();
    await this.audit.record({ action: 'addon_product.updated', targetType: 'AddonProduct', targetId: key, before, after: values() });
    return product;
  }

  async orders(query: { status?: string; product?: string; businessId?: string }) {
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = { $in: query.status.split(',') };
    if (query.product) filter.productKey = query.product;
    if (query.businessId && Types.ObjectId.isValid(query.businessId)) filter.businessId = new Types.ObjectId(query.businessId);
    const [items, counts] = await Promise.all([
      this.addons.orders
        .find(filter)
        .sort({ createdAt: -1 })
        .limit(300)
        .select('-cursor -lockedUntil -stripeCheckoutSessionId')
        .populate('businessId', 'name slug town address postcode phone orderUrl')
        .populate('offerId', 'title displayLabel')
        .populate('createdBy', 'name email')
        .lean(),
      this.addons.orders.aggregate<{ _id: string; count: number }>([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    ]);
    return { items, counts: Object.fromEntries(counts.map((c) => [c._id, c.count])) };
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
      order.status = input.status!;
      if (order.status === AddonOrderStatus.IN_PROGRESS) order.startedAt ??= new Date();
      order.finishedAt = order.status === AddonOrderStatus.DONE ? new Date() : undefined;
    }
    await order.save();
    await this.audit.record({ action: 'addon.updated', targetType: 'AddonOrder', targetId: order._id, before, after: { status: order.status, resultUrl: order.resultUrl } });
    if (moved && order.status === AddonOrderStatus.DONE) {
      await this.notifications.notifyBusiness(order.businessId, {
        type: 'addon_done',
        title: `Ready: ${order.name}`,
        body: order.resultUrl ? 'Open it from your add-ons page.' : undefined,
        link: '/dashboard/addons',
      }, 'owners');
    }
    return order;
  }

  /** Cancels an order; a paid one is refunded in full, which only a super admin can do. */
  async cancel(id: string, reason: string, admin: AuthUser) {
    const order = await this.load(id);
    if (order.paymentId && !can(admin, Capability.BILLING_MANAGE)) throw new ForbiddenException('Only a super admin can cancel a paid order, because it is refunded');
    if (order.status === AddonOrderStatus.SENDING) throw new BadRequestException('This alert is going out now');
    if (!(await this.addons.cancel(order._id, reason))) throw new BadRequestException(`This order is already ${order.status.replace('_', ' ')}`);
    return this.load(id);
  }

  private async load(id: string) {
    const order = Types.ObjectId.isValid(id) ? await this.addons.orders.findById(id) : null;
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }
}
