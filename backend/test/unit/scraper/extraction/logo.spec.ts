import * as cheerio from 'cheerio';
import sharp from 'sharp';
import { logoCandidates } from '../../../../src/scraper/extraction/logo';
import { prepareLogo } from '../../../../src/scraper/lifecycle/website-logos';

const PAGE = 'https://www.curryhouse.test/';
const candidates = (html: string) => logoCandidates(cheerio.load(html), PAGE, 'curryhouse.test');

const image = (width: number, height: number, background: { r: number; g: number; b: number; alpha: number }, format: 'png' | 'jpeg' = 'png') =>
  sharp({ create: { width, height, channels: 4, background } })[format]().toBuffer();
const RED = { r: 200, g: 20, b: 20, alpha: 1 };

describe('logo candidates on a homepage', () => {
  it('ranks the declared logo, then the header logo, then the phone icons, largest first', () => {
    const found = candidates(`
      <html><head>
        <link rel="icon" href="/favicon-32.png" sizes="32x32">
        <link rel="icon" href="/icon-192.png" sizes="192x192">
        <link rel="apple-touch-icon" href="/apple-touch-icon.png">
        <meta name="msapplication-TileImage" content="/tile-270.png">
        <script type="application/ld+json">{"@context":"https://schema.org","@graph":[
          {"@type":"Restaurant","name":"Curry House","logo":{"@id":"https://www.curryhouse.test/#logo"}},
          {"@type":"ImageObject","@id":"https://www.curryhouse.test/#logo","url":"https://www.curryhouse.test/wp-content/uploads/logo.png"}
        ]}</script>
      </head><body>
        <header><a href="/"><img class="custom-logo" src="data:image/gif;base64,R0lGOD" data-src="/img/header-logo.png" alt="Curry House"></a></header>
      </body></html>`);
    expect(found).toEqual([
      { url: 'https://www.curryhouse.test/wp-content/uploads/logo.png', method: 'jsonld:logo' },
      { url: 'https://www.curryhouse.test/img/header-logo.png', method: 'html:header_logo' },
      { url: 'https://www.curryhouse.test/apple-touch-icon.png', method: 'html:apple_touch_icon' },
      // A tile states no size, so it counts as 144 pixels
      { url: 'https://www.curryhouse.test/icon-192.png', method: 'html:icon' },
      { url: 'https://www.curryhouse.test/tile-270.png', method: 'html:icon' },
    ]);
  });

  it('takes the largest image a srcset offers', () => {
    expect(candidates('<div class="site-logo"><img src="/logo.png" srcset="/logo.png 1x, /logo@2x.png 2x"></div>')).toEqual([
      { url: 'https://www.curryhouse.test/logo@2x.png', method: 'html:header_logo' },
    ]);
  });

  it("skips other companies' badges, footer images, other websites and formats it can't keep", () => {
    const found = candidates(`
      <header>
        <a href="https://www.just-eat.co.uk/restaurants-curry-house"><img class="logo" src="/img/order-logo.png"></a>
        <img class="logo" src="/img/just_eat_logo.png" alt="Order on Just Eat">
        <img class="logo" src="/img/logo.svg">
        <img class="logo" src="https://cdn.sitebuilder.test/u/curry-house/logo.png">
        <img src="/img/apple-pay-logo.png">
      </header>
      <footer><img class="logo" src="/img/fhrs-logo.png"></footer>
      <link rel="apple-touch-icon" href="https://static.sitebuilder.test/default-icon.png">`);
    expect(found).toEqual([]);
  });

  it('keeps a takeaway logo whose name happens to contain a word like "apple"', () => {
    expect(candidates('<header><img class="logo" src="/img/big-apple-pizza.png" alt="Big Apple Pizza"></header>')).toHaveLength(1);
  });
});

describe('preparing a website logo for the round badge', () => {
  it('keeps a square logo square, at most 512 pixels', async () => {
    const logo = await prepareLogo(await image(800, 800, RED));
    expect(logo?.wide).toBe(false);
    expect(await sharp(logo!.png).metadata()).toMatchObject({ format: 'png', width: 512, height: 512 });
  });

  it('centres a wordmark on its own background colour, inside the circle', async () => {
    const logo = await prepareLogo(await image(600, 150, RED, 'jpeg'));
    expect(logo?.wide).toBe(true);
    const { data, info } = await sharp(logo!.png).raw().toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 512, height: 512, channels: 3 });
    // The padding is the logo's red, not white
    expect(data[0]).toBeGreaterThan(150);
    expect(data[1]).toBeLessThan(80);
  });

  it('pads a see-through logo with white and flattens it', async () => {
    const logo = await prepareLogo(await image(300, 200, { r: 0, g: 0, b: 0, alpha: 0 }));
    expect(logo?.wide).toBe(false);
    const { data, info } = await sharp(logo!.png).raw().toBuffer({ resolveWithObject: true });
    expect(info.channels).toBe(3);
    expect([...data.subarray(0, 3)]).toEqual([255, 255, 255]);
  });

  it('refuses what is not a usable logo', async () => {
    expect(await prepareLogo(Buffer.from('<!doctype html><title>Not found</title>'))).toBeNull();
    expect(await prepareLogo(await image(16, 16, RED))).toBeNull();
    expect(await prepareLogo(await image(1400, 120, RED))).toBeNull();
    expect(await prepareLogo((await image(400, 400, RED)).subarray(0, 60))).toBeNull();
    expect(await prepareLogo(await image(3000, 3000, RED))).toBeNull();
  });
});
