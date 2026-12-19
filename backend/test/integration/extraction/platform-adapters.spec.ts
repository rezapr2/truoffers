import * as cheerio from 'cheerio';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import path from 'node:path';
import type { LoadedPage, WebsiteContext } from '../../../src/scraper/extraction/adapter.types';
import { FeedMeAdapter } from '../../../src/scraper/extraction/adapters/feedme.adapter';
import { FoodhubAdapter } from '../../../src/scraper/extraction/adapters/foodhub.adapter';
import { Grub24Adapter } from '../../../src/scraper/extraction/adapters/grub24.adapter';
import { JsonLdAdapter } from '../../../src/scraper/extraction/adapters/jsonld.adapter';
import { MealzoAdapter } from '../../../src/scraper/extraction/adapters/mealzo.adapter';
import { mergeBusinesses } from '../../../src/scraper/extraction/adapters/builtin-adapter';
import { OrderNestAdapter } from '../../../src/scraper/extraction/adapters/ordernest.adapter';
import { OrderYoyoAdapter } from '../../../src/scraper/extraction/adapters/orderyoyo.adapter';
import { validateExtractedOffer } from '../../../src/scraper/extraction/validate-offer';
import { category, FOODHUB_DISCOUNT, foodhubMenuResponse, foodhubStoreResponse, item } from '../../helpers/foodhub-app';

const SITES = path.join(__dirname, '..', '..', 'fixtures', 'sites');
const checkedAt = new Date('2026-09-18T12:00:00Z');

function pageOf(host: string, pathname = '/'): LoadedPage {
  const file = pathname === '/' ? 'index.html' : `${pathname.slice(1)}.html`;
  const html = readFileSync(path.join(SITES, host, file), 'utf8');
  const url = `https://${host}${pathname}`;
  const $ = cheerio.load(html);
  return { url, finalUrl: url, status: 200, title: $('title').text(), html, $, nofollow: false, fetchedAt: checkedAt };
}

function pageFrom(html: string, url = 'https://elsewhere.test/'): LoadedPage {
  const $ = cheerio.load(html);
  return { url, finalUrl: url, status: 200, title: $('title').text(), html, $, nofollow: false, fetchedAt: checkedAt };
}

function contextFor(page: LoadedPage): WebsiteContext {
  return {
    site: { id: 'site', domain: new URL(page.url).hostname, homepageUrl: page.url },
    runId: 'run',
    checkedAt,
    signal: new AbortController().signal,
    loadPage: async () => page,
    log: () => undefined,
  } as WebsiteContext;
}

