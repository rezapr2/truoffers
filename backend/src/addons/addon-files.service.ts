import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthUser } from '../common/decorators';
import { checkSignedValue, signValue } from '../platform/crypto';
import { DOCUMENT_KINDS, FileKind, IMAGE_KINDS, MIME, StorageService } from '../platform/storage.service';
import { AddonFile, AddonFileDocument, AddonFileKind } from '../schemas/addon.schema';

const MB = 1024 * 1024;
const DAY = 24 * 3600_000;

export const MAX_PHOTOS = 10;
export const MAX_MENUS = 5;
export const UPLOAD_BYTES = 15 * MB;

/** What an owner can upload for the team to work from. */
export type OwnerFileKind = AddonFileKind.LOGO | AddonFileKind.PHOTO | AddonFileKind.MENU;
export const OWNER_FILE_KINDS: OwnerFileKind[] = [AddonFileKind.LOGO, AddonFileKind.PHOTO, AddonFileKind.MENU];
export type OwnerFiles = Partial<Record<OwnerFileKind, string[]>>;
const ACCEPTED: Record<OwnerFileKind, FileKind[]> = {
  [AddonFileKind.LOGO]: IMAGE_KINDS,
  [AddonFileKind.PHOTO]: IMAGE_KINDS,
  // A scan, or a phone photo of the menu on the wall
  [AddonFileKind.MENU]: [...DOCUMENT_KINDS, 'webp'],
};

// Files nobody ordered with, and those of an order nobody paid for. A payment can be confirmed days late
const UNUSED_HOURS = 24;
const UNPAID_DAYS = 7;
const MAX_UNUSED = 40;

export interface FileView {
  _id: Types.ObjectId;
  kind: AddonFileKind;
  name: string;
  mime: string;
  size: number;
  note?: string;
  publicUrl?: string;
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
    publicUrl: file.publicUrl,
    createdAt: (file as unknown as { createdAt: Date }).createdAt,
    url,
    downloadUrl: `${url}&download=1`,
  };
}

/** The private files on add-on orders: what owners send for the team to work from, and what the team makes. */
@Injectable()
export class AddonFilesService {
  private readonly logger = new Logger(AddonFilesService.name);

  constructor(
    @InjectModel(AddonFile.name) readonly files: Model<AddonFileDocument>,
    private readonly storage: StorageService,
  ) {}

  /** One file from the owner, before the order or the answer it is for is sent. */
  async upload(businessId: Types.ObjectId, kind: OwnerFileKind, file: { buffer: Buffer; originalname: string } | undefined, user: AuthUser) {
    if (!file) throw new BadRequestException('Choose a file to upload');
    if ((await this.files.countDocuments({ businessId, orderId: { $exists: false } })) >= MAX_UNUSED) {
      throw new BadRequestException('You’ve uploaded a lot of files without ordering. Try again tomorrow, or contact us.');
    }
    const saved = await this.storage.save('private', file.buffer, ACCEPTED[kind], UPLOAD_BYTES);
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

  /** Ties uploaded files to an order. Until that is paid for they are only kept for a while; see keep(). */
  async claim(orderId: Types.ObjectId, businessId: Types.ObjectId, wanted: OwnerFiles) {
    if ((wanted.photo?.length ?? 0) > MAX_PHOTOS) throw new BadRequestException(`Add up to ${MAX_PHOTOS} photos`);
    if ((wanted.menu?.length ?? 0) > MAX_MENUS) throw new BadRequestException(`Add up to ${MAX_MENUS} menu files`);
    const kinds = OWNER_FILE_KINDS.map((kind) => ({ kind, _id: { $in: [...new Set(wanted[kind] ?? [])].map((id) => new Types.ObjectId(id)) } })).filter((k) => k._id.$in.length);
    const ids = kinds.flatMap((k) => k._id.$in);
    if (!ids.length) return;
    const claimed = await this.files.updateMany(
      { businessId, orderId: { $exists: false }, $or: kinds },
      { $set: { orderId, removeAfter: new Date(Date.now() + UNPAID_DAYS * DAY) } },
    );
    if (claimed.modifiedCount === ids.length) return;
    // Another order took some of them (a second tap on Pay), or they were deleted after a day
    await this.files.updateMany({ orderId, _id: { $in: ids } }, { $unset: { orderId: 1 }, $set: { removeAfter: new Date(Date.now() + UNUSED_HOURS * 3600_000) } });
    throw new ConflictException({ message: 'Some files are no longer there, or are already on another order. Look in your orders, or upload them again.', code: 'files_gone' });
  }

  /** The order is paid for: its files stay. */
  async keep(orderId: Types.ObjectId) {
    await this.files.updateMany({ orderId }, { $unset: { removeAfter: 1 } });
  }

  /** The files of some orders, oldest first, with links to them. */
  async of(orderIds: Types.ObjectId[]): Promise<Map<string, FileView[]>> {
    const map = new Map<string, FileView[]>();
    if (!orderIds.length) return map;
    for (const file of await this.files.find({ orderId: { $in: orderIds } }).sort({ createdAt: 1, _id: 1 }).lean()) {
      map.set(String(file.orderId), [...(map.get(String(file.orderId)) ?? []), viewOf(file)]);
    }
    return map;
  }

  /** The file behind a link from fileLink(), while the link lasts. */
  async openLink(id: string, until: string, signature: string, range?: string) {
    if (!Types.ObjectId.isValid(id) || !checkSignedValue('addon-file', `${id}:${until}`, signature) || !(Number(until) > Date.now())) {
      throw new ForbiddenException('This link has run out. Open the order again to get a new one.');
    }
    const file = await this.files.findById(id).lean();
    if (!file) throw new NotFoundException('File not found');
    return { view: viewOf(file), opened: await this.storage.open(file.storageKey, range) };
  }

  /** Deletes files nobody ordered with, and those of orders nobody paid for. */
  async removeUnused(now = new Date()) {
    const due = await this.files.find({ removeAfter: { $lt: now } }).limit(200).lean();
    for (const file of due) {
      await this.storage.remove(file.storageKey);
      await this.files.deleteOne({ _id: file._id });
    }
    if (due.length) this.logger.log(`Deleted ${due.length} unused file(s)`);
    return due.length;
  }
}
