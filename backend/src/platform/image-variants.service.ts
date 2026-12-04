import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp';
import { StorageService, VARIANT_WIDTHS, VariantFormat, variantKey } from './storage.service';

/**
 * Resized AVIF/WebP copies of uploaded photos and logos, so phones download a 640px AVIF instead of the original
 * 3000px JPEG (Core Web Vitals: LCP). Each copy is made once, on first request, and stored next to the original.
 */
@Injectable()
export class ImageVariantsService {
  private readonly logger = new Logger(ImageVariantsService.name);
  private readonly inFlight = new Map<string, Promise<Buffer | null>>();

  constructor(private readonly storage: StorageService) {}

  static width(requested: number): number {
    return VARIANT_WIDTHS.find((w) => w >= requested) ?? VARIANT_WIDTHS[VARIANT_WIDTHS.length - 1];
  }

  /** The browser's best format from its Accept header, or null to send the original. */
  static format(accept: string | undefined): VariantFormat | null {
    if (!accept) return null;
    if (accept.includes('image/avif')) return 'avif';
    if (accept.includes('image/webp')) return 'webp';
    return null;
  }

  /** Null when the original isn't an image we can resize (the caller then sends the original). */
  async get(key: string, width: number, format: VariantFormat): Promise<Buffer | null> {
    if (!/^public\/.+\.(jpg|png|webp)$/.test(key)) return null;
    const vKey = variantKey(key, width, format);
    const stored = await this.storage.readVariant(vKey);
    if (stored) return stored;

    let job = this.inFlight.get(vKey);
    if (!job) {
      job = this.make(key, vKey, width, format).finally(() => this.inFlight.delete(vKey));
      this.inFlight.set(vKey, job);
    }
    return job;
  }

  private async make(key: string, vKey: string, width: number, format: VariantFormat): Promise<Buffer | null> {
    try {
      const { buffer } = await this.storage.read(key);
      const pipeline = sharp(buffer, { limitInputPixels: 40_000_000 })
        .rotate() // honour the phone's EXIF orientation, then drop the metadata
        .resize({ width, withoutEnlargement: true });
      const out =
        format === 'avif'
          ? await pipeline.avif({ quality: 52, effort: 3 }).toBuffer()
          : await pipeline.webp({ quality: 78 }).toBuffer();
      await this.storage.writeVariant(vKey, out, format);
      return out;
    } catch (err) {
      this.logger.warn(`Could not resize ${key} to ${width}px ${format}: ${(err as Error).message}`);
      return null;
    }
  }
}
