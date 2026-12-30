import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { chmod, copyFile, mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import { S3Client, s3ConfigFromEnv } from './s3';

export type Bucket = 'public' | 'private';
export type FileKind = 'jpg' | 'png' | 'webp' | 'pdf' | 'mp4';

export const MIME: Record<FileKind, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
};

export const IMAGE_KINDS: FileKind[] = ['jpg', 'png', 'webp'];
export const DOCUMENT_KINDS: FileKind[] = ['pdf', 'jpg', 'png'];

export const KEY_PATTERN = /^(public|private)\/\d{4}\/\d{2}\/[a-f0-9]{32}\.(jpg|png|webp|pdf|mp4)$/;

// Resized copies of public images (image-variants.service.ts): variants/public/2026/11/<id>.w640.avif
const VARIANT_PATTERN = /^variants\/public\/\d{4}\/\d{2}\/[a-f0-9]{32}\.w\d{2,4}\.(webp|avif)$/;
export type VariantFormat = 'webp' | 'avif';
const VARIANT_MIME: Record<VariantFormat, string> = { webp: 'image/webp', avif: 'image/avif' };

/** The widths the site asks for in srcset (frontend lib/images.ts); anything else gets the nearest one up. */
export const VARIANT_WIDTHS = [160, 320, 640, 960, 1280, 1920] as const;

/** The stored key of a public image's resized copy. */
export function variantKey(key: string, width: number, format: VariantFormat): string {
  return `variants/${key.replace(/\.(jpg|png|webp)$/, '')}.w${width}.${format}`;
}

/** What a file really is, from its first bytes; the browser's declared type is ignored. */
export function sniffKind(buffer: Buffer): FileKind | null {
  if (buffer.length < 12) return null;
  if (buffer.subarray(0, 4).toString('latin1') === '%PDF') return 'pdf';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  // The same box starts iPhone photos (heic) and QuickTime videos (qt), which not every browser can show
  if (buffer.subarray(4, 8).toString('latin1') === 'ftyp' && /^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash)$/.test(buffer.subarray(8, 12).toString('latin1'))) return 'mp4';
  return null;
}

/** A stored file ready to send: a path under `root` on disk, or the bucket's answer, with the part of it that was asked for. */
export type OpenedFile = { path: string } | { status: number; headers: Record<string, string>; body: Readable };

/**
 * Files on local disk under UPLOAD_DIR (a Docker volume in production), or in an S3-compatible bucket with
 * STORAGE_DRIVER=s3 (see s3.ts). Either way public files (photos, logos, menus) are served at
 * /api/files/public/... and private files (verification documents, report photos) are only ever streamed by
 * the controllers that check who is asking, so the bucket itself stays private.
 */