describe('ordering platform adapters (spec §2.3/§5)', () => {
  describe('Foodhub', () => {
    const page = pageOf('fh-sultan.test');
    const adapter = new FoodhubAdapter();

    it('recognises a Foodhub page, and only a Foodhub page', async () => {
      expect((await adapter.canHandle(contextFor(page))).canHandle).toBe(true);
      expect((await adapter.canHandle(contextFor(pageOf('g24-caspian.test')))).canHandle).toBe(false);
      expect((await adapter.canHandle(contextFor(pageOf('pizza-palace.test')))).canHandle).toBe(false);
    });

    it('reads the discounts the website shows from the page data, with verbatim evidence', () => {
      const { offers } = adapter.extractFromPage(page, ['home'], { checkedAt });
      // The zero-value discount is not an offer, and the website leaves out cash discounts and app-only ones.
      expect(offers.map((o) => o.offer.title)).toEqual([
        '10% off delivery orders over £20',
        '35% off collection orders over £20',
        'Free gift on orders over £30',
        '£5 off orders over £25',
      ]);
      const [ten, thirtyFive, gift, five] = offers.map((o) => o.offer);
      expect(ten).toMatchObject({ discountPercentage: 10, minimumOrder: 20, terms: 'Up to £25 off', adapterId: 'provider-foodhub' });
      expect(thirtyFive).toMatchObject({ discountPercentage: 35, endDate: '2031-03-31' });
      expect(thirtyFive.evidence.discountPercentage.method).toBe('provider:provider-foodhub@1.3.1:discountPercentage');
      expect(thirtyFive.evidence.discountPercentage.text).toContain('"value":35');
      expect(thirtyFive.sources[0].excerpt).toContain('"min_order":"20.00"');
      // "Get a Free Gift": Foodhub's ITEM discount, an item of the customer's choice over a minimum spend.
      expect(gift).toMatchObject({ offerType: 'free_item', freeItem: 'Gift', minimumOrder: 30 });
      expect(gift.evidence.freeItem.text).toContain('"type":"ITEM"');
      expect(five).toMatchObject({ offerType: 'fixed_discount', discountAmount: 5, minimumOrder: 25 });
      for (const offer of offers) expect(validateExtractedOffer(offer.offer, checkedAt).valid).toBe(true);
    });

    it('reads collection or delivery from each discount’s service type, as the website’s offer details word it', () => {
      const { offers } = adapter.extractFromPage(page, ['home'], { checkedAt });
      const byTitle = Object.fromEntries(offers.map((o) => [o.offer.title, o]));
      // 1: "Valid on Delivery orders only"; 2: "Valid on Pickup orders only"; 3: "Valid on Delivery & Pickup".
      expect(byTitle['10% off delivery orders over £20'].offer).toMatchObject({ collectionEligible: false, deliveryEligible: true });
      expect(byTitle['35% off collection orders over £20'].offer).toMatchObject({ collectionEligible: true, deliveryEligible: false });
      expect(byTitle['Free gift on orders over £30'].offer).toMatchObject({ collectionEligible: true, deliveryEligible: true });
      expect(byTitle['10% off delivery orders over £20'].offer.evidence.deliveryEligible.text).toContain('"service_type":1');
      for (const { flags } of offers) expect(flags).toEqual([]);
    });

    it('reads the takeaway’s details from the store’s record, as the website shows them', () => {
      const { businesses } = adapter.extractFromPage(page, ['home'], { checkedAt });
      expect(businesses).toHaveLength(1);
      expect(businesses[0]).toMatchObject({
        branchPath: '/',
        name: 'Sultan Grill',
        telephone: '+441214960999',
        // The town field held "rubery,birmingham"; its parts become the address's own lines.
        address: '1 Fixture Road, Rubery, Birmingham',
        postcode: 'B45 9ZZ',
        town: 'Rubery',
        website: 'https://fh-sultan.test/',
        // The website's Pickup hours, with Foodhub's day prefixes dropped and a session past midnight kept.
        openingHours: {
          monday: '16:00–23:00',
          tuesday: '16:00–23:00',
          wednesday: '16:00–23:00',
          thursday: '16:00–23:00',
          friday: '12:00–14:00, 16:00–01:30',
          saturday: '12:00–14:00, 16:00–01:30',
          sunday: '16:00–23:00',
        },
      });
      expect(businesses[0].evidence.openingHours.method).toBe('provider:provider-foodhub@1.3.1:openingHours');
      expect(businesses[0].evidence.address.text).toContain('"street":"Fixture Road"');
    });

    it('tells a render which data to wait for: the store, not the menu or other requests', () => {
      const expects = adapter.renderExpects!;
      expect(expects.test('/api/consumer/store')).toBe(true);
      expect(expects.test('/api/consumer/store/9002/menu/foodhub/friday.json')).toBe(false);
      expect(expects.test('/api/consumer/offer/banner')).toBe(false);
      expect(new Grub24Adapter().renderExpects).toBeUndefined();
    });

    it('reads the discounts whatever the store’s offer_status says', () => {
      // A live Foodhub site showed its discount to visitors while its data said INACTIVE.
      const { offers } = adapter.extractFromPage(pageOf('fh-app.test'), ['home'], { checkedAt });
      expect(offers.map((o) => o.offer.title)).toEqual(['10% off orders over £15']);
    });

    describe('from what the app loaded while the page was rendered', () => {
      // The page's own data is empty, as a Foodhub site's sometimes is; the app fetched the store and menu itself.
      function renderedPage(dataResponses: LoadedPage['dataResponses']): LoadedPage {
        const empty = Buffer.from(JSON.stringify({ initConfig: '{}', store: {} })).toString('base64');
        const html = `<html><head><link rel="preconnect" href="https://assets.foodhub.com"></head><body><input type="hidden" id="prerender-data" value="${empty}"></body></html>`;
        const url = 'https://fh-app.test/';
        return { url, finalUrl: url, status: 200, html, $: cheerio.load(html), nofollow: false, fetchedAt: checkedAt, dataResponses };
      }
      const store = { url: 'https://fh-app.test/api/consumer/store', json: foodhubStoreResponse() };
      const menu = { url: 'https://fh-app.test/api/consumer/store/9002/menu/foodhub/friday.json', json: foodhubMenuResponse() };

      it('reads the store’s discounts, once each, including one the page’s own data left out', () => {
        const gift = { ...FOODHUB_DISCOUNT, value: 0, type: 'ITEM', min_order: '34.00' };
        const again = {
          url: 'https://fh-app.test/api/consumer/store/9002/advanced_discounts',
          json: { advanced_discounts: [FOODHUB_DISCOUNT, { ...FOODHUB_DISCOUNT, value: 20, menu_item_id: 777, days: '1,7' }, gift] },
        };
        const { offers } = adapter.extractFromPage(renderedPage([store, again]), ['home'], { checkedAt });
        expect(offers.slice(0, 3).map((o) => o.offer.title)).toEqual(['10% off orders over £15', '20% off orders over £15', 'Free gift on orders over £34']);
        expect(offers[0].offer).toMatchObject({ discountPercentage: 10, minimumOrder: 15, terms: 'Up to £20 off' });
        expect(offers[0].offer.evidence.discountPercentage.text).toContain('"value":10');
        // A discount tied to a menu item it doesn't name, or on some days only, waits for the reviewer: Foodhub's
        // own code numbers the days two different ways.
        expect(offers[1].flags).toEqual(['weekdays_unconfirmed', 'single_item_unconfirmed']);
      });

      it('reads the takeaway’s details from the store the app loaded when the page’s own data is empty', () => {
        const { businesses } = adapter.extractFromPage(renderedPage([store]), ['home'], { checkedAt });
        expect(businesses).toEqual([
          expect.objectContaining({
            name: 'Marco Pizza',
            telephone: '+441214960888',
            address: '2 Fixture Road, Northfield',
            postcode: 'B31 9ZZ',
            town: 'Birmingham',
            openingHours: expect.objectContaining({ monday: '16:00–23:00', sunday: '16:00–23:00' }),
          }),
        ]);
      });

      it('reads nothing from the page’s text once it has the store’s record: the text only restates that data', () => {
        // A rendered offers page with an offer's details opened, and the footer's lines run together.
        const empty = Buffer.from(JSON.stringify({ initConfig: '{}', store: {} })).toString('base64');
        const html =
          `<html><body><input type="hidden" id="prerender-data" value="${empty}"><h2>All offers</h2><div>Get 20% OFF</div><div>Valid on Pickup orders only</div>` +
          `<div>Up to £25 savings</div><footer>Marco Pizza2 Fixture Road, NorthfieldDetailsAbout Marco Pizza Offers B31 9ZZ</footer></body></html>`;
        const url = 'https://fh-app.test/offers';
        const page: LoadedPage = { url, finalUrl: url, status: 200, html, $: cheerio.load(html), nofollow: false, fetchedAt: checkedAt, dataResponses: [store] };
        const { offers, businesses } = adapter.extractFromPage(page, ['offers'], { checkedAt });
        expect(offers.map((o) => o.offer.title)).toEqual(['10% off orders over £15']);
        expect(businesses).toHaveLength(1);
        expect(businesses[0].address).toBe('2 Fixture Road, Northfield');
      });

      it('does not report the store’s discount a second time when the page’s structured data restates it', () => {
        const ld = JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'Restaurant',
          name: 'Marco Pizza',
          makesOffer: [
            { '@type': 'Offer', name: 'Get 10% Off', description: 'Order online today' },
            { '@type': 'Offer', name: '15% off orders over £40', description: 'Weekends only' },
          ],
        });
        const html = `<html><head><link rel="preconnect" href="https://assets.foodhub.com/"><script type="application/ld+json">${ld}</script></head><body></body></html>`;
        const url = 'https://fh-app.test/';
        const page: LoadedPage = { url, finalUrl: url, status: 200, html, $: cheerio.load(html), nofollow: false, fetchedAt: checkedAt, dataResponses: [store] };
        const titles = adapter.extractFromPage(page, ['home'], { checkedAt }).offers.map((o) => o.offer.title);
        // The store's 10% is reported once; a different percentage the page mentions still is.
        expect(titles).toEqual(['10% off orders over £15', '15% off orders over £40']);
      });

      it('reads the deals in the menu’s offer categories, with the order types and days the menu states', () => {
        const { offers } = adapter.extractFromPage(renderedPage([store, menu]), ['home'], { checkedAt });
        const byTitle = Object.fromEntries(offers.map((o) => [o.offer.title, o.offer]));
        // Ordinary dishes, items not shown online and hidden categories are not offers.
        expect(Object.keys(byTitle).sort()).toEqual([
          '10" Double Saver: Any 2 X 10" Pizzas',
          '10% off orders over £15',
          '30% OFF Munch Box',
          'Buy 1 & Get 50% OFF on 2nd',
          'Buy 1 Get 1 FREE',
          'Exclusive Deal: 8" Pizza With Fries And Drink',
          'Meal Deal 1: Any 10" Pizza, Fries & Can of Drink',
          'Offer 1: Any 8" pizza',
          'Weekday Saver: Any 12" Pizza',
        ]);
        // In a category named in the singular, an item that is a deal itself counts; a plain chocolate pizza doesn't.
        expect(byTitle['Exclusive Deal: 8" Pizza With Fries And Drink']).toMatchObject({ offerType: 'meal_deal', promotionalPrice: 6.49 });
        // A category named as a discount is one offer, on the items it lists that can be ordered.
        expect(byTitle['30% OFF Munch Box']).toMatchObject({ offerType: 'percentage_discount', discountPercentage: 30, applicableProducts: ['Classic Munch Box', 'Spicy Munch Box'] });
        // Items the menu marks BOGOF or BOGOH, as the website's offers list shows them: one offer each, "on select items".
        expect(byTitle['Buy 1 Get 1 FREE']).toMatchObject({ offerType: 'buy_one_get_one_free', applicableProducts: ['12" Pepperoni', '12" Hawaiian'] });
        expect(byTitle['Buy 1 Get 1 FREE'].collectionEligible).toBeUndefined();
        expect(byTitle['Buy 1 & Get 50% OFF on 2nd']).toMatchObject({ offerType: 'multi_buy', applicableProducts: ['10" Veggie'] });
        // Half price on the second item is not 50% off the order.
        expect(byTitle['Buy 1 & Get 50% OFF on 2nd'].discountPercentage).toBeUndefined();
        expect(byTitle['10" Double Saver: Any 2 X 10" Pizzas']).toMatchObject({ offerType: 'multi_buy', promotionalPrice: 15.99 });
        expect(byTitle['Meal Deal 1: Any 10" Pizza, Fries & Can of Drink']).toMatchObject({ offerType: 'meal_deal', promotionalPrice: 11.99 });
        expect(byTitle['Offer 1: Any 8" pizza']).toMatchObject({ promotionalPrice: 4.99, collectionEligible: true, deliveryEligible: false });
        expect(byTitle['Weekday Saver: Any 12" Pizza'].eligibleWeekdays).toEqual(['mon', 'tue', 'wed', 'thu', 'fri']);
        const deal = byTitle['Meal Deal 1: Any 10" Pizza, Fries & Can of Drink'];
        expect(deal.evidence.promotionalPrice.method).toBe('provider:provider-foodhub@1.3.1:promotionalPrice');
        expect(deal.sources[0].excerpt).toContain('"price":"11.99"');
        for (const { offer } of offers) expect(validateExtractedOffer(offer, checkedAt).valid).toBe(true);
      });

      it('reads an "Offers" category of Buy 1 Get 1 and "30% off" dishes as two offers, not a deal per dish', () => {
        // Shaped like a live Foodhub menu, whose website lists "Get 10% OFF" and "Buy 1 Get 1 FREE".
        const offersMenu = foodhubMenuResponse([
          category(1, 'Offers', [
            item(11, 'Zinger Burger', 'Southern fried style chicken fillet', '13.25', { offer: 'BOGOF' }),
            item(12, 'Mango Milkshake', 'Creamy mango milkshake', '6.95', { offer: 'BOGOF' }),
            item(13, 'Chicken Parmesan', '30% off. Breaded chicken fillet topped with tomato sauce', '13.48'),
            item(14, 'Chicken Chilli Dry', '30% off.', '10.85', { delivery: 0 }),
            item(15, 'Old Pasta', '30% off.', '9.99', { show_online: 0 }),
          ]),
          category(2, 'Burgers', [item(21, 'Zinger Burger', 'Southern fried style chicken fillet', '13.25', { offer: 'BOGOF' })]),
          category(3, 'Mains', [item(31, 'Chicken Biryani', 'Served with raita', '12.50')]),
        ]);
        const { offers } = adapter.extractFromPage(renderedPage([store, { ...menu, json: offersMenu }]), ['offers'], { checkedAt });
        expect(offers.map((o) => o.offer.title)).toEqual(['10% off orders over £15', 'Buy 1 Get 1 FREE', '30% off select items']);
        expect(offers[1].offer).toMatchObject({ offerType: 'buy_one_get_one_free', applicableProducts: ['Zinger Burger', 'Mango Milkshake'] });
        expect(offers[2].offer).toMatchObject({ offerType: 'percentage_discount', discountPercentage: 30, applicableProducts: ['Chicken Parmesan', 'Chicken Chilli Dry'] });
        expect(offers[2].offer.minimumOrder).toBeUndefined();
        expect(offers[2].offer.evidence.discountPercentage.text).toContain('30% off. Breaded chicken');
        for (const { offer } of offers) expect(validateExtractedOffer(offer, checkedAt).valid).toBe(true);
      });

      it('reads the "Buy 1 Get 1 FREE" the app tags a dish with in structured data as the menu offer, not another', () => {
        // A rendered Foodhub page carries a Product whose offer is described "Buy 1 Get 1 FREE", for one of the dishes
        // the menu marks BOGOF.
        const ld = JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          itemListElement: [
            {
              '@type': 'ListItem',
              position: 1,
              item: {
                '@type': 'Product',
                name: 'Zinger Burger',
                offers: { '@type': 'Offer', description: 'Buy 1 Get 1 FREE', price: '13.25', priceCurrency: 'GBP' },
                url: 'https://fh-app.test/order-now/burgers/burgers/zinger-burger/164018504',
              },
            },
          ],
        });
        const empty = Buffer.from(JSON.stringify({ initConfig: '{}', store: {} })).toString('base64');
        const html = `<html><head><link rel="preconnect" href="https://assets.foodhub.com"><script type="application/ld+json">${ld}</script></head><body><input type="hidden" id="prerender-data" value="${empty}"></body></html>`;
        const page = (dataResponses: LoadedPage['dataResponses']): LoadedPage => ({ ...renderedPage(dataResponses), html, $: cheerio.load(html) });
        const bogofMenu = { ...menu, json: foodhubMenuResponse([category(1, 'Burgers', [item(11, 'Zinger Burger', 'Southern fried style chicken fillet', '13.25', { offer: 'BOGOF' })])]) };

        const { offers } = adapter.extractFromPage(page([store, bogofMenu]), ['offers'], { checkedAt });
        expect(offers.map((o) => o.offer.title)).toEqual(['10% off orders over £15', 'Buy 1 Get 1 FREE']);
        expect(offers[1].offer.applicableProducts).toEqual(['Zinger Burger']);

        // Without the menu, the structured data is all there is to say so.
        const alone = adapter.extractFromPage(page([store]), ['offers'], { checkedAt }).offers;
        expect(alone.map((o) => o.offer.offerType)).toEqual(['percentage_discount', 'buy_one_get_one_free']);
      });

      it('ignores a menu that would expand past its size limit, and categories outside a menu response', () => {
        const bomb = { url: menu.url, json: { data: [deflateSync(Buffer.alloc(20 * 1024 * 1024, 32)).toString('base64')] } };
        const elsewhere = { url: 'https://fh-app.test/api/consumer/menu-preview', json: foodhubMenuResponse() };
        const stray = { url: 'https://fh-app.test/api/featured', json: JSON.parse(JSON.stringify(foodhubMenuResponse())) as unknown };
        expect(adapter.extractFromPage(renderedPage([bomb, elsewhere, stray]), ['home'], { checkedAt }).offers).toEqual([]);
      });
    });
  });

  describe('Grub24', () => {
    const page = pageOf('g24-caspian.test');
    const adapter = new Grub24Adapter();

    it('recognises a Grub24 page', async () => {
      expect((await adapter.canHandle(contextFor(page))).canHandle).toBe(true);
      expect((await adapter.canHandle(contextFor(pageOf('fh-sultan.test')))).canHandle).toBe(false);
    });

    it('reads the offers list and the deals in offer categories from the streamed page data', () => {
      const { offers, businesses } = adapter.extractFromPage(page, ['home'], { checkedAt });
      expect(businesses[0]).toMatchObject({ name: 'Caspian Slice', postcode: 'B17 9ZZ' });
      const byTitle = Object.fromEntries(offers.map((o) => [o.offer.title, o.offer]));
      expect(Object.keys(byTitle).sort()).toEqual(
        ['15% Off over £20.00 if delivery', 'Any Small 8" Pizza', 'Buy One 16inch Pizza Get One 8inch For Free', 'Family Special - 12"'].sort(),
      );
      // An ordinary menu item is never an offer.
      expect(byTitle.Margherita).toBeUndefined();

      expect(byTitle['15% Off over £20.00 if delivery']).toMatchObject({
        offerType: 'percentage_discount',
        discountPercentage: 15,
        minimumOrder: 20,
        deliveryEligible: true,
        collectionEligible: false,
        endDate: '2029-09-25',
      });
      expect(byTitle['Buy One 16inch Pizza Get One 8inch For Free'].offerType).toBe('buy_one_get_one_free');
      expect(byTitle['Family Special - 12"']).toMatchObject({ offerType: 'meal_deal', promotionalPrice: 39.99 });
      expect(byTitle['Any Small 8" Pizza']).toMatchObject({ promotionalPrice: 5.99, collectionEligible: true, deliveryEligible: false });

      const special = byTitle['Buy One 16inch Pizza Get One 8inch For Free'];
      expect(special.evidence.title.method).toBe('provider:provider-grub24@1.0.0:title');
      expect(special.evidence.title.text).toContain('"item_name":"Buy One 16inch Pizza Get One 8inch For Free"');
      for (const offer of offers) expect(validateExtractedOffer(offer.offer, checkedAt).valid).toBe(true);
    });
  });

  describe('FeedMeOnline', () => {
    const MENU = '/takeaways/Birmingham/B19/bay-leaf-pizza/menu';
    const home = pageOf('fm-bayleaf.test');
    const menu = pageOf('fm-bayleaf.test', MENU);
    const adapter = new FeedMeAdapter();
    const titles = (page: LoadedPage) => adapter.extractFromPage(page, ['menu'], { checkedAt }).offers.map((o) => o.offer.title);

    it('recognises a FeedMeOnline homepage and menu page, by the platform’s assets and its own markup together', async () => {
      expect((await adapter.canHandle(contextFor(home))).canHandle).toBe(true);
      expect(adapter.priority).toBe(new OrderNestAdapter().priority);
      // The homepage's logo is in the platform's S3 bucket, read path-style.
      expect(FeedMeAdapter.recognises(home)).toEqual(['assets from images.feedmeonline.co.uk', 'FeedMeOnline offers or menu markup']);
      expect(FeedMeAdapter.recognises(menu)).toHaveLength(2);
      for (const host of ['fh-sultan.test', 'g24-caspian.test', 'pizza-palace.test']) {
        expect((await adapter.canHandle(contextFor(pageOf(host)))).canHandle).toBe(false);
      }
      // An independent takeaway that links to FeedMeOnline, or shows one of its images, is not a FeedMeOnline site.
      const linksOnly = pageFrom('<html><body><a href="https://www.feedmeonline.co.uk/takeaways/Birmingham/B19/bay-leaf-pizza/menu">Order on FeedMeOnline</a></body></html>');
      const imageOnly = pageFrom('<html><body><img src="https://images.feedmeonline.co.uk/logos/1.png"><p>Spend over £20, get 10% off</p></body></html>');
      expect(FeedMeAdapter.recognises(linksOnly)).toEqual([]);
      expect(FeedMeAdapter.recognises(imageOnly)).toEqual([]);
      // A homepage whose only FeedMeOnline markup is the link to its own menu page still is.
      const homeWithoutRibbon = pageFrom(
        '<html><body><img src="https://s3.eu-west-1.amazonaws.com/images.feedmeonline.co.uk/logos/1.png"><a href="/takeaways/Leeds/LS1/x/menu">Menu</a></body></html>',
      );
      expect(FeedMeAdapter.recognises(homeWithoutRibbon)).toEqual(['assets from images.feedmeonline.co.uk', 'links to its FeedMeOnline menu page']);
    });

    it('reads the offers ribbon with its minimum spend and order types, and nothing from the rest of the page', () => {
      const { offers } = adapter.extractFromPage(home, ['home'], { checkedAt });
      // The testimonials' "free drink" and "half price" are not offers.
      expect(offers.map((o) => o.offer.title)).toEqual(['Spend over £30, get 25% off', '15% off delivery orders']);
      const [spend, delivery] = offers.map((o) => o.offer);
      expect(spend).toMatchObject({ offerType: 'percentage_discount', discountPercentage: 25, minimumOrder: 30, collectionEligible: true, deliveryEligible: true, adapterId: 'provider-feedme' });
      expect(spend.terms).toContain('excludes Collection Offers');
      // The minimum spend can be stated only beside the title.
      expect(delivery).toMatchObject({ discountPercentage: 15, minimumOrder: 20, collectionEligible: false, deliveryEligible: true });
      expect(spend.evidence.collectionEligible).toMatchObject({ method: 'provider:provider-feedme@1.0.0:collectionEligible', text: expect.stringContaining('COLLECTION + DELIVERY') });
      for (const { offer } of offers) expect(validateExtractedOffer(offer, checkedAt).valid).toBe(true);
    });

    it('reads the takeaway’s details from the homepage, with its opening hours past midnight', () => {
      const [business] = adapter.extractFromPage(home, ['home'], { checkedAt }).businesses;
      expect(business).toMatchObject({
        name: 'Bay Leaf Pizza',
        address: '12 Fixture Road, Birmingham',
        postcode: 'B19 9ZZ',
        town: 'Birmingham',
        telephone: '+441214960123',
        openingHours: { monday: '12:00–01:00', friday: '12:00–03:00', sunday: 'Closed' },
      });
      // The opening hours, not the delivery hours beside them.
      expect(business.openingHours?.tuesday).toBe('12:00–01:00');
      expect(business.evidence.name.method).toBe('provider:provider-feedme@1.0.0:name');
    });

    it('reads the menu page’s shop header, ribbon and the deals in its offer categories', () => {
      const { offers, businesses } = adapter.extractFromPage(menu, ['menu'], { checkedAt });
      // The badge beside the name isn't part of the address.
      expect(businesses[0]).toMatchObject({ name: 'Bay Leaf Pizza', address: '12 Fixture Road, Birmingham', postcode: 'B19 9ZZ' });
      const byTitle = Object.fromEntries(offers.map((o) => [o.offer.title, o.offer]));
      // The badge sums up the ribbon; ordinary dishes, unavailable items and a deal with only a "from" price are not offers.
      expect(Object.keys(byTitle)).toEqual([
        'Spend over £30, get 25% off',
        '15% off delivery orders',
        'Buy 1 Get 1 Free: Buy any extra large pizza get a regular pizza free',
        'Small Double Pizza Offer: Buy any 2 small pizzas',
        'Meal Deal For 2: Any 2 regular pizzas, 2 fries and 2 cans of drink',
        '2x Large Pizzas',
        '7" Pizza',
        'Late Night Kebab Deal: Large donner kebab, chips and a can of drink',
      ]);
      expect(byTitle['Buy 1 Get 1 Free: Buy any extra large pizza get a regular pizza free'].offerType).toBe('buy_one_get_one_free');
      expect(byTitle['Small Double Pizza Offer: Buy any 2 small pizzas']).toMatchObject({ offerType: 'multi_buy', promotionalPrice: 8.99 });
      expect(byTitle['Meal Deal For 2: Any 2 regular pizzas, 2 fries and 2 cans of drink']).toMatchObject({ offerType: 'meal_deal', promotionalPrice: 15.99 });
      // A collection-only category, and an item tagged for delivery only.
      expect(byTitle['2x Large Pizzas']).toMatchObject({ offerType: 'multi_buy', promotionalPrice: 16.99, collectionEligible: true, deliveryEligible: false });
      expect(byTitle['7" Pizza']).toMatchObject({ promotionalPrice: 3.49, collectionEligible: true, deliveryEligible: false });
      expect(byTitle['Late Night Kebab Deal: Large donner kebab, chips and a can of drink']).toMatchObject({ collectionEligible: false, deliveryEligible: true });
      const deal = byTitle['Meal Deal For 2: Any 2 regular pizzas, 2 fries and 2 cans of drink'];
      expect(deal.evidence.promotionalPrice).toMatchObject({ method: 'provider:provider-feedme@1.0.0:promotionalPrice', text: 'Meal Deals · Meal Deal For 2 · Any 2 regular pizzas, 2 fries and 2 cans of drink · £15.99' });
      for (const { offer } of offers) expect(validateExtractedOffer(offer, checkedAt).valid).toBe(true);
    });

    it('reads the discount badge when there is no ribbon, and leaves its conditions to the reviewer', () => {
      const html = menu.$.html();
      const $ = cheerio.load(html);
      $('.offers-ribbon').remove();
      const bare: LoadedPage = { ...menu, html: $.html(), $ };
      const { offers } = adapter.extractFromPage(bare, ['menu'], { checkedAt });
      expect(offers[0].offer).toMatchObject({ title: 'Save Up to 25%', offerType: 'percentage_discount', discountPercentage: 25 });
      expect(offers[0].flags).toEqual(expect.arrayContaining(['conditions_unconfirmed', 'variable_discount']));
      expect(titles(bare)).not.toContain('Spend over £30, get 25% off');
    });

    it('leaves the platform’s directory, which every FeedMeOnline site serves, out of the sitemap’s pages', () => {
      for (const pathname of ['/takeaways/Leeds//other-place/menu', '/takeaways/Birmingham/B19/bay-leaf-pizza/menu', '/search/B19', '/search/']) {
        expect(adapter.acceptsSitemapPage(new URL(`https://fm-bayleaf.test${pathname}`))).toBe(false);
      }
      expect(adapter.acceptsSitemapPage(new URL('https://fm-bayleaf.test/pages/special-offers'))).toBe(true);
      // Other adapters take every page a sitemap lists.
      expect(new Grub24Adapter().acceptsSitemapPage(new URL('https://g24-caspian.test/takeaways/x'))).toBe(true);
    });
  });

  describe('Mealzo', () => {
    const home = pageOf('mz-saltoven.test');
    const deals = pageOf('mz-saltoven.test', '/Deals');
    const menu = pageOf('mz-saltoven.test', '/Menu');
    const contact = pageOf('mz-saltoven.test', '/ContactUs');
    const adapter = new MealzoAdapter();

    it('recognises a Mealzo site by the platform’s signature and its own markup together', async () => {
      expect((await adapter.canHandle(contextFor(home))).canHandle).toBe(true);
      expect(adapter.priority).toBe(new OrderNestAdapter().priority);
      expect(MealzoAdapter.recognises(home)).toEqual(['footer "Powered by Mealzo"', 'assets from images.mealzo.co.uk', 'Mealzo page markup']);
      for (const host of ['fh-sultan.test', 'g24-caspian.test', 'fm-bayleaf.test', 'pizza-palace.test']) {
        expect((await adapter.canHandle(contextFor(pageOf(host)))).canHandle).toBe(false);
      }
      // An independent takeaway that links to its page on Mealzo's marketplace is not a Mealzo site.
      const linksOnly = pageFrom('<html><body><img src="/SiteContent/front.jpg"><a href="https://mealzo.co.uk/x/menu">Order on Mealzo</a><footer>© X</footer></body></html>');
      expect(MealzoAdapter.recognises(linksOnly)).toEqual([]);
      expect(MealzoAdapter.recognises(pageFrom('<html><body><footer>© X 2026 Powered by Mealzo</footer></body></html>'))).toEqual([]);
    });

    it('reads the menu once, however the homepage links to it', async () => {
      const { pages, offsite } = await adapter.discover(contextFor(home));
      expect(pages.map((p) => new URL(p.url).pathname)).toEqual(['/', '/Deals', '/Menu', '/ContactUs']);
      expect(offsite.map((u) => u.hostname)).toContain('mealzo.co.uk');
    });

    it('reads a card for each deal on the Deals page, with the conditions the takeaway wrote', () => {
      const { offers } = adapter.extractFromPage(deals, ['offers'], { checkedAt });
      // A heading with no "View Deal" button is not a deal.
      expect(offers.map((o) => o.offer.title)).toEqual(['10% Discount On Online Orders', 'Weekend Special: Get £5 off collection orders over £30']);
      const [discount, weekend] = offers;
      expect(discount.offer).toMatchObject({ offerType: 'percentage_discount', discountPercentage: 10, terms: 'T&Cs Apply', adapterId: 'provider-mealzo' });
      expect(discount.flags).toEqual([]);
      expect(discount.offer.evidence.discountPercentage).toMatchObject({
        method: 'provider:provider-mealzo@1.0.0:discountPercentage',
        text: '10% Discount · On Online Orders · T&Cs Apply.',
      });
      expect(weekend.offer).toMatchObject({
        offerType: 'collection_discount',
        discountAmount: 5,
        minimumOrder: 30,
        eligibleWeekdays: ['sat', 'sun'],
        collectionEligible: true,
        deliveryEligible: false,
      });
      for (const { offer } of offers) expect(validateExtractedOffer(offer, checkedAt).valid).toBe(true);
    });

    it('flags the discounts banners announce without conditions, and reads no offer from the other banners', () => {
      const { offers } = adapter.extractFromPage(home, ['home'], { checkedAt });
      expect(offers.map((o) => [o.offer.title, o.flags])).toEqual([['10% OFF ONLINE ORDERS', ['conditions_unconfirmed']]]);
    });

    it('reads the deals in the menu’s offer categories and the notice above it, not reviews, popular items or ordinary dishes', () => {
      const { offers } = adapter.extractFromPage(menu, ['menu'], { checkedAt });
      const byTitle = Object.fromEntries(offers.map((o) => [o.offer.title, o.offer]));
      // A dish in several sizes has no one price to state, and "Family Feast Pizza" is an ordinary pizza.
      expect(Object.keys(byTitle)).toEqual([
        'Exclusive 10% Discount on All Online Orders!',
        '9" Pizza Meal: Any Classic 9" Pizza With Fries & Drink',
        'Any 2 Special Pizzas',
        'Buy 1 Get 1 Free: On any 12" pizza',
      ]);
      expect(byTitle['9" Pizza Meal: Any Classic 9" Pizza With Fries & Drink']).toMatchObject({ offerType: 'meal_deal', promotionalPrice: 8.99 });
      expect(byTitle['Any 2 Special Pizzas']).toMatchObject({ offerType: 'multi_buy', promotionalPrice: 31.99 });
      // The category's own description carries its conditions.
      expect(byTitle['Buy 1 Get 1 Free: On any 12" pizza']).toMatchObject({
        offerType: 'buy_one_get_one_free',
        eligibleWeekdays: ['mon', 'tue', 'wed', 'thu'],
        collectionEligible: true,
        deliveryEligible: false,
      });
      for (const { offer } of offers) expect(validateExtractedOffer(offer, checkedAt).valid).toBe(true);
    });

    it('reads the takeaway’s name from the footer and its address and phone from the Contact page', () => {
      const businesses = mergeBusinesses([home, contact].flatMap((page) => adapter.extractFromPage(page, ['business'], { checkedAt }).businesses));
      expect(businesses).toHaveLength(1);
      // Not the search-engine title, the manager's mobile, or the payment company's phone.
      expect(businesses[0]).toMatchObject({
        name: 'Salt Oven Pizza Sparkhill',
        address: '14 Fixture Road, Birmingham',
        postcode: 'B11 9ZZ',
        town: 'Birmingham',
        telephone: '+441214960345',
        openingHours: { monday: '13:00–01:00', sunday: '13:00–01:00' },
      });
      expect(businesses[0].evidence.telephone.method).toBe('provider:provider-mealzo@1.0.0:telephone');
    });

    it('never gives the payment company’s phone when the takeaway lists none', () => {
      const html = contact.html.replace('0121 496 0345', '');
      const [business] = adapter.extractFromPage(pageFrom(html, 'https://mz-saltoven.test/ContactUs'), ['business'], { checkedAt }).businesses;
      expect(business.postcode).toBe('B11 9ZZ');
      expect(business.telephone).toBeUndefined();
    });
  });

  describe('OrderYoyo', () => {
    const home = pageOf('oy-ember.test');
    const menu = pageOf('oy-ember.test', '/ember-grill');
    const adapter = new OrderYoyoAdapter();
    const menuWith = (from: string | RegExp, to: string) => {
      const html = menu.html.replace(from, to);
      expect(html).not.toBe(menu.html);
      return pageFrom(html, menu.url);
    };

    it('recognises an OrderYoyo site by the platform’s signature and its own page data together', async () => {
      expect((await adapter.canHandle(contextFor(home))).canHandle).toBe(true);
      expect(adapter.priority).toBe(new OrderNestAdapter().priority);
      expect(OrderYoyoAdapter.recognises(menu)).toEqual(['footer "OrderYOYO ©"', 'assets from oyyservices.com', 'OrderYoyo page data']);
      for (const host of ['fh-sultan.test', 'g24-caspian.test', 'fm-bayleaf.test', 'mz-saltoven.test', 'pizza-palace.test']) {
        expect((await adapter.canHandle(contextFor(pageOf(host)))).canHandle).toBe(false);
      }
      // Wording or a link alone, on an independent takeaway's website, is not an OrderYoyo site.
      const linksOnly = pageFrom('<html><body><a href="https://oy-ember.test/ember-grill">Order on OrderYOYO</a><footer>OrderYOYO © 2026</footer></body></html>');
      expect(OrderYoyoAdapter.recognises(linksOnly)).toEqual([]);
    });

    it('reads the menu page when the homepage has no menu, and only the homepage when it has', async () => {
      const paths = async (page: LoadedPage) => (await adapter.discover(contextFor(page))).pages.map((p) => [new URL(p.url).pathname, p.roles]);
      expect(await paths(home)).toEqual([['/', ['home']], ['/ember-grill', ['menu']]]);
      expect(await paths(menu)).toEqual([['/ember-grill', ['home']]]);
      expect(await paths({ ...home, nofollow: true })).toEqual([['/', ['home']]]);
      // Its data may name no menu page: then its links to one are followed, not those to the contact or cookie pages.
      const unnamed = pageFrom(home.html.replace('slug:"ember-grill"', 'slug:void 0'), home.url);
      expect(unnamed.html).not.toBe(home.html);
      expect(await paths(unnamed)).toEqual([['/', ['home']], ['/ember-grill', ['menu']]]);
    });

    it('reads every kind of offer the page data holds, with the data as evidence', () => {
      const { offers } = adapter.extractFromPage(menu, ['menu'], { checkedAt });
      const byTitle = Object.fromEntries(offers.map((o) => [o.offer.title, o.offer]));
      // Not "Download our app", an item priced by size only, an ordinary "Family Feast Pizza", or the free sides at £0.
      expect(Object.keys(byTitle)).toEqual([
        '10% off your first order',
        'Collection orders get a free dip',
        'Free delivery on orders over £20',
        'Free product on orders over £30',
        '20% off Pizzas, Burgers',
        'Ember Feast One: 1 Large pizza, 1 regular fries, 1.5ltr drink',
        'Ember Feast Two: Any 2 large pizzas & free bottle of drink',
        'Buy 1 Get 1 Free: On any 12" pizza',
        'Wrap Meal: Any wrap with fries and a drink',
      ]);
      expect(byTitle['Free delivery on orders over £20']).toMatchObject({ offerType: 'free_delivery', minimumOrder: 20, collectionEligible: false, deliveryEligible: true });
      expect(byTitle['Free product on orders over £30']).toMatchObject({
        offerType: 'free_item',
        minimumOrder: 30,
        shortDescription: 'Choose from: Garlic Bread, Onion Rings.',
      });
      expect(byTitle['20% off Pizzas, Burgers']).toMatchObject({
        discountPercentage: 20,
        applicableProducts: ['Pizzas', 'Burgers'],
        collectionEligible: true,
        deliveryEligible: false,
      });
      expect(byTitle['20% off Pizzas, Burgers'].evidence.discountPercentage).toMatchObject({
        method: 'provider:provider-orderyoyo@1.0.0:discountPercentage',
        text: '{"title":"Pizzas","takeawayDiscount":20} · {"title":"Burgers","takeawayDiscount":20}',
      });
      // A deal at a price, though its wording says "free"; and one whose wording is the offer, at no stated price.
      expect(byTitle['Ember Feast Two: Any 2 large pizzas & free bottle of drink']).toMatchObject({ offerType: 'meal_deal', promotionalPrice: 21.5 });
      expect(byTitle['Buy 1 Get 1 Free: On any 12" pizza'].offerType).toBe('buy_one_get_one_free');
      expect(byTitle['Buy 1 Get 1 Free: On any 12" pizza'].promotionalPrice).toBeUndefined();
      expect(byTitle['Wrap Meal: Any wrap with fries and a drink']).toMatchObject({
        promotionalPrice: 6.99,
        eligibleWeekdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
        dailyStartTime: '12:00',
        dailyEndTime: '15:00',
      });
      for (const { offer } of offers) expect(validateExtractedOffer(offer, checkedAt).valid).toBe(true);
    });

    it('flags a message above the menu only when it states no minimum spend or order type', () => {
      const flags = (page: LoadedPage) => adapter.extractFromPage(page, ['menu'], { checkedAt }).offers.slice(0, 2).map((o) => [o.offer.title, o.flags]);
      expect(flags(menu)).toEqual([['10% off your first order', ['conditions_unconfirmed']], ['Collection orders get a free dip', []]]);
      expect(flags(menuWith(/10% off your first order(?= \S+")/u, 'Get 15% off when you spend £25'))[0]).toEqual(['Get 15% off when you spend £25', []]);
    });

    it('reads the takeaway’s details, and never the owner’s name the page data also holds', () => {
      const extraction = adapter.extractFromPage(menu, ['menu'], { checkedAt });
      expect(extraction.businesses).toHaveLength(1);
      expect(extraction.businesses[0]).toMatchObject({
        branchPath: '/',
        name: 'Ember Grill',
        address: '27 Fixture Lane, Birmingham, England',
        postcode: 'B21 9ZZ',
        town: 'Birmingham',
        telephone: '+441214960271',
        openingHours: { monday: '13:00–22:30', saturday: '12:30–23:00' },
      });
      expect(menu.html).toContain('Sam Fixture');
      expect(JSON.stringify(extraction)).not.toContain('Sam Fixture');
    });

    it('keeps the offers of a business with several takeaways to the one whose page they are on', async () => {
      const other = '{id:90211,name:"Ember Grill Walsall",address:"3 Fixture Street, Walsall, WS1 9ZZ",phone:"1922960271",slug:"ember-grill-walsall"}';
      const listed = (page: LoadedPage, list: string) => pageFrom(page.html.replace(list, `${list.slice(0, -1)},${other}]`), page.url);
      const branch = listed(menu, 'restaurants:$R[16]=[$R[18]]');
      const { offers, businesses } = adapter.extractFromPage(branch, ['menu', 'branch'], { checkedAt });
      expect(businesses.map((b) => [b.branchPath, b.name])).toEqual([['/ember-grill', 'Ember Grill']]);
      expect(new Set(offers.map((o) => o.branchPath))).toEqual(new Set(['/ember-grill']));

      const frontHtml = home.html.replace('familyId:4501}]', `familyId:4501},${other}]`);
      const front = pageFrom(frontHtml, home.url);
      expect((await adapter.discover(contextFor(front))).pages.map((p) => [new URL(p.url).pathname, p.roles])).toEqual([
        ['/', ['home']],
        ['/ember-grill', ['menu', 'branch']],
        ['/ember-grill-walsall', ['menu', 'branch']],
      ]);
      const onFront = adapter.extractFromPage(front, ['home'], { checkedAt });
      expect(onFront.offers).toEqual([]);
      expect(onFront.businesses.map((b) => [b.branchPath, b.town, b.postcode])).toEqual([
        ['/ember-grill', 'Birmingham', 'B21 9ZZ'],
        ['/ember-grill-walsall', 'Walsall', 'WS1 9ZZ'],
      ]);
    });

    it('still reads the page like any other website when its data can’t be read', () => {
      const page = menuWith('$_TSR.router=', '$_TSR.changed=');
      expect(OrderYoyoAdapter.recognises(page)).toEqual(['footer "OrderYOYO ©"', 'assets from oyyservices.com', 'OrderYoyo menu markup']);
      const { offers, businesses } = adapter.extractFromPage(page, ['menu'], { checkedAt });
      expect(offers.some((o) => o.offer.discountPercentage === 10)).toBe(true);
      expect(businesses[0]).toMatchObject({ postcode: 'B21 9ZZ', telephone: '+441214960271' });
    });
  });

  it('takes precedence over JSON-LD, like every provider adapter', async () => {
    for (const [Adapter, host] of [[FoodhubAdapter, 'fh-sultan.test'], [Grub24Adapter, 'g24-caspian.test']] as const) {
      const provider = new Adapter();
      expect(provider.priority).toBe(new OrderNestAdapter().priority);
      expect(provider.priority).toBeGreaterThan(new JsonLdAdapter().priority);
      // JSON-LD alone reads the business but none of the offers.
      expect(new JsonLdAdapter().extractFromPage(pageOf(host), ['home'], { checkedAt }).offers).toEqual([]);
    }
  });
});
