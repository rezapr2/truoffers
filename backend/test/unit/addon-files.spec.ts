import { createServer, IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { workingDaysAfter } from '../../src/addons/content-orders.service';
import { S3Client, sha256Hex } from '../../src/platform/s3';
import { sniffKind, StorageService } from '../../src/platform/storage.service';

const box = (brand: string) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftyp${brand}`, 'latin1'), Buffer.alloc(12)]);

describe('finished files for posts and videos', () => {
  it('tells an MP4 video from other files that start the same way', () => {
    for (const brand of ['isom', 'iso5', 'mp42', 'mp41', 'avc1', 'M4V ']) expect(sniffKind(box(brand))).toBe('mp4');
    // QuickTime, and photos straight from an iPhone or in AVIF
    for (const brand of ['qt  ', 'heic', 'mif1', 'avif']) expect(sniffKind(box(brand))).toBeNull();
  });

  describe('on disk', () => {
    let dir: string;
    const before = process.env.UPLOAD_DIR;
    beforeAll(async () => {
      dir = await mkdtemp(path.join(tmpdir(), 'truoffers-files-'));
      process.env.UPLOAD_DIR = path.join(dir, 'uploads');
    });
    afterAll(async () => {
      process.env.UPLOAD_DIR = before;
      await rm(dir, { recursive: true, force: true });
    });

    it('keeps a video by its content, not its name, and refuses the rest', async () => {
      const storage = new StorageService();
      const upload = path.join(dir, 'upload');
      const video = Buffer.concat([box('mp42'), Buffer.alloc(5000, 7)]);
      await writeFile(upload, video);
      const saved = await storage.saveFile('private', upload, ['mp4'], 10_000);
      expect(saved).toMatchObject({ kind: 'mp4', size: video.length });
      expect(await readFile(path.join(storage.root, saved.key))).toEqual(video);
      expect((await storage.read(saved.key)).mime).toBe('video/mp4');
      await expect(storage.saveFile('private', upload, ['jpg', 'png'], 10_000)).rejects.toThrow('Upload a JPG, PNG file');
      await expect(storage.saveFile('private', upload, ['mp4'], 4000)).rejects.toThrow(/or smaller/);
      await writeFile(upload, '');
      await expect(storage.saveFile('private', upload, ['mp4'], 10_000)).rejects.toThrow('The file is empty');
    });
  });

  describe('in a bucket', () => {
    let server: Server;
    let client: S3Client;
    const objects = new Map<string, Buffer>();
    const seen: IncomingMessage[] = [];
    beforeAll(async () => {
      server = createServer((req, res) => {
        seen.push(req);
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c)).on('end', () => {
          if (req.method === 'PUT') {
            const body = Buffer.concat(chunks);
            // As S3 does: the signed hash has to match what arrived
            if (sha256Hex(body) !== req.headers['x-amz-content-sha256']) return res.writeHead(400).end('XAmzContentSHA256Mismatch');
            objects.set(req.url!, body);
            return res.end();
          }
          const body = objects.get(req.url!);
          if (!body) return res.writeHead(404).end();
          const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '') ?? [];
          if (from === undefined) return res.writeHead(200, { 'content-length': body.length }).end(body);
          const part = body.subarray(Number(from), to ? Number(to) + 1 : undefined);
          res.writeHead(206, { 'content-length': part.length, 'content-range': `bytes ${from}-${Number(from) + part.length - 1}/${body.length}` }).end(part);
        });
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      client = new S3Client({ bucket: 'files', region: 'auto', accessKeyId: 'id', secretAccessKey: 'secret', endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, forcePathStyle: true });
    });
    afterAll(() => new Promise((resolve) => server.close(resolve)));

    it('uploads from disk with its length and hash, and reads back the part a video player asks for', async () => {
      const dir = await mkdtemp(path.join(tmpdir(), 'truoffers-s3-'));
      const file = path.join(dir, 'video.mp4');
      const video = Buffer.concat([box('isom'), Buffer.from(Array.from({ length: 200_000 }, (_, i) => i % 251))]);
      await writeFile(file, video);
      await client.putFile('private/a.mp4', file, 'video/mp4');
      await rm(dir, { recursive: true, force: true });
      expect(seen[0].headers).toMatchObject({ 'content-length': String(video.length), 'content-type': 'video/mp4' });
      expect(objects.get('/files/private/a.mp4')!.equals(video)).toBe(true);

      const part = (await client.open('private/a.mp4', 'bytes=100-199'))!;
      expect(part.status).toBe(206);
      expect(part.headers.get('content-range')).toBe(`bytes 100-199/${video.length}`);
      expect(Buffer.from(await part.arrayBuffer()).equals(video.subarray(100, 200))).toBe(true);
      expect(seen.at(-1)!.headers.authorization).toContain('range');
      expect(await client.open('private/missing.mp4')).toBeNull();
    });
  });
});

describe('the day a post or video is due', () => {
  const day = (from: string, days: number) => workingDaysAfter(new Date(from), days).toISOString();

  it('skips weekends and bank holidays, and lasts until the end of that day in the UK', () => {
    // Wednesday to the Wednesday after, over a weekend
    expect(day('2027-02-03T10:00:00Z', 5)).toBe('2027-02-10T23:59:59.999Z');
    // Wednesday 30 December: Thursday, then New Year's Day and a weekend, then Monday
    expect(day('2026-12-30T10:00:00Z', 2)).toBe('2027-01-04T23:59:59.999Z');
    // Ordered late on a Friday in summer time
    expect(day('2027-07-02T22:30:00Z', 1)).toBe('2027-07-05T22:59:59.999Z');
  });
});
