import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import sharp from 'sharp';
import { releaseWebsiteLogo } from '../../common/website-logo';
import { IMAGE_KINDS, sniffKind, StorageService } from '../../platform/storage.service';
import { Business, BusinessDocument } from '../../schemas/business.schema';
import type { LogoCandidate } from '../extraction/logo';
import type { PageLoader } from '../pipeline/page-loader';
import { LOGO_LIMITS } from '../scraper.constants';

export interface PreparedLogo {
  png: Buffer;
  // Wider (or taller) than LOGO_LIMITS.wideAspect: a square icon is preferred when there is one
  wide: boolean;
}

const WHITE = { r: 255, g: 255, b: 255 };

/**
 * A logo from a website as a square PNG for the round badge, or null when the bytes aren't a usable logo. A
 * square one fills the square; a wordmark is centred on its own background colour (white if see-through), small
 * enough to stay inside the circle. Transparency is flattened, so it reads the same in dark mode.
 */
export async function prepareLogo(input: Buffer): Promise<PreparedLogo | null> {
  const kind = sniffKind(input);
  if (!kind || !IMAGE_KINDS.includes(kind)) return null;
  const open = () => sharp(input, { limitInputPixels: LOGO_LIMITS.maxInputPixels, animated: false }).rotate();
  try {
    // Turning by the EXIF orientation swaps width and height, which changes neither of these
    const { width = 0, height = 0 } = await sharp(input).metadata();
    if (width * height > LOGO_LIMITS.maxInputPixels) return null;
    const [short, long] = [Math.min(width, height), Math.max(width, height)];
    if (short < LOGO_LIMITS.minSide || long < LOGO_LIMITS.minLongSide || long / short > LOGO_LIMITS.maxAspect) return null;
    const aspect = long / short;

    if (aspect <= 1.15) {
      const side = Math.min(LOGO_LIMITS.size, short);
      const png = await open().resize(side, side, { fit: 'cover' }).flatten({ background: WHITE }).png().toBuffer();
      return { png, wide: false };
    }

    // At most 78% of the square across, and less for a nearly square one, so its corners stay inside the circle
    const fill = Math.min(0.78, 0.95 / Math.sqrt(1 + 1 / (aspect * aspect)));
    const side = Math.min(LOGO_LIMITS.size, Math.round(long / fill));
    const box = Math.round(side * fill);
    const fitted = await open().resize(box, box, { fit: 'inside' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const corner = fitted.data.subarray(0, 4);
    const background = corner[3] >= 250 ? { r: corner[0], g: corner[1], b: corner[2] } : WHITE;
    const [padX, padY] = [side - fitted.info.width, side - fitted.info.height];
    const png = await sharp(fitted.data, { raw: { width: fitted.info.width, height: fitted.info.height, channels: 4 } })
      .flatten({ background })
      .extend({ top: Math.floor(padY / 2), bottom: Math.ceil(padY / 2), left: Math.floor(padX / 2), right: Math.ceil(padX / 2), background })
      .png()
      .toBuffer();
    return { png, wide: aspect > LOGO_LIMITS.wideAspect };
  } catch {
    // Corrupt, truncated, or too many pixels to decode
    return null;
  }
}

/**
 * Puts the logo on a takeaway's homepage on the listings matched to the website, like its opening hours: only on
 * listings without one, never over a logo a person uploaded, and never one a person took off again. Our own copy is
 * kept, so customers' browsers never contact the takeaway's website, and replaced when the website shows a
 * different logo. Only the worker fetches; images come through the same gate, robots.txt and rate limit as pages.
 */
@Injectable()
export class WebsiteLogosService {
  constructor(
    @InjectModel(Business.name) private readonly businesses: Model<BusinessDocument>,
    private readonly storage: StorageService,
  ) {}

  /** The number of listings whose logo was set or replaced. */
  async apply(loader: Pick<PageLoader, 'fetchImage'>, candidates: LogoCandidate[], businessIds: Types.ObjectId[], log: (message: string) => void): Promise<number> {
    if (!candidates.length || !businessIds.length) return 0;
    const offered = new Set(candidates.map((c) => c.url));
    const listings = await this.businesses
      .find({ _id: { $in: businessIds }, $or: [{ logoUrl: { $in: [null, ''] } }, { logoSource: 'website' }] })
      .select('logoUrl logoSource logoSourceUrl logoRejectedUrl')
      .lean();
    // Still the logo on the website: nothing to fetch
    const due = listings.filter((b) => !(b.logoSource === 'website' && b.logoUrl && b.logoSourceUrl && offered.has(b.logoSourceUrl)));
    if (!due.length) return 0;

    const prepared = new Map<string, Promise<PreparedLogo | null>>();
    const prepare = (url: string) => {
      let job = prepared.get(url);
      if (!job) {
        job = loader.fetchImage(url).then((raw) => (raw ? prepareLogo(raw) : null));
        prepared.set(url, job);
      }
      return job;
    };
    const pick = async (from: LogoCandidate[]) => {
      let fallback: { candidate: LogoCandidate; logo: PreparedLogo } | null = null;
      for (const candidate of from.slice(0, LOGO_LIMITS.maxTries)) {
        const logo = await prepare(candidate.url);
        if (logo && !logo.wide) return { candidate, logo };
        if (logo) fallback ??= { candidate, logo };
      }
      return fallback;
    };
    const stored = new Map<string, Promise<string>>();
    const store = (sourceUrl: string, logo: PreparedLogo) => {
      let job = stored.get(sourceUrl);
      if (!job) {
        job = this.storage.save('public', logo.png, IMAGE_KINDS, LOGO_LIMITS.maxBytes).then((saved) => saved.url!);
        stored.set(sourceUrl, job);
      }
      return job;
    };

    let updated = 0;
    for (const listing of due) {
      const choice = await pick(candidates.filter((c) => c.url !== listing.logoRejectedUrl));
      if (!choice || (listing.logoSource === 'website' && listing.logoSourceUrl === choice.candidate.url)) continue;
      const url = await store(choice.candidate.url, choice.logo);
      // Unless a person set a logo meanwhile
      const { modifiedCount } = await this.businesses.updateOne(
        { _id: listing._id, $or: [{ logoUrl: { $in: [null, ''] } }, { logoSource: 'website' }] },
        { $set: { logoUrl: url, logoSource: 'website', logoSourceUrl: choice.candidate.url } },
        // A routine check is not an edit of the listing
        { timestamps: false },
      );
      if (!modifiedCount) continue;
      updated++;
      log(`Took the logo from ${choice.candidate.url} (${choice.candidate.method})`);
      if (listing.logoSource === 'website') await releaseWebsiteLogo(this.businesses, this.storage, listing.logoUrl);
    }
    // A copy no listing ended up with
    for (const job of stored.values()) await releaseWebsiteLogo(this.businesses, this.storage, await job);
    return updated;
  }
}