@Injectable()
export class StorageService {
  readonly root = path.resolve(process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads'));
  private readonly s3 = (() => {
    const config = s3ConfigFromEnv();
    return config ? new S3Client(config) : null;
  })();

  get driver(): 'disk' | 's3' {
    return this.s3 ? 's3' : 'disk';
  }

  async save(bucket: Bucket, buffer: Buffer, allowed: FileKind[], maxBytes: number): Promise<{ key: string; kind: FileKind; size: number; url?: string }> {
    const { key, kind } = this.accept(bucket, buffer ?? Buffer.alloc(0), buffer?.length ?? 0, allowed, maxBytes);
    await this.write(key, buffer, kind);
    return { key, kind, size: buffer.length, url: bucket === 'public' ? publicUrl(key) : undefined };
  }

  /** Like save(), for a file too big to hold in memory: `file` is where the upload was written. It is copied, not moved. */
  async saveFile(bucket: Bucket, file: string, allowed: FileKind[], maxBytes: number): Promise<{ key: string; kind: FileKind; size: number }> {
    const { size } = await stat(file);
    const handle = await open(file, 'r');
    const start = Buffer.alloc(32);
    try {
      await handle.read(start, 0, start.length, 0);
    } finally {
      await handle.close();
    }
    const { key, kind } = this.accept(bucket, start, size, allowed, maxBytes);
    if (this.s3) {
      await this.s3.putFile(key, file, MIME[kind]);
    } else {
      const target = this.pathFor(key);
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(file, target);
      await chmod(target, 0o640);
    }
    return { key, kind, size };
  }

  /** Refuses a file that is empty, too big or not one of the allowed kinds, by its first bytes. Otherwise a new key for it. */
  private accept(bucket: Bucket, start: Buffer, size: number, allowed: FileKind[], maxBytes: number): { key: string; kind: FileKind } {
    if (!size) throw new BadRequestException('The file is empty');
    if (size > maxBytes) throw new BadRequestException(`Files must be ${Math.round(maxBytes / 1024 / 1024)} MB or smaller`);
    const kind = sniffKind(start);
    if (!kind || !allowed.includes(kind)) {
      throw new BadRequestException(`Upload a ${allowed.map((k) => k.toUpperCase()).join(', ')} file`);
    }
    const now = new Date();
    return { kind, key: `${bucket}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${randomBytes(16).toString('hex')}.${kind}` };
  }

  /** Stores bytes under a key produced by save() (also used to copy files from disk to a bucket). */
  async write(key: string, buffer: Buffer, kind: FileKind): Promise<void> {
    if (!KEY_PATTERN.test(key)) throw new BadRequestException('Invalid file key');
    if (this.s3) return this.s3.put(key, buffer, MIME[kind]);
    const file = this.pathFor(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, buffer, { mode: 0o640 });
  }

  async read(key: string): Promise<{ buffer: Buffer; mime: string }> {
    if (!KEY_PATTERN.test(key)) throw new NotFoundException('File not found');
    if (this.s3) {
      const buffer = await this.s3.get(key);
      if (!buffer) throw new NotFoundException('File not found');
      return { buffer, mime: MIME[key.split('.').pop() as FileKind] };
    }
    const file = this.pathFor(key);
    try {
      await stat(file);
    } catch {
      throw new NotFoundException('File not found');
    }
    const kind = key.split('.').pop() as FileKind;
    return { buffer: await readFile(file), mime: MIME[kind] };
  }

  /** For sending a file without holding it in memory. `range` is the browser's Range header: videos are played in parts. */
  async open(key: string, range?: string): Promise<OpenedFile> {
    if (!KEY_PATTERN.test(key)) throw new NotFoundException('File not found');
    if (!this.s3) return { path: key };
    const res = await this.s3.open(key, range);
    if (!res?.body) throw new NotFoundException('File not found');
    const headers = Object.fromEntries(['content-length', 'content-range', 'accept-ranges', 'etag'].flatMap((h) => (res.headers.get(h) ? [[h, res.headers.get(h)!]] : [])));
    return { status: res.status, headers, body: Readable.fromWeb(res.body as ReadableStream) };
  }

  /** A stored resized copy, or null when it hasn't been made yet. */
  async readVariant(key: string): Promise<Buffer | null> {
    if (!VARIANT_PATTERN.test(key)) return null;
    if (this.s3) return this.s3.get(key);
    try {
      return await readFile(this.pathFor(key));
    } catch {
      return null;
    }
  }

  async writeVariant(key: string, buffer: Buffer, format: VariantFormat): Promise<void> {
    if (!VARIANT_PATTERN.test(key)) throw new BadRequestException('Invalid variant key');
    if (this.s3) return this.s3.put(key, buffer, VARIANT_MIME[format]);
    const file = this.pathFor(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, buffer, { mode: 0o640 });
  }

  async remove(key: string | undefined | null): Promise<void> {
    if (!key || !KEY_PATTERN.test(key)) return;
    // Its resized copies go with it
    const variants = /^public\/.+\.(jpg|png|webp)$/.test(key)
      ? VARIANT_WIDTHS.flatMap((w) => (['webp', 'avif'] as const).map((f) => variantKey(key, w, f)))
      : [];
    if (this.s3) {
      await this.s3.delete(key);
      await Promise.all(variants.map((v) => this.s3!.delete(v).catch(() => {})));
      return;
    }
    await rm(this.pathFor(key), { force: true });
    await Promise.all(variants.map((v) => rm(this.pathFor(v), { force: true })));
  }

  /** The key behind a public URL produced by save(), or null for anything else (e.g. an external image). */
  keyFromUrl(url: string | undefined | null): string | null {
    const match = url ? /\/api\/files\/(public\/\d{4}\/\d{2}\/[a-f0-9]{32}\.(?:jpg|png|webp|pdf))$/.exec(url) : null;
    return match ? match[1] : null;
  }

  isValidKey(key: string): boolean {
    return KEY_PATTERN.test(key);
  }

  private pathFor(key: string): string {
    const file = path.resolve(this.root, key);
    if (!file.startsWith(this.root + path.sep)) throw new NotFoundException('File not found');
    return file;
  }
}

// Same-origin in production (Caddy proxies /api); the frontend prefixes its API origin in development.
export function publicUrl(key: string): string {
  return `/api/files/${key}`;
}
