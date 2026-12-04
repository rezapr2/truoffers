import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { ImageVariantsService } from '../../src/platform/image-variants.service';
import { IMAGE_KINDS, StorageService, variantKey } from '../../src/platform/storage.service';

/** Resized AVIF/WebP copies for srcset: made once, stored beside the original, removed with it. */
describe('ImageVariantsService', () => {
  let dir: string;
  let storage: StorageService;
  let variants: ImageVariantsService;

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'truoffers-variants-'));
    process.env.UPLOAD_DIR = dir;
    storage = new StorageService();
    variants = new ImageVariantsService(storage);
  });

  afterAll(async () => {
    delete process.env.UPLOAD_DIR;
    await rm(dir, { recursive: true, force: true });
  });

  it('picks the nearest width up and the best accepted format', () => {
    expect(ImageVariantsService.width(500)).toBe(640);
    expect(ImageVariantsService.width(5000)).toBe(1920);
    expect(ImageVariantsService.format('image/avif,image/webp,*/*')).toBe('avif');
    expect(ImageVariantsService.format('image/webp,*/*')).toBe('webp');
    expect(ImageVariantsService.format('*/*')).toBeNull();
  });

  it('resizes a photo once, stores the copy and deletes it with the original', async () => {
    const jpeg = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#F3C141' } }).jpeg().toBuffer();
    const { key } = await storage.save('public', jpeg, IMAGE_KINDS, 10 * 1024 * 1024);

    const out = await variants.get(key, 640, 'webp');
    expect(out).not.toBeNull();
    const meta = await sharp(out!).metadata();
    expect(meta.format).toBe('webp');
    expect(meta.width).toBe(640);

    const stored = path.join(dir, variantKey(key, 640, 'webp'));
    await expect(stat(stored)).resolves.toBeTruthy();

    await storage.remove(key);
    await expect(stat(stored)).rejects.toThrow();
  });

  it('never enlarges and ignores private files', async () => {
    const small = await sharp({ create: { width: 200, height: 100, channels: 3, background: '#10462F' } }).png().toBuffer();
    const { key } = await storage.save('public', small, IMAGE_KINDS, 1024 * 1024);
    const out = await variants.get(key, 960, 'avif');
    expect((await sharp(out!).metadata()).width).toBe(200);

    const priv = await storage.save('private', small, IMAGE_KINDS, 1024 * 1024);
    expect(await variants.get(priv.key, 640, 'webp')).toBeNull();
  });
});
