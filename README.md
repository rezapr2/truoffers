# TruOffers.co.uk

The UK takeaway offers search engine — customers search live offers by postcode; takeaways get
found without paying marketplace commission. Built from the July 2026 business plan & product
blueprint (MVP scope).

**What do you want to do?**

| | |
| --- | --- |
| Run it on my machine | [Run it locally](#run-it-locally) → [Demo logins](#demo-logins-password-for-all-password123) |
| Deploy it for the first time | [First deployment — do these in order](#first-deployment--do-these-in-order) |
| Ship an update | [Routine deploys](#routine-deploys-every-release-after-that) |
| Something's broken | [Troubleshooting](#troubleshooting) |
| Know which `.env` goes where | [Environment files](#environment-files) |
| See what's built vs not | [What's implemented](#whats-implemented-blueprint--code) · [Not yet built](#not-yet-built) |
| Import offers from takeaway websites | [Website import robot](#website-import-robot-truoffersbot) |
| Work on the Android app or turn on its push | [Android app](#android-app) |

## Stack

| Layer    | Tech                                                        |
| -------- | ----------------------------------------------------------- |
| Frontend | Next.js 16 (App Router, TypeScript, Tailwind 4)             |
| Backend  | NestJS 10 + Mongoose (JWT auth, role guards, class-validator) |
| Database | MongoDB (`truoffers` db, 2dsphere geo index for postcode search) |
| Queue    | Redis 7 + BullMQ (website import robot jobs; separate worker process) |

## Run it locally

MongoDB must be running on `localhost:27017` and Redis on `localhost:6379` (ServBay's MongoDB and
Redis work as-is). Docker is **not** needed for local development — it's only used for production.

```bash
# 1. Backend (port 4000)
cd backend
npm install
npm run seed              # wipes + seeds demo data (idempotent, dev only)
npm run migrate:scraper   # website import robot indexes + adapters (idempotent)
npm run migrate:mvp       # only for a database from before the MVP spec (idempotent; the seed doesn't need it)
npm run start:dev         # API at http://localhost:4000/api
npm run start:worker      # in a second terminal: the website import robot's worker
# Optional, a third terminal: the render worker, for JavaScript-only sites and ordering-platform menus.
# Needs Chromium once (npx playwright-core install --only-shell chromium), then turn rendering on in Settings.
npm run build && SCRAPER_QUEUE_ROLE=render npm run start:worker:prod

# 2. Frontend (port 3000)
cd frontend
npm install
npm run dev           # http://localhost:3000
```

## Demo logins (password for all: `Password123!`)

There are two sign-in pages:

- **`/login` (customers)**: Google, Apple, or a 6-digit code and one-tap link by email. No password; the first
  sign-in creates the account. Business, supplier and staff emails are sent to Business login.
- **`/business/login` (takeaways, suppliers and staff)**: email and password, then staff use their authenticator
  app, and business accounts that turned it on in `/dashboard/security` get a code by text (Twilio Verify).

| Role           | Email                     | What to try                                            |
| -------------- | ------------------------- | ------------------------------------------------------ |
| Super admin    | admin@truoffers.co.uk     | `/admin`: every module, including plans, billing, settings and the admin team |
| Moderator      | moderator@truoffers.co.uk | `/admin`: verification queue, offer moderation, reports (no money or settings) |
| Business owner | owner@bellanapoli.co.uk   | `/dashboard`: offers, promote, insights, team, billing (verified, Professional plan) |
| Business staff | staff@bellanapoli.co.uk   | `/dashboard`: offers only; billing and team are owner-only |
| Claimant       | li@goldendragon.example   | `/dashboard/verification`: a claim waiting for review (approve it as the moderator) |
| Customer       | customer@example.com      | Sign in at `/login` with an email code; follow takeaways, save offers, report an offer |
| Supplier       | sales@packright.co.uk     | `/dashboard`: lead inbox                               |

Staff accounts sign in with two-factor authentication. Locally, either add the seed's dev secret
`JBSWY3DPEHPK3PXPTRUOFFERSDEVONLY` to an authenticator app, or set `ADMIN_2FA_DISABLED=true` in
`backend/.env` (ignored in production). In development the claim phone check, business sign-in codes by
text and customer email codes show their code on screen instead of sending it, and emails go to the log
in `/admin/notifications`.

## MVP spec (October 2026)

The "TruOffers MVP: Product Proposal & Developer Spec" is implemented on top of the blueprint below.
Where the two disagree, the MVP spec wins.

- **One design system**: the green and yellow look across the public site, the business dashboard
  and the admin panel.
- **Roles and permissions**: guest, customer, business staff, business owner, moderator, admin and
  super admin, checked on every API route (`backend/src/common/permissions.ts`). Business rights are
  per business: staff manage offers, owners also manage billing, the team and the profile.
- **Business teams**: a business has owners and staff, invited by email. People who run several
  businesses switch between them in the dashboard.
- **Audit log**: every admin, moderator and owner action, with before and after values, in
  `/admin/audit` (filters and CSV). Entries can't be edited.
- **Business sign-up (`/claim-your-business`)**: four steps with a progress bar: find your takeaway
  (claim it, or add a new one with a duplicate check), verify the shop phone by SMS or call, create the
  account, choose a plan (Free, Standard or Professional). The first two steps work before there is an
  account; progress is saved on the server under a token the browser keeps, so people can leave and come
  back. Codes to one shop line are capped across sign-ups, and guests pass reCAPTCHA when it is set up.
  A paid plan chosen here starts from Plan and billing once the business is verified. Takeaways already on
  Foodbell can skip the forms and the evidence: see [Foodbell integration](#foodbell-integration).
- **Claim and verification**: claim an existing listing or add a new one (with a duplicate check),
  pass a phone check by SMS or voice (Twilio Verify; 3 attempts, 10 minutes) to reach level 1
  (drafts only), confirm the account email, then add one more piece of evidence: a document (private storage), a domain email
  or website meta tag, a food hygiene (FHRS) match, or a shop-front photo with a code. A moderator
  reviews it side by side with a checklist and can approve, ask for more information (the claim
  closes after 14 days) or reject with a reason. For anything but a mobile the main button is "Call the shop", because
  most landlines and 03 or 08 numbers can't get texts, and a text that fails offers the call. "Can't use this
  number? Contact us" opens the contact form with the takeaway and its listing link filled in. The request is in
  **Support** in the admin panel, marked as not proven to be theirs: it verifies nobody. A second claim on an owned listing freezes it as a
  dispute. Edits to the name, address, phone or order link of a verified listing wait for a
  moderator, and verification is renewed every 12 months. Verified Foodbell customers don't need the extra
  evidence or the moderator.
- **Verification levels 0 to 3** and the public badge ("✓ Verified" or "Not verified",
  plus "Claim this business"). "Foodbell partner" is a separate tag, and imported offers look the
  same as owner offers in public.
- **Unpublished takeaways**: a takeaway is public only once it has confirmed. Listings created by the import
  robot start *Unpublished*: they and their offers are nowhere on the site, in the API's public lists or in
  `sitemap.xml`, and nothing is deleted. One goes live when its owner's claim is approved, when an admin sets
  it to verified, or with **Publish** in `/admin/businesses`, which asks who confirmed and how (kept in the
  audit log). **Unpublish** takes one off again; tick several in the list to do them together. Unlike a
  suspended listing, its owner can still claim it. Listings added by hand in the admin panel are public
  straight away.
- **Offer lifecycle**: draft, pending, live or scheduled, paused, expired, rejected, hidden by
  reports, removed. Offers publish without review only for verified businesses on a plan with
  auto-approve, and only when no moderation rule is hit (banned words, discount over 70%, a link
  that isn't the business's own domain or a known ordering provider, something free without saying
  what). Deals mirrored from Foodbell don't
  need the auto-approve plan.
- **Business dashboard**: overview, offers with a four-step editor and live preview, promote,
  profile, verification, billing and invoices, insights (per offer, per day, CSV), team, branches,
  reports and notifications.
- **Admin panel**: overview with queues and drill-down figures, verification queue, offer
  moderation with the rules editor, reports, businesses (create, edit, merge, change owner, set
  level, suspend, view as business), users (edit, reset link, ban, GDPR delete, login history),
  plans, promotions, subscriptions and payments (refunds), coupons, categories and cities, content
  (homepage blocks, banners, FAQs, owner testimonials for /business, help pages), email templates, admin team, audit log, settings,
  and the import robot. Lists have search, filters, bulk actions where they make sense, CSV export
  and a detail drawer.
- **Reports**: customers report an offer (guests pass reCAPTCHA). Reports from three different
  people within 7 days hide it until a moderator decides; an upheld report is a strike, and three
  strikes in 90 days flag the business for a suspension review. Businesses can reply and appeal once.
- **Plans**: Free, Standard and Professional are on sale; Starter and Premium are hidden, so
  existing subscribers keep them. Prices, VAT, trials, limits and features are edited in
  `/admin/plans`. Stripe webhooks are the source of truth for subscriptions.
- **Promotions**: Top of search (per postcode area), Category feature (per category and city) and
  Flash deal, with slots, optional approval and a "Promoted" label. They replace the old ad wallet.
  The Homepage spot ("Featured offers" on the homepage) is off sale until an admin puts it on sale.
  `/dashboard/promote` draws where each one shows; keep `PlacementPreview` in step with those pages.
- **Add-ons**: `/dashboard/addons` sells one-off extras, and `/admin/addons` is where the team works through the orders
  and sets the prices. An add-on with a cost entered can't be priced at or below it.
  - *Quiet-day alert*: sends one live offer to customers near the takeaway who said yes to "Want alerts about deals near
    you?". Customers are asked on the sign-in form, on their account and Following pages, and in the app; it is off by
    default and apart from following and marketing. The account keeps the postcode district, the date and the exact
    wording they agreed to. The wording is in `backend/src/common/local-deals.ts`; change it there only.
    - The price, the fewest customers to sell it for (20), the most a customer gets in 7 days (2), approval and the *On
      sale* switch are in `/admin/promotions` > *Products & prices*. It is **off sale** until an admin switches it on,
      which needs Stripe with a live key. Raising the weekly limit doesn't change it for people who agreed to a lower one.
    - The owner picks an offer, an area (a district, or everyone within the search radius) and a time, and sees a
      preview and about how many people it reaches before paying. It goes out between 11:00 and 21:00, by push, or by
      email to people without it, marked "Promoted", with a way to turn it off in each one.
    - `/admin/promotions` > *Nearby alerts* is where alerts are approved or stopped, with their results and the customers
      who said yes by area. One that can't go out, isn't approved within 3 hours of its time, or is stopped, is refunded in full.
    - Results: the link carries `?alert=<order id>`; opening it, and order and call taps in that visit, are counted from
      analytics events, without saying who.
    - **Test mode**: takeaways on the product's test list can book while it is off sale. Nothing is charged (with a Stripe
      test key they go through its test checkout), and only their own team and TruOffers staff who said yes get it.
  - *Foodbell ordering website*: shown to the owners of takeaways customers can't order from online
    (`backend/src/addons/foodbell-leads.service.ts`). Nothing is charged here.
    - **Who sees it**: takeaways with no order link, or with the *Order link problem* flag of `/admin/businesses`: the link
      didn't open, isn't a web address, or is on neither their own website nor a known ordering domain. Never Foodbell partners,
      or an owner whose new link a moderator is still to check. Claimed takeaways' links are checked weekly, and one counts as
      broken after failing on two different days (`backend/src/addons/order-links.service.ts`).
    - **Where**: a card on the dashboard's home, a line by the order link in the profile, a card after posting an offer while
      there is no order link, and the Add-ons page. *Not now* puts the cards away for 30 days for that takeaway.
    - **Leads**: the owner checks their details and agrees to be contacted; the date and wording are kept
      (`CONTACT_WORDING`; change it there only). Each lead is emailed to the address in `/admin/addons` > *Prices*, waits in *New*
      there, and says whether the email went out, with a button to send it again. The Foodbell team is also told when an owner
      takes a request back.
    - It is **off sale** until an admin has entered that address and the setup fee and trial wording, and switched it on. Takeaways
      on its test list see it before that, and their leads arrive marked as tests.
    - Views, clicks and leads by place are in `/admin/addons` > *Foodbell*. Tests are counted apart.
    - Being on Foodbell never changes a takeaway's place in search (`backend/test/integration/open-first.spec.ts` checks it).
  - **Orders for the team** (setups, posts and videos) go through *New*, *Waiting for owner*, *In progress*, *Ready to check*
    and *Done* in `/admin/addons`. The owner gets an email at each one. The team can ask the owner a question at any time,
    which they answer on the order with text or files. Stages and emails are in `backend/src/addons/order-stages.service.ts`.
    All three are **off sale** until an admin switches them on in *Prices*, which needs Stripe with a live key. Takeaways on a
    product's test list can order before that: nothing is charged, or with a Stripe test key they go through its test checkout.
  - *Done-for-you setup*: the team fills in the takeaway's page, writes its first offers and posts a printed QR poster
    (`backend/src/addons/setup-orders.service.ts`).
    - Takeaways see it on the last step of claiming, and on their dashboard while photos, menu, hours, description or a live
      offer is missing. Only verified ones can order. They send photos, a menu or a link to one, the offers they want, a
      delivery address and a phone number.
    - The team works on it at `/admin/addons/setup/<order id>`. What they write is a draft kept with the order, and the
      offers are draft offers, up to the plan's limit of live offers. The owner sees them once they are sent, and either
      approves them, which puts them live, or asks for changes, as often as they like. An offer that can't go live by then
      stays a draft, and the order says why.
    - The poster is an A4 page to print from the order. Its QR code opens the takeaway's page with `?src=poster`; scans are
      counted on the order and in Insights. The order is *Done* once the owner has approved and the poster is marked as posted.
  - *Social post* and *short promo video*: made by the team from the owner's photos, about one of their offers. They use the
    same orders, payments and refunds as the other add-ons, and the rest is in `backend/src/addons/content-orders.service.ts`.
    - They also need a delivery time before they can go on sale, in working days, shown before payment.
    - Owners find them in Promote, in Add-ons and on My offers after posting an offer. They choose the offer, upload photos
      and a logo, and confirm they have the right to use them. The date and wording of that are kept with the order.
    - In `/admin/addons` the team uploads the finished file (a picture or an MP4, up to 100 MB), which makes the order *Ready
      to check*. One round of changes is included. Approving makes it *Done* and gives the owner the download.
    - Whether TruOffers may post it on its own social media is asked separately, is off by default, and can be changed later.
      The answer is on the order: check it before posting.
    - Photos and finished files are private. They open with a signed link that lasts one to two days. Photos uploaded
      without an order are deleted after a day, and those of an unpaid order after a week.
- **Boosts**: in `/admin/promotions` a super admin puts a takeaway or its offer first on the homepage, the
  offers page, its cuisine, Flash deals, the takeaways page, or all of them, from any day for up to a year:
  a kick-start for a new client, or a sponsorship. Each place can be narrowed (postcode areas, cuisines) or,
  on the homepage, widened to everyone. Boosts can be changed, stopped and put in order while they run. They
  come after paid promotions, never use up a paid slot, and carry the same "Promoted" label. The homepage
  shows "Featured offers" only while something is promoted there.
- **Flash deals**: the section above the results on `/offers`. Paid flash deals come first, then boosted
  ones (in an offer's last 7 days), then offers in their last 24 hours from takeaways near the visitor (`backend/src/common/offer-end.ts`).
  Only an offer that ends by the last day of the booking can be booked as one.
- **Countdowns**: an offer counts down on its card for its last 24 hours, to the last moment it can be
  used (an end date can carry a time). Owners can't make it end later once it is counting down, so the
  clock is always true; moderators still can.
- **Keys in Settings**: Stripe, Twilio, Amazon SES (email) and reCAPTCHA keys can be entered in
  `/admin/settings`. They are stored encrypted and never shown again; environment variables are the
  fallback.

Also built on top of the spec, closing the blueprint's remaining gaps:

- **Support tickets (§11)**: the contact form and the dashboard's Support page open a ticket with a
  reference (T-10001). Replies go by email with a private link, so guests can carry on the conversation
  without an account. Staff answer from `/admin/support` (assign, internal notes, priority, CSV); a
  ticket waiting on the customer closes itself after 14 days.
- **Campaigns (§14.1)**: `/admin/campaigns` sends email, text and in-app messages to customers by
  postcode area or to businesses by level, plan and town, or to a takeaway's followers, with a live
  recipient count, a test send, scheduling and per-channel results. Marketing campaigns only reach
  people who opted in (a tick box at sign-up, toggles on the account page) and carry a one-click
  unsubscribe link; service campaigns reach everyone. Texts need a Twilio Messaging Service SID.
- **Blog**: posts are written in `/admin/blog` (cover image and alt text, tags, search title and
  description, draft, published or scheduled for a date) with a live Google preview and SEO checklist.
  Bodies take light markup (`##`/`###` headings, lists, quotes, `**bold**`, `[links](/offers)`).
  `/blog` and `/blog/<slug>` carry BlogPosting and breadcrumb structured data, Open Graph and Twitter
  cards (a branded `/blog/<slug>/card.png` when there's no cover), and an RSS feed at `/blog/feed.xml`.
  Every post and topic is in the sitemap; renaming a published post's address redirects the old one.
- **Account page**: `/account` for every signed-in person: details, alert and marketing preferences,
  followed takeaways, saved offers, support requests, and "delete my account" (GDPR).
- **File storage**: uploads stay on the `api-uploads` volume by default. `STORAGE_DRIVER=s3` moves them
  to any S3-compatible bucket (AWS, Cloudflare R2, Backblaze B2, MinIO); the bucket stays private
  because files are still served through the API. `npm run storage:copy-to-s3` copies existing files.

## What's implemented (blueprint → code)

- **Search (§7.1, §10)** — postcode → geocode (postcodes.io + offline fallback) → `$geoNear`
  business lookup → live offers ranked by distance + trust score + rating. Cuisine, delivery/
  collection and verified-only filters.
- **Open takeaways first** — a postcode search lists takeaways that are open at the moment before the rest, on
  `/offers`, in the app and in the directory: paid and boosted offers, then open now, Featured, verified, plan
  ranking boost and nearest. A sort the visitor picks decides instead. "Open" is what the cards label "Open now"
  (`backend/src/opening-hours/open-now.ts`), so a takeaway without hours, or without holiday hours on a bank
  holiday, is listed with the closed ones.
- **Search radius** — a takeaway and its offers are shown to visitors whose postcode is within 4 miles of it, on
  `/offers`, in the directory (saved location or a postcode typed in its search) and in the cuisine counts. Admins
  set another distance for one takeaway in the business drawer (Businesses → Shown within, 0.5 to 50 miles;
  `POST /api/admin/businesses/{id}/search-radius`, `null` for the default). It is separate from the delivery
  radius owners put on their profile. The app's own distance slider can only narrow it, and its "new offers near you"
  alerts follow it too. The default and the rule are in `backend/src/common/search-radius.ts`.
- **Offer flip cards (§20)** — front shows the deal; tap flips to redemption details (code copy,
  show-in-store, direct link, phone), exactly as the wireframe.
- **Redemption system (§9)** — all 6 offer types, per-session/user dedupe, redemption caps with
  auto-expiry, expiry dates.
- **Claim & verification (§8)** — search your listing → claim via phone OTP (instant, dev code
  shown in UI), document upload (admin review) or Foodbell auto-verify. Badge levels: claimed /
  verified / Foodbell verified.
- **Moderation (§21)** — offers from unverified businesses enter the admin queue; verified
  businesses publish instantly. Admin approve/reject with notes.
- **Plans & billing (§6)** — all 5 takeaway plans + 3 supplier plans seeded with blueprint pricing
  and limits (Free = 2 live offers, Starter = 5, Standard+ unlimited — enforced server-side).
  Checkout is Stripe-ready: without `STRIPE_SECRET_KEY` it runs in mock mode.
- **Analytics (§16)** — full event taxonomy (`postcode_search`, `offer_impression`, `offer_flip`,
  `order_click`, …) fired from the UI, aggregated into the owner dashboard (with §16.4 funnel
  formulas) and the admin executive dashboard (MRR, ARPA, supply/demand, top search areas).
- **Supplier marketplace (§7.3)** — supplier directory + profiles, quote-request leads, supplier
  lead inbox with status pipeline.
- **Foodbell integration (§27)** — owners connect their Foodbell site with a one-time code; the
  listing then mirrors its profile, hours, menu and chosen deals, and orders TruOffers sends are
  reported back. See [Foodbell integration](#foodbell-integration).
- **SEO pages (§17.2)** — town pages (`/takeaways/{town}`), business profiles
  (`/takeaway/{slug}`), category pages, per-page metadata.
- **Real Stripe checkout + webhooks** — with `STRIPE_SECRET_KEY` set, plan checkout and wallet
  top-ups redirect to Stripe Checkout; `POST /api/billing/webhook` (signature-verified, raw body)
  activates subscriptions, credits wallets, and handles cancellations/payment failures. Without a
  key everything still runs in mock mode.
- **Promoted placements / ad wallet** — prepaid wallet per business (top up via Stripe or mock),
  flat daily-rate promotions for the whole business or a single offer. Active promotions get a
  ranking boost + "Sponsored" tag in search; an hourly cron charges the daily rate and auto-pauses
  when the balance runs out. Dashboard → **Promote** tab.
- **AI offer writer** — `POST /api/ai/offer-writer` drafts title/description/terms/label with
  Claude (`@anthropic-ai/sdk`, structured outputs) when `ANTHROPIC_API_KEY` is set; falls back to
  solid templates otherwise. Plan-gated (Professional+). "✨ Write it for me" in the offer form.
- **QR codes** — `GET /api/qr/business/{slug}.png` and `/api/qr/offer/{id}.png` render print-ready
  QR codes linking to the public pages (`?src=qr` for attribution). Download buttons in the
  dashboard (Promote tab + per-offer). Opening one counts as a scan in Insights.
- **Google review sync** — with `GOOGLE_PLACES_API_KEY` set, a nightly cron (and a manual
  `POST /api/businesses/{id}/sync-reviews`) resolves each business's Google Place ID and refreshes
  its rating/review count. Disabled cleanly without the key.
- **Opening hours** — collected from the takeaway's own website (each time the import robot reads it),
  otherwise from its Google listing (with the review sync, so it needs `GOOGLE_PLACES_API_KEY`). Stored per
  day, closed days included, and shown on the profile with "Open now" or "Closed". Hours the takeaway or an
  admin types in are never overwritten; clearing every day hands them back to the robot. A connected Foodbell
  site's hours beat both. Hours that can't be read for certain ("5 - 11", "till late") are left out, and
  Google's are dropped if it hasn't confirmed them for 30 days, as its terms require (`src/opening-hours`).
- **Holiday hours** — owners (dashboard, Profile) and admins (business drawer) set hours for single dates, which
  replace the usual ones that day. On a UK bank holiday without any, the site says "Hours may differ today"
  instead of "Open now". The bank holidays are worked out per nation in `frontend/lib/bank-holidays.ts`; a one-off
  one, such as for a coronation, has to be added to its `ONE_OFF` list, and to the API's in
  `backend/src/opening-hours/bank-holidays.ts`.
- **Logos** — owners upload one in the dashboard and admins in the business drawer. A listing matched to
  a website without one gets the website's logo from the import robot: the logo in its structured data or
  header, or the icon it gives phones (no SVG). The image has to be on the website's own domain. Foodhub and
  FeedMeOnline keep their clients' logos on their own image hosts (`logoHosts` in
  `scraper/safety/known-platforms.ts`): the robot takes a logo from there only once the platform's policy is
  *allowed* at `/admin/scraper/policies`, and the run's log says so when that is what it's waiting for. When an
  admin matches or creates the listing after a run, the website is checked again within about 5 minutes to get
  the logo. It's stored as our own square PNG, a
  wordmark centred on its own background colour so the round badge doesn't cut it off. An uploaded logo is
  never replaced, and one a person removes isn't taken again (`scraper/lifecycle/website-logos.ts`).
- **Food hygiene ratings** — each takeaway is matched to the Food Standards Agency's register by name
  and postcode (no key needed) and its profile shows the official badge and the inspection date,
  including Wales's bilingual badge and Scotland's Pass / Improvement Required. New and edited listings
  are matched within minutes and every listing is refreshed nightly (`src/hygiene`). "Not yet rated"
  shows while an inspection is awaited; nothing shows when there is no sure match. For a takeaway the
  register spells differently, an admin picks its entry in the admin panel (Businesses → Food hygiene); that
  pick is kept until the listing's postcode changes. The badge files in
  `frontend/public/hygiene` are the agency's own and must not be altered.
- **Takeaway location** — the profile shows a map with a pin, the address and a "Get directions" link to
  Google Maps. The map is OpenStreetMap (Leaflet), so it needs no key and sets no cookies. Postcodes are looked
  up on postcodes.io when a listing is saved; listings that only got their district's centre (or nothing) are
  retried in the background and show no pin until the postcode itself is found (`src/locations`).
- **Map view** — List/Map toggle on `/offers` renders nearby takeaways on an OpenStreetMap
  (Leaflet) map — sponsored businesses get highlighted markers. No map API key needed.
- **Franchise dashboards** — owners with multiple locations get an **All locations** tab:
  cross-location totals + a per-location comparison table
  (`GET /api/businesses/mine/stats`).

## Website import robot (TruOffersBot)

Admins submit takeaway websites; the robot crawls **only authorised, permitted pages** and turns
what it finds into offer candidates with field-by-field evidence. **No offer is published or
verified until an admin approves it or the business confirms it** (a matched listing's opening hours and
logo are filled in without a review). Data handling is documented in
[docs/data-protection.md](docs/data-protection.md).

```
admin UI ─▶ API (review, publish, opt-outs) ─▶ MongoDB ◀─ structured results only
               │ enqueue                                  │
               ▼                                          │
             Redis/BullMQ ◀──── worker: gate → safe fetch → extract → match → dedupe/score
```

**Using it** (sign in as admin@truoffers.co.uk):

1. **Submit websites** at `/admin/scraper/websites`: paste URLs, upload a CSV, or import a
   provider's client list (only for a provider with an *allowed* policy and a written agreement
   reference). Every run reads the website's homepage first, and a link to a page inside it as well. Give
   that link when a branch's bare address only sends visitors on to the brand's website: the run then starts
   from the page you gave, and gives that page as the takeaway's website. To change the page for a website
   already listed, submit it again.
2. **Watch the run** at `/admin/scraper/jobs`. Each website goes through seven stages: analyse,
   discover, business, offers, match, dedupe and recheck (plus render, for JavaScript-only sites).
3. **Review** at `/admin/scraper/candidates`.
   - Compare the extracted offer with the source excerpts and the confidence breakdown.
   - Then edit, approve (unverified or admin-verified), reject, merge, or send it to the business
     to confirm.
   - The newest finds come first, under the day they were last found: a check that finds an offer
     already in the queue again moves it up to that day (it shows when it was first found too). Filter
     by date (UK time) or sort by confidence instead.
   - Finds that aren't relevant: tick them, or select everything that matches the filters, and **Remove**
     them together. They move to *Rejected* (90 days to put them back) and the robot doesn't bring the same
     offer back.
   - Branches that couldn't be matched automatically wait in the **Business matches** tab. A new listing
     made there is *Unpublished*: the offers you approve for it show once the takeaway confirms.
4. **Businesses** see offers found on their website in their dashboard. Confirming or editing an
   imported offer makes it theirs: from then on the robot never changes it.
5. **Removal requests** (`/removal-request`) opt the domain out and unpublish its imported offers
   immediately. Acknowledge them at `/admin/scraper/policies`.

**Many websites on one template.** Takeaway sites are often built by the same web studio or
ordering provider. Instead of relying on generic extraction for each, build one selector adapter
for the template:

1. **Register a network** (optional) at `/admin/scraper/network`. Enter a studio or provider's
   client sitemap and the basis for using it: a written agreement reference, or notes from a terms
   review. *Discover* registers the websites that sitemap lists as authorised, up to 1,000 per run.
   - Opted-out websites and never-crawl domains are skipped.
   - A listed website that was only waiting for authorisation is authorised.
   - Websites held for provider review stay held.
   - Websites the robot only found as links stay pending.
2. **Build an adapter** at `/admin/scraper/adapters/new`.
   1. Pick two or more authorised websites that share the template.
   2. The worker reads a few pages from each and suggests a **template fingerprint**. The
      fingerprint is built from traits the sites share (generator tag, footer attribution, asset
      paths, CSS classes, page skeleton) and never from business content.
   3. Review which traits are required, and the CSS selectors suggested for offers and business
      details.
   4. Test on the examples. This is a dry run: it shows what each field would contain and never
      creates candidates.
   5. Approve.
   6. Match the fingerprint across authorised websites and run extraction on the exact and
      high-confidence matches.
3. **Manage adapters** at `/admin/scraper/adapters`. Versions are immutable once tested.
   - *New version* copies a version as a draft to edit and test.
   - *Roll back* withdraws the current version and makes the previous approved one current. Its
     open candidates are marked `needs_reextraction`, and *Re-run* re-extracts the affected websites.
   - *Pause* stops an adapter without withdrawing it.
   - Templates and their match scores are at `/admin/scraper/fingerprints`.

A selector adapter only runs on a website whose fingerprint match is at least **high confidence**;
a version under test only runs on its example websites. Matching needs evidence from at least
three kinds of trait, so a shared CDN or a common CSS framework alone never matches. Adapters use
CSS selectors and named parsers only (text, money, percent, date, promo code, phone, postcode, URL);
there's no way to enter a regular expression. When several adapters could handle a page, the order
is provider adapter, selector adapter, JSON-LD, then generic HTML.

**Ordering platforms (Foodhub, Grub24, FeedMeOnline, Mealzo, OrderYoyo).** Many takeaway websites are hosted by ordering
platforms, and the robot recognises these five from the assets their pages use or the footer they sign. It reads the offers
from what the page already shows or carries for its own JavaScript, and never calls the platform's API.

- **Foodhub:** the store's discounts as the website's *All offers* list shows them (percentage, £ off
  and *Get a Free Gift* over a minimum spend; never the cash or app-only discounts the website leaves
  out), each with delivery, collection or both as its *Details* say. Also the takeaway's name,
  address, phone and opening hours (the website's Pickup hours) from the store's own record. These
  come from the page data, or from the store data its app loads when the page is rendered. Then the
  menu: the deals in its offer categories (*Meal Deals*, *Collection Offers*, *Double Saver*, and
  deals listed under a singular *… Deal*), a category named as a discount (*30% OFF Munch Box*) with
  the items it lists, the items marked *Buy 1 Get 1 FREE* or *Buy 1 & Get 50% OFF on 2nd*, and the
  items whose description starts with a discount on themselves ("30% off. Breaded chicken…"). Each of
  the last two is one offer *on select items* listing them, never a deal per dish at its price.
  Foodhub's app only loads the menu, and some discounts such as the free gift, in the browser, so
  those need rendering turned on and a render worker running.
- **Grub24:** the offers list, plus the deals in the menu's offer categories.
- **FeedMeOnline** (feedmeonline.co.uk; its sites say "Designed and built by Action Prompt Ltd"): the
  offers ribbon on the homepage and the menu page (title, conditions, minimum spend, collection or
  delivery), plus the deals in the menu's offer categories, with the collection-only and delivery-only
  tags the menu shows. Also the takeaway's name, address, phone and opening hours. No rendering needed.
  Every FeedMeOnline site also serves the platform's whole directory (`/takeaways/…`, `/search/…`), and
  its sitemap lists it; the robot reads only the menu page the takeaway's own homepage links to.
- **Mealzo** (its sites say "Powered by Mealzo" in the footer): the cards on the Deals page with the conditions the
  takeaway wrote, plus the deals in the menu's offer categories. Also the takeaway's name, address, phone and opening
  hours. No rendering needed. Takeaways also announce a discount in banners on the homepage and above the menu: when
  the Deals page has the same discount, the banners are left out; otherwise the banner is read as an offer, flagged
  *conditions unconfirmed*. Mealzo's own marketplace (mealzo.co.uk) is a different website and isn't read.
- **OrderYoyo** (its sites say "OrderYOYO ©" in the footer): the takeaway's message above the menu, flagged *conditions
  unconfirmed* when it states no minimum spend or order type; free delivery and free products over a minimum spend;
  categories on a percentage off; and the deals in the menu's offer categories, with the days and hours the menu
  allows. Also the takeaway's name, address, phone and opening hours. No rendering needed.
- **A Foodhub discount on some days only** is flagged for you to set the days: Foodhub's data lists
  them as numbers, and its own code counts them two different ways.
- **A FeedMeOnline "Save 20%" badge with no offers ribbon** is read as an offer, flagged *conditions
  unconfirmed*: the page doesn't say what it applies to. Check the takeaway's menu before approving.
- **If a platform's robots.txt blocks every bot** (as happened to one Foodhub site), the robot leaves
  it alone. When the *owner* tells you in writing that they want their offers listed anyway, a super
  admin can record that on the website's page (**Read despite robots.txt**, with who agreed, how and
  when). It applies to that one website, is audited, and an opt-out ends it; the rate limit and every
  other check still apply.
- **A whole platform, on its written agreement.** If the platform itself has agreed in writing that we
  may read its clients' websites, a super admin can record that on its policy (**Policies & opt-outs →
  Read its websites despite robots.txt**). The policy must be *allowed* on a *written agreement* with
  its reference, and the exception goes if that changes. It covers every website linked to the
  platform: from a client-list import, from detection, or by a super admin's **Hosted by** on a
  website's page (needed for a website whose robots.txt stops the robot reading its homepage, since
  the platform is normally recognised from that page). Opt-outs still win.
- **Platform policies:** each platform (or other provider) the robot finds is listed under
  **Policies & opt-outs** as *unknown*, and its websites are crawled.
  - *Block* a platform there to stop crawling all of its websites.
  - To hold every platform's websites until you allow that platform (with an agreement reference or
    terms-review notes), turn on **Review ordering platforms before crawling** in Settings.
    Turning it off again releases the websites waiting for a platform that isn't blocked.

**Keeping imports current.** Every completed run ends with a *recheck* step that applies what it
found to the offers already published from that website:

- **Found again:** the offer's *last checked* date is refreshed.
- **Not on a page the robot read** (or the page now returns 404): the offer is hidden at once and
  shows as *checking availability*. If the next check finds it, it is published again
  automatically. If it is missing twice in a row, it waits for an admin under **Imported offers →
  Expiry review**.
- **Different terms:** the published offer stays live and the change waits under **Imported
  offers → Changed terms**. There you see a before/after diff and choose to apply it (unverified or
  verified) or keep the published version. A discarded change isn't proposed again, and every
  decision stays in the offer's revision history.
- **The takeaway is claimed** (from the moment the claim's phone check passes), or its business manages
  the offer: the robot never changes it, whoever published it, and nor can an admin apply what the robot
  found. The owner sees the difference under **My offers → Changed on your website**, and updates the
  offer (once verified) or keeps theirs. A change they turn down isn't suggested again. An offer the
  website no longer shows stays live, with a note to the owner. New offers found on its website still
  come to an admin first.
- A check that couldn't read a page counts for nothing, so a slow website never hides offers.

Websites are checked on a schedule (`recheck_offer` runs through the worker):

| Website state | Next check |
|---|---|
| Has published offers | Every 24 hours |
| An offer ends within 48 hours | Every 6 hours |
| Nothing published | Every 24 hours |
| Last check failed | After 1h, 4h, 16h, 64h, then weekly |
| Opted out, or held for provider review | Never |

A website's page or an adapter's page can set a different interval. Offers past their end date
are expired by `review_stale_offer`.

**JavaScript-only websites.** Some takeaway sites put their offers on the page with JavaScript, so
the static HTML has none. With **Render JavaScript-only websites** enabled in scraper settings, such
a run renders up to 3 pages in Chromium and reads the result with the same adapter. A site on an
ordering platform whose menu only loads in the browser (Foodhub) gets one render of its homepage even
when the page already had some offers. Rendering happens in a separate **render worker**
(`Dockerfile.render`), because the browser needs up to 2 GB of memory:

- Every connection the browser makes, including each redirect hop, goes through a validating proxy
  with the same SSRF and never-crawl checks as normal fetching.
- The website's own URLs also go through robots.txt, blocked paths and the rate limit.
- Images, media, fonts and analytics hosts are never loaded.
- A bot challenge, CAPTCHA or login page stops the render, and the website is left alone for a week.
- A page is read once nothing has loaded for 3 seconds, or after 20 seconds at most. An ordering
  platform's app (Foodhub) can spend that long just loading its scripts, so for it the render waits
  for the store data itself, up to 75 seconds, and gives up early if the page goes quiet for 10
  seconds without it. The run log says which happened: a page still loading, or data that never came.
- The adapters also get the JSON the page's own scripts loaded from the website (an app's store or
  menu, say). Only requests the page made itself and that passed the checks above count; nothing
  extra is requested, and that data is read in memory and never stored.
- The browser restarts above 1280 MB (`SCRAPER_RENDER_MEMORY_MB`; Foodhub's app alone passes 512 MB).
  Cancelling a run or pressing the emergency stop closes its pages at once.

Without a render worker running, rendering is simply never queued.

**Claim invitations.** **Claim invitations** (`/admin/scraper/outreach`) lists takeaways whose
imported offers are approved but whose listing nobody has claimed. *Generate invitation* gives you a
claim link (valid for 30 days), a QR code, an email, a WhatsApp message and a phone script, all
using the approved wording. For an *Unpublished* listing the messages say that the page isn't public yet
(`UNPUBLISHED_PITCH` in `src/scraper/outreach/invitation-messages.ts`).

- **Nothing is sent by TruOffers**; you copy the message and send it yourself, after checking PECR.
- The link opens the claim page with the business already selected. The owner still verifies as
  usual.
- *Record contact* notes how you reached them.
- A new invitation replaces the old link, and an approved claim marks the invitation used.

**Safety controls, all enforced in code:**

- **Pages it will fetch:**
  - A fixed never-crawl list covering marketplaces, search engines, maps and social networks.
  - Authorised domains only; domains the robot merely finds linked wait for an admin.
  - robots.txt, `X-Robots-Tag` and meta robots are respected.
- **How it fetches:**
  - One request every 2s per domain and 50 pages per website by default.
  - No cookies are kept. While one page redirects, the robot returns the cookies that host has just set (some sites,
    Mealzo's among them, redirect forever without), then forgets them.
  - SSRF protection with DNS pinning, and at most 5 redirects.
  - Responses capped at 2 MB and a 20:1 compression ratio.
  - One fixed User-Agent (`TruOffersBot/1.0 (+<SITE_URL>/bot)`); logins, CAPTCHAs and rate limits
    are never bypassed.
- **What happens to results:**
  - Provider-hosted sites are held until that provider has an allowed policy.
  - AI extraction stays off until enabled in `/admin/scraper/settings` *and* `ANTHROPIC_API_KEY` is
    set.

**Stopping it:**

- **Emergency stop** (`/admin/scraper/jobs`) pauses every queue and aborts in-flight requests.
  Nothing resumes until an admin presses Resume.
- **Pausing a domain or an adapter** parks its jobs instead of failing them.
- Every admin action is written to the audit log (`/admin/scraper/audit`).

**Tests and the end-to-end check.** None of these contact a real website; they use fictional
`*.test` fixture sites.

```bash
cd frontend && npm test                 # offer titles and descriptions (nothing needed)
cd backend && npm test                  # unit + integration + in-process end-to-end (needs Mongo + Redis)
scripts/e2e-phase1.sh                   # full Docker stack on an isolated network, driven over HTTP
scripts/e2e-phase2.sh                   # the same stack: network discovery, adapter builder, rollback
scripts/e2e-phase3.sh                   # the same stack plus a render worker: rechecks, revisions, rendering, invitations
```

The rendering tests need Chromium. The render worker image installs it; for local tests, run
`npx playwright-core install --only-shell chromium` in `backend/` once.

After upgrading, run `npm run migrate:scraper` (or `migrate:scraper:prod` in the container) once.
It is idempotent: it registers the built-in adapters and creates the indexes for every phase.
Unless provider review is on, it also releases websites held for a provider that isn't blocked.

## Site-wide: app, SEO, privacy, accessibility

- **Installable app and web push.** `app/manifest.ts` plus `public/sw.js` (offline page at `/offline`, cached
  build files, push display). Following a takeaway shows a small "turn on notifications" card; the browser's
  permission dialog only opens from its button, and "Not now" waits 30 days. On an iPhone in Safari it explains
  Add to Home Screen first (iOS 16.4+ delivers push to installed web apps only). Each device can be switched in
  the takeaway page's alerts sheet. Push needs `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`
  (`npx web-push generate-vapid-keys`, set once, never rotate); without them the site never asks. The service
  worker only registers in production builds (`NEXT_PUBLIC_SW_IN_DEV=1` to try it under `next dev`).
- **Titles and structured data.** Every page has its own title (`%s | TruOffers`; business pages
  `… | TruOffers for Business`), e.g. "Bella Napoli, Leeds: Offers & Deals | TruOffers"; private pages are noindex.
- **Takeaway pages in search results.** Someone searching for a takeaway by name should find its offers here, so
  `/takeaway/{slug}` is rendered whole on the server: name, offers, menu, address and hours, every tab included
  (the closed ones are only hidden). Its title and description are made in `lib/takeaway-seo.ts`. It
  carries Restaurant + Offer and breadcrumb JSON-LD. Only the API saying a takeaway or offer is gone makes it noindex: when
  the API doesn't answer, `serverApiResult` says `unavailable`, so a restart can't get listings dropped from Google.
  Server renders pass on the visitor's address (`X-Forwarded-For`), so the API's per-IP limit applies to visitors
  rather than to the web server.
- **Offer titles.** Nobody writes them: `lib/offer-wording.ts` makes an offer's title ("15% Off Over £20 at Me 2 You
  Pizza, Rednal | TruOffers") and description from its fields, for search engines, the offer page's heading and the
  live preview in the offer form. A part without data is left out, and an offer whose fields don't say what the deal is
  is "Offer at Spice Fusion". The import robot and the offer form fill the same fields: `discountType`, `value` and
  `valueUnit`, `upTo`, `minOrder`, `maxDiscount`, `item` (what it is on, or what is free; `common/offer-item.ts` reads
  it from the wording), `orderTypes` (only when stated), days, times and `endsAt`. `title` stays the wording the offer
  was found or posted with, which is how the robot recognises it, and is what cards show, without a menu's "Offer 1:".
  `originalText` keeps the whole text unchanged for "Offer details" on the page. Free offers that don't say what is
  free wait in **Offer moderation**, live ones too: name the item there. Tests: `cd frontend && npm test`.
- **Offer addresses** are `/offer/{id}-{slug}`, the slug from the offer's wording. Any slug opens the offer, and
  `proxy.ts` answers an old one with a 301 to the current one (`GET /api/offers/:id/slug`), so a changed title or a
  change to `offerSlug` breaks no link.
- **Expired offers.** From the moment an offer can no longer be used (its end, its last day or hours, or all claimed) it
  is out of `sitemap.xml`, and its page is noindex, says "This offer has ended" and shows the takeaway's current offers
  with a link to its profile. The page asks for that with `GET /api/offers/:id?ended=1`. Without `ended=1` an expired
  offer is a 404, which the Android app shows as "This offer has ended". Offers of a takeaway that isn't public stay a
  404 either way.
- **Finding every takeaway.** `sitemap.xml` lists all takeaways and live offers, from `GET /api/businesses/sitemap`.
  Town pages (`/takeaways/west-bromwich`) link to each one; a town typed with stray spaces or in another case counts as
  the same town. The footer links to the towns that have live offers (`components/Footer.tsx`, refreshed every 10
  minutes). The homepage's WebSite JSON-LD gives Google the site's name,
  with "True Offers" as another way to write it.
- **Towns and cuisines with no live offers are noindex**, and come back by themselves with their next offer: both are
  worked out from the live offers on every request. A town page carries the robots tag and leaves `sitemap.xml` until
  then (`townsWithOffers` in `lib/town-url.ts`). A cuisine's page (`/offers?category=thai`, or the directory's) gets an
  `X-Robots-Tag` header from `proxy.ts`; those pages aren't in the sitemap. Don't block any of them in `robots.ts`:
  Google has to load a page to see that it is noindex. When the API doesn't answer, nothing is made noindex.
- **Cuisine pages for a town** (`/takeaways/birmingham/pizza`), for searches like "pizza delivery Birmingham". A cuisine
  has one when the town has at least 5 takeaways of it; the number, and which towns have such pages (Birmingham to start
  with), are in **Admin → Settings → Cuisine pages**. Below the number a page still opens but is noindex, and leaves
  `sitemap.xml` and the links on the town's page, until there are enough again; a town or cuisine without such pages is
  a 404. `GET /api/businesses/cuisine-pages` lists the ones with enough, counted from the same takeaways as the town's
  page. Their wording is `cuisinePageWording` in `lib/takeaway-wording.ts`.
- **No loading screen on town and cuisine pages.** With a `loading.tsx` above it, a page's HTML has the spinner in its
  place and the page itself, H1 included, hidden at the end until a script moves it. So there is none in `app/` or
  `app/takeaways/`: each other section has its own (`components/PageLoading.tsx`).
- **Cookies (UK GDPR / PECR).** A banner with equal Accept / Reject before anything optional is stored. The
  only optional item is an anonymous visit ID for analytics; events are still counted without it (Insights
  needs the totals) but carry no ID. Details and the choice live at `/cookies` (`lib/consent.ts`).
- **Funnel events.** postcode_search, filter_apply, offer_detail_view, code_copy, order_click, call_click,
  follow (server side) and sign_up (server side, every sign-up route), plus the push prompt's events.
- **Images.** Uploaded photos are served as AVIF/WebP at the requested width: `/api/files/public/…?w=640`
  (`lib/images.ts` builds the srcset; each size is made once with sharp and stored under `variants/`).
- **Accessibility and motion.** Tokens meet 4.5:1 in light and dark, focus rings turn yellow on green, small
  controls have 44px hit areas, and "reduce motion" switches off page transitions and animations. Pages
  crossfade with React's `<ViewTransition>` (offer labels morph from the card into the offer page).
- **Dark mode.** Follows the device, with a Device / Light / Dark switch in the top bar, the menu and
  `/account`. Tokens are re-pointed under `[data-theme="dark"]` in `app/globals.css`.
- **Design system.** `/design-system` (not indexed) renders the real tokens, type, buttons, chips, cards,
  fields, icons and cuisine illustrations.

## Not yet built

Honest gaps against the blueprint, so nobody plans around something that isn't there:

- **iOS app (§13)**: there is an Android app (see [Android app](#android-app)) but no iPhone app yet. On iPhone the
  site is installable as an app with web push (see "Site-wide" above).
- **Push for campaigns**: push (web and Android) carries "new offer from a takeaway you follow" and, in the app,
  "new offer near you"; campaigns still go by email and text.
- **Quiet-day alerts to app users without an account**: they go only to people with an account who said yes.
- **Android App Links**: links to truoffers.co.uk open the website, not the app. It needs the release signing key's
  fingerprint in `frontend/public/.well-known/assetlinks.json` and an intent filter.

The blueprint's `email_domain` and `google_profile_match` claim methods were replaced by the MVP spec's
evidence list (domain email or website meta tag, FHRS match, documents, shop-front photo).

## Android app

A native app for visitors in `android/`: they choose their area (their phone's approximate position, or a postcode or
town), their favourite cuisines, distance and delivery or collection, and browse the offers around them. Signing in
(the same emailed 6-digit code as the website) lets them save offers and follow takeaways. Push notifications tell them
about new offers near them and from takeaways they follow, without needing an account for the first.

Kotlin, Jetpack Compose and Material 3 (expressive), in the website's green and yellow, light and dark, phone and
tablet. One `:app` module: `data/` (Retrofit client, DataStore, repositories), `push/`, `analytics/`, `ui/` (theme,
components, one package per screen, each with a ViewModel). Dependencies are passed in by hand from `AppContainer`.
Offer wording (open now, ends Friday, valid days) is ported from `frontend/lib/offer-display.ts` and the order links
carry the same `utm_*` and `tro` click id as the website, so Foodbell orders and Insights count app visits. The cuisine
pictures in `res/drawable/cuisine_*.xml` are generated from `frontend/components/CuisineArt.tsx`: after changing an
illustration there, run `npm run cuisine-art:android` in `frontend/` (add `-- --preview sheet.html` for a sheet of
them all), and keep the keyword list in `ui/components/Basics.kt` in step with the component's.

### Run it

Needs Android Studio (2026.2 or later; its bundled JDK builds the app) and the SDK platform 37.2
(`sdkmanager "platforms;android-37.2"`).

```bash
cd backend && npm run start:dev          # the API on :4000
cd android && ./gradlew :app:installDebug  # onto the running emulator
```

Debug builds call `http://10.0.2.2:4000/api/` (the computer running the emulator); change it with
`-Ptruoffers.apiUrl=...` or in `android/gradle.properties`. For a phone on USB, run `adb reverse tcp:4000 tcp:4000`
and build with `-Ptruoffers.apiUrl=http://127.0.0.1:4000/api/`. Plain HTTP is allowed only to those local addresses,
and only in debug and staging builds.

| Build | App id | Talks to | For |
| --- | --- | --- | --- |
| `debug` | `uk.co.truoffers.app.debug` | the local API | development: shows the sign-in code, has a Developer section (test notification, test push registration) |
| `staging` | `uk.co.truoffers.app.staging` | `-Ptruoffers.stagingApiUrl=` | release code (R8, shrunk) against a test API, signed with the debug key |
| `release` | `uk.co.truoffers.app` | `https://truoffers.co.uk/api/` | Google Play: `./gradlew :app:bundleRelease` |

Release signing reads `android/keystore.properties` (never committed): `storeFile`, `storePassword`, `keyAlias`,
`keyPassword`. **The app id `uk.co.truoffers.app` can't change once the app is on Google Play.**

Tests and checks: `./gradlew :app:testDebugUnitTest :app:lintDebug`.

### Push notifications (Firebase)

FCM addresses phones by their Firebase **installation ID** (FCM deprecated registration tokens in 2026; the old ones
stop working from September 2027). The app receives it in `onRegistered()` and sends it, with the visitor's area and
choices, to `PUT /api/app/devices`; the API sends through FCM's HTTP v1 API (`fid` target) with no Firebase SDK.

Without Firebase set up, the app and API work and simply send no push. To turn it on:

1. The Firebase project is `truoffers-app` (Spark plan, free). Both Android apps are in it, each with its `.debug` and
   `.staging` packages, so those builds get push too.
2. On a new computer, download `google-services.json` (Project settings, General, Your apps) into `android/app/` and
   `android/business/`. One file covers all six packages, so it is the same for both. It's gitignored; the build applies
   the Google services plugin only when the file is there.
3. In Project settings, Service accounts, generate a private key. Put the file in `FIREBASE_SERVICE_ACCOUNT` in the
   VPS `.env` (one line of JSON, or `base64 -i key.json | tr -d '\n'`) and restart: `docker compose up -d api`.
4. Check it: in the app, follow a takeaway, then publish an offer for it from the dashboard. The phone gets
   "New offer from …". A failed send is logged by the API as `App push failed: …`.

What gets sent:

- **Takeaways you follow** (signed in): when an offer first goes live, to every phone of every follower who has these
  alerts on, alongside the existing email, text and web push.
- **New offers near you** (no account needed): to phones whose chosen area is within their own distance of the
  takeaway and within the takeaway's search radius (4 miles unless an admin set another), and whose cuisines (if any were picked) include its cuisine. At most 3 a phone a UK day, none from 22:00 to
  09:00 UK time (skipped, not queued), and never to a phone that already got the follower alert. Offers the import robot
  finds send these alerts when an admin approves them, or when the business confirms them and they go live
  (`src/platform/nearby-alerts.service.ts`).
- **Paid deals near you** (signed in, and only after a yes to "Want alerts about deals near you?"): the *Quiet-day alert*
  above, to any phone that takes either of these alerts. The yes is kept on the account, so it is the same on the website.
- Phones FCM says are gone are deleted, phones not seen for 90 days are deleted nightly, and deleting an account deletes
  its phones. Positions are stored rounded to about 1 km.

Customers stay signed in on the app: it swaps a day-old session for a fresh one with `POST /api/auth/session/renew`
(customers only; bans and "sign out everywhere" still apply).

### Before publishing on Google Play

- Create the upload key and `keystore.properties`, then `./gradlew :app:bundleRelease`.
- Data safety form: approximate location (optional, for nearby offers), email address (accounts), app interactions
  (anonymous analytics), device or other IDs (the Firebase installation ID, for push). Data is encrypted in transit,
  and people can delete their account in the app (Account, Delete account) or by emailing support.
- The privacy policy (`/privacy`) describes the app; have it reviewed before launch.
- Target SDK is 36, as Google Play currently requires. Moving to 37 needs a test pass for Android 17's behaviour
  changes.

## Business app

A second, separate Android app for takeaway owners and their staff, in `android/business/` (Gradle module `:business`).
It has its own name (TruOffers Business), icon, app id and Google Play listing, and shares no code with the customers'
app. It does what the website's dashboard does, through the same API: claim and verify a takeaway, post offers, see
stats, edit the page, hours, photos and team, book promotions, manage the plan and talk to support.

Kotlin, Jetpack Compose and Material 3, light only. `core/` has the rules without Android in them (hours, dates, offer
wording), `data/` the Retrofit client, session and repositories, `push/` the notifications, and `ui/` the theme, the
shared parts (`components/`) and one file per group of screens (`screens/`). `AppContainer` passes dependencies in by
hand. Staff don't see the plan, promotions or extras, as on the website.

### Run it

Same tools as the customers' app above.

```bash
cd backend && npm run start:dev                 # the API on :4000
cd android && ./gradlew :business:installDebug  # onto the running emulator
```

`-Ptruoffers.apiUrl=` and `-Ptruoffers.siteUrl=` point a debug build elsewhere; `-Ptruoffers.stagingApiUrl=` and
`-Ptruoffers.stagingSiteUrl=` do the same for staging.

| Build | App id |
| --- | --- |
| `debug` | `uk.co.truoffers.business.debug` |
| `staging` (release code, debug key) | `uk.co.truoffers.business.staging` |
| `release` | `uk.co.truoffers.business`: `./gradlew :business:bundleRelease` |

Release signing reads the same `android/keystore.properties` as the customers' app. **The app id
`uk.co.truoffers.business` can't change once the app is on Google Play.**

Tests and checks: `./gradlew :business:testDebugUnitTest :business:lintDebug`.

### Push notifications

Owners get the messages of their dashboard inbox (offer approved, new follower, a reply from support) as
notifications too. It is in the same Firebase project as the customers' app and uses the same key on the API: see
"Push notifications (Firebase)" above. Without `android/business/google-services.json` the app works without push.

Both apps' phones are in `app_devices`; `app: 'business'` marks the owners'. Such a phone is stored without a place,
cuisines or offer alerts, gets only its owner's messages, and is deleted by the same rules (gone, unseen for 90 days,
signed out, account deleted). Customer alerts skip it.

### Google sign-in

The button shows only in builds with `-Ptruoffers.googleClientId=` set to the website's `GOOGLE_CLIENT_ID`. In the same
Google Cloud project, add an Android OAuth client for the app id and the signing key's SHA-1.

### Before publishing on Google Play

- **Payments.** Plans, promotions and extras are paid for on Stripe's page, opened from the app. Google's
  [payments policy](https://support.google.com/googleplay/android-developer/answer/9858738) asks for Google Play's own
  billing for subscriptions to business software sold inside an app, and doesn't allow links to another way to pay,
  outside the programmes it lists. Settle this before sending the app for review: take the buying out of the app (an
  app may say "go to our website to upgrade" without a link), or join a programme that covers the UK.
- Data safety form: name, email address, phone number (text codes), photos and files the owner uploads, and device or
  other IDs (the Firebase installation ID, for push). Accounts can be closed in the app: Shop, Sign-in security.
- The privacy policy (`/privacy`) must cover this app as well.
- Google's reviewers need a sign-in: make them an account with a verified takeaway.

### Different from the website

- Done-for-you setup and social posts and videos open the website to order.
- A takeaway already verified on Foodbell is claimed on the website; the app has the usual proof only.
- Owners sign in again after 7 days: only customers' sessions are renewed.

## Foodbell integration

Blueprint §27. A takeaway that runs its ordering site on Foodbell connects it to its TruOffers listing;
from then on TruOffers mirrors the store and Foodbell reports the orders TruOffers sent. Code: backend
`src/foodbell/`, frontend `app/dashboard/foodbell`; on the Foodbell side `routes/truoffersPartner.js`,
`routes/truoffersAdmin.js`, `jobs/truoffers.js` and `services/truoffersSnapshot.js`.

**Connecting.** In the Foodbell dashboard (Site settings → TruOffers) the owner clicks *Connect to
TruOffers* and gets a code that works for 30 minutes. They paste it into **Dashboard → Foodbell** on
TruOffers (owners only). TruOffers redeems it with Foodbell and gets the first snapshot.

**Verification.** A takeaway already verified on Foodbell isn't checked again by a moderator. The owner sees
"Since you are already a verified Foodbell user, your verification is complete." There are two ways:
- *By text:* in business sign-up the owner enters the shop phone or their Foodbell web address (or picks their
  listing as usual). TruOffers finds the verified store, sends a code to the number Foodbell has on file, and
  the right code verifies the takeaway, connects the store and puts its deals live. A new account only needs a
  password: the name and email come from Foodbell, and are shown only after the right code. An owner with an open
  claim gets the same on **Dashboard → Verification**. This needs the two endpoints below in Foodbell and
  **Admin → Settings → Ordering providers → Verify Foodbell customers by text**, which is off by default.
- *By connection code:* an owner who has passed the shop phone check and connects their store is verified straight
  away. This works with Foodbell's API as it is and needs no setting. Owners who connected earlier are picked up at
  their next sync.

A moderator still decides when the store and the listing don't look like the same takeaway (same postcode and a
matching name), someone else already runs the listing or disputes it, the listing isn't active, or the person is
linked to a suspended business. Approvals are in the audit log under `foodbell-verification`. If the store can't be
connected at that moment the verification stands, and TruOffers retries the connection every 30 minutes for 2 days.

What TruOffers calls on Foodbell for verification by text (signed like everything else):

| Request | Body | Answer |
| --- | --- | --- |
| `POST /partners/truoffers/lookup` | `{ phone?, domain?, postcode?, name? }`, phone as `+44…`, domain as a bare host | `200 { stores: [{ id, name, description, address, town, postcode, phone, email, orderUrl, domain, delivery, collection, verified, verificationPhone, ownerName?, ownerEmail? }] }`, an empty list when none fit |
| `POST /partners/truoffers/stores/:id/connect` | `{ businessId, businessName, verifiedPhone }` | The same snapshot as redeeming a code, also when repeated for the same listing. Refused when `verifiedPhone` isn't the number on file (403), or the store is connected to another listing (409) |

`verificationPhone` is the owner's own number, and whoever answers it gets the TruOffers listing. Anyone can sign up to
Foodbell with another shop's details, so Foodbell answers only with stores its staff have confirmed: one by one in the
Foodbell admin (**Site settings → TruOffers → Who runs this shop**), or the ones already trading with
`scripts/truoffersVerifyStores.js`. A confirmation ends when the owner's number or the shop's name, postcode or phone
changes. The snapshot's `store` may also carry `verified`; `false` there stops verification by connection code (Foodbell
doesn't send it today).

**What is mirrored.**
- *Profile:* description, logo, delivery/collection, opening hours and social links fill in. The order
  link becomes the Foodbell site. Name, address, postcode and phone are verified identity: a verified
  listing keeps its own and the Foodbell page lists any differences.
- *Menu:* replaces the items that came from Foodbell (items typed in by the owner stay).
- *Deals:* each deal the owner leaves switched on in Foodbell becomes an offer, created as the owner, so
  plan limits (2 live offers on Free), coupon-code plan gating, the moderation rules and verification holds all
  apply. Once the takeaway is verified they go live without the Free plan's review; a deal a moderator
  rejected goes back to them when it changes. Game prizes,
  automated win-back codes, loyalty and returning-customer deals are never sent. Synced offers can be
  paused on TruOffers but are edited and switched off in Foodbell (the API refuses edits and deletes);
  a deal that stops being published in Foodbell ends here.
- *Orders:* order links carry `utm_source=truoffers&utm_campaign=<offer id or listing>&tro=<click id>`.
  The Foodbell shop keeps that for 7 days and stores it on the order; when the order is done, Foodbell
  sends `order.completed` with the click id, order type and total (no customer details). It shows as
  *Foodbell orders* in Insights and on the Foodbell page.

**Keeping in step.** Foodbell sends `store.updated` (debounced, 30 s) when the menu, deals or details
change, and `store.disconnected`. A cron re-syncs connections not synced for 6 hours, and retries failed syncs
every 30 minutes. Owners and admins (business drawer) can *Sync now*.

**Security.** Both directions are signed with one shared secret: header `x-truoffers-signature:
t=<unix time>,v1=<hex HMAC-SHA256 of "<t>.<METHOD>.<path and query>.<raw body>">`, rejected after 5 minutes.
Codes are stored hashed and work once.

**Setting it up.**
1. Generate a secret: `openssl rand -hex 32`.
2. TruOffers: `FOODBELL_SHARED_SECRET` (or Admin → Settings → Integrations → Foodbell) and
   `FOODBELL_API_URL` (default `https://api.foodbell.co.uk/api`, also in Settings).
3. Foodbell backend: `TRUOFFERS_SHARED_SECRET` (the same value) and `TRUOFFERS_API_URL`, e.g.
   `https://truoffers.co.uk/api`. The Foodbell worker needs Redis (BullMQ) as for its EPOS webhooks.
4. For verification by text: deploy the Foodbell backend and admin that have it, confirm the stores there, then turn on
   *Verify Foodbell customers by text*. TruOffers needs Twilio Verify set up to send the codes.

Until both sides have the secret the Foodbell page says the connection isn't available yet, and Foodbell
sends nothing.

## Social login (Google & Apple)

The login/register pages include "Continue with Google/Apple". The frontend only sends the
provider's **ID token**; the backend verifies it server-side (Google tokeninfo / Apple JWKS via
`jose`) and issues a TruOffers JWT, auto-creating the account on first sign-in.

To activate, create a Google OAuth client ID and/or an Apple Services ID, then set them in **both**
halves — the backend verifies tokens, the frontend renders the buttons:

- **Local dev**: `GOOGLE_CLIENT_ID` / `APPLE_CLIENT_ID` in `backend/.env`, plus
  `NEXT_PUBLIC_GOOGLE_CLIENT_ID` / `NEXT_PUBLIC_APPLE_CLIENT_ID` in `frontend/.env.local`.
- **Production**: `GOOGLE_CLIENT_ID` / `APPLE_CLIENT_ID` in the VPS `.env` (backend), **and** the
  same values in `.env.build` on the build machine (frontend) — they're compiled into the bundle,
  so changing them needs a rebuild, not just a restart.

Until configured, the buttons show a "not configured" notice rather than failing silently.
`GET /api/auth/providers` reports what's enabled.

## Email (Amazon SES)

Emails go out through Amazon SES's v2 API (`backend/src/platform/ses.ts`, signed like the S3 client, no
SDK). Without keys they are only written to the email log in `/admin/notifications`. To turn it on:

1. In the SES console, in the region you'll send from (London is `eu-west-2`), verify the sending
   domain (`truoffers.co.uk`) and add its DKIM records to DNS. Add the SPF and DMARC records SES suggests too.
2. Request production access. Until AWS grants it, SES only delivers to addresses you have verified.
3. Create an IAM user with only `ses:SendEmail` allowed and give it an access key.
4. Set `SES_ACCESS_KEY_ID`, `SES_SECRET_ACCESS_KEY` and `SES_REGION` in the VPS `.env`, or enter them in
   `/admin/settings` (Integrations → Email). The From address is "Emails come from" in Settings
   (`EMAIL_FROM` is the fallback).

A failed send is kept in the email log with SES's reason, e.g. `MessageRejected: Email address is not verified`.
Campaign emails carry `List-Unsubscribe` and one-click `List-Unsubscribe-Post` headers.

## Hardening & best practices in place

- **Security**: helmet headers, rate limiting (100 req/min per IP, 10/min on auth endpoints,
  analytics exempt), JWT-secret guard that refuses to boot production with the dev secret,
  server-side plan-limit enforcement, OAuth tokens verified server-side only.
- **Background jobs** (§22): cron expires ended offers every 10 min, reconciles
  `activeOfferCount` hourly, charges promotion daily rates hourly (deduped to once per 24h),
  and syncs Google reviews nightly (batched to respect Places API quotas).
- **Ops**: `GET /api/health` (DB state, Redis and scraper worker status, uptime — only the DB affects
  `status`), graceful shutdown hooks, `.env.example` files.
- **SEO** (§17.2): `sitemap.xml` (static pages, towns with live offers, their cuisine pages, every takeaway and live offer), `robots.txt` (dashboards
  disallowed), OpenGraph metadata with title template, schema.org Restaurant/Offer JSON-LD on
  business profiles.
- **UX resilience**: branded 404 and error pages, global loading state, stale-token auto-logout
  on 401.

## Environment files

Four files, each on exactly one machine. Every `.example` is committed; every real one is
gitignored.

| File | Lives on | Used by | Holds |
| ---- | -------- | ------- | ----- |
| `backend/.env` | your Mac | local dev API | Mongo URI, dev JWT secret, optional API keys |
| `frontend/.env.local` | your Mac | local dev web | `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SITE_URL` |
| `.env.build` | build machine (Mac/CI) | `build-and-push.sh` | `SITE_URL`, `PLATFORM`, `REGISTRY`, public client IDs — **no secrets** |
| `.env` (repo root) | **VPS only** | `docker compose` / `deploy.sh` | `SITE_DOMAIN`, `SITE_URL`, `JWT_SECRET`, Stripe/API keys |

Every optional key (Stripe, Twilio, Amazon SES, reCAPTCHA, S3, OAuth, Google Places, Anthropic, VAPID, Firebase) degrades
gracefully when blank: the feature switches to mock or template mode rather than crashing. Stripe,
Twilio, Amazon SES and reCAPTCHA keys can also be entered in `/admin/settings` after deploying; a key
saved there wins over the environment. They're encrypted with `SETTINGS_ENCRYPTION_KEY` (or
`JWT_SECRET` when that is blank), so set it once and don't change it.

The split is deliberate: production secrets exist **only** on the VPS, never on your laptop or in CI.

---

# Deploying to the Ubuntu VPS

The whole stack runs as six containers:

- **caddy**: TLS and reverse proxy. It serves the site and proxies `/api/*` to the backend on the
  same origin, so there are no CORS preflights in production.
- **web**: Next.js.
- **api**: NestJS.
- **mongo**: the database.
- **redis**: the website import robot's job queue.
- **worker**: the robot's crawler. It uses the api image with a different entrypoint.

**The VPS never compiles anything.** Images are built on a machine with real RAM (your Mac or
GitHub Actions) and published to GHCR; the VPS only pulls and runs them. A 1GB VPS cannot run
`tsc`/`next build` — it thrashes swap for 20+ minutes or gets OOM-killed — but it runs the
prebuilt containers comfortably in ~400-600MB.

```
  BUILD MACHINE (Mac / GitHub Actions)          VPS (1GB is fine)
  ./build-and-push.sh  ──push──▶  GHCR  ──pull──▶  ./deploy.sh
```

```
                   :443  ┌─────────┐
  browser ──────────────▶│  caddy  │  auto TLS (Let's Encrypt)
                         └────┬────┘
                  /api/*  ┌───┴───┐  everything else
                     ┌────▶  api  │◀──── web (server-side render,
                     │    └───┬───┘       via internal network)
                     │        │
                     │    ┌───▼───┐
                     └────│ mongo │  no published ports — internal only
                          └───────┘
```

## First deployment — do these in order

Steps 1-4 happen **on the VPS**, step 5 **on your Mac**, step 6 back on the VPS. Do not skip
ahead: step 5 needs the architecture from step 1, and Caddy needs DNS from step 2.

### 1. Prepare the VPS

```bash
ssh user@vps

uname -m          # NOTE THIS DOWN. x86_64 -> linux/amd64 | aarch64 -> linux/arm64

# Install Docker
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER" && newgrp docker

# Add swap — 1GB RAM leaves little headroom even just running containers.
# Keep it to 2G: the swapfile lives on the same disk, and these VPS images are
# often only ~10GB. Nothing compiles here, so 2G is plenty.
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

df -h /   # need ~4GB free AFTER the swapfile: images ~1.5GB + Mongo data + room to grow

# Firewall: only SSH + web. Mongo is never published.
sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw --force enable
```

### 2. Point DNS at the VPS

Do this **before** deploying — Caddy cannot issue a TLS certificate for a domain that doesn't
resolve to the box yet. Wait until `dig +short truoffers.co.uk` returns your VPS IP.

```
A    truoffers.co.uk       ->  <VPS_IP>
A    www.truoffers.co.uk   ->  <VPS_IP>
```

No domain yet? Skip this and set `SITE_DOMAIN=:80` / `SITE_URL=http://<VPS_IP>` in step 4 to run
plain HTTP. Switch to the real domain and redeploy later.

### 3. Let the VPS pull from the registry

GHCR packages are **private by default**, so the VPS needs credentials. Create a GitHub token
([Settings → Developer settings → Personal access tokens](https://github.com/settings/tokens)) with
the **`read:packages`** scope, then:

```bash
echo <GITHUB_PAT> | docker login ghcr.io -u rezapr2 --password-stdin
```

Or make the packages public once they exist (GitHub → your profile → Packages →
`truoffers-api` / `truoffers-web` → Package settings → Change visibility), and no login is needed.

### 4. Clone and configure the VPS

```bash
sudo mkdir -p /srv && sudo chown "$USER" /srv
git clone https://github.com/rezapr2/truoffers.git /srv/truoffers
cd /srv/truoffers

cp .env.production.example .env
openssl rand -hex 32          # copy the output into JWT_SECRET
nano .env                     # set SITE_DOMAIN, SITE_URL, JWT_SECRET
```

`JWT_SECRET` is mandatory — the API deliberately refuses to boot in production without a real one.

### 5. Build and publish the images (on your Mac)

```bash
cd ~/Desktop/truoffers
cp .env.build.example .env.build
nano .env.build      # SITE_URL=https://truoffers.co.uk
                     # PLATFORM=  <- the value from step 1 (linux/amd64 for x86_64)

echo <GITHUB_PAT> | docker login ghcr.io -u rezapr2 --password-stdin   # scope: write:packages
./build-and-push.sh
```

> **Architecture matters.** Your Mac is arm64; your VPS is almost certainly x86_64. An arm64 image
> pushes and pulls fine, then fails to start on the VPS with a confusing "exec format error".
> `build-and-push.sh` cross-builds `linux/amd64` by default to prevent this — only change
> `PLATFORM` if step 1 said `aarch64`.

**Prefer not to use your Mac?** Push to `main` and `.github/workflows/build-images.yml` builds both
images on GitHub's native amd64 runners for free, then SSHes to the VPS and runs `./deploy.sh` for
you. Set the repo variable `SITE_URL` first (Settings → Secrets and variables → Actions →
Variables), and the `DEPLOY_HOST` / `DEPLOY_USER` / `DEPLOY_SSH_KEY` secrets described at the top
of that workflow file — the deploy key is restricted on the VPS side to running only `deploy.sh`,
nothing else.

### 6. Deploy and seed (on the VPS)

```bash
cd /srv/truoffers
./deploy.sh --no-git-pull            # nothing to git pull on a fresh clone

docker compose exec api npm run seed:prod                # ONCE, first setup only
docker compose exec api npm run migrate:scraper:prod     # website import robot indexes (idempotent)
```

`deploy.sh` also runs the MVP data migration (`migrate:mvp:prod`) on every deploy. It is idempotent:
it converts a pre-MVP database (verification levels, roles, plans, settings, wallet promotions) once
and does nothing on later runs. In production the seeded staff accounts set up their authenticator
app at their first sign-in; change the seeded passwords straight away.

> **Upgrading an existing database?** Run only the migration, never the seed. If two listings share
> a postcode and name, the migration lists them and stops. Merge or rename them, or rerun with
> `-- --skip-duplicates` to leave the newer listing unindexed until you do.

> **Careful:** `seed:prod` wipes and recreates the seeded collections. Never run it against a
> database holding real customer data.

Visit `https://truoffers.co.uk` — you should get the homepage with seeded offers, and
`https://truoffers.co.uk/api/health` should return `{"status":"ok","db":"connected"}`.

---

## Routine deploys (every release after that)

**Push to `main` and it's live** — `build-images.yml` builds the images, then SSHes to the VPS and
runs `./deploy.sh` automatically. Watch it under the repo's Actions tab.

Prefer to do it by hand (e.g. to control exactly when the VPS restarts)?

```bash
# 1. On your Mac
./build-and-push.sh

# 2. On the VPS
ssh user@vps && cd /srv/truoffers
./deploy.sh          # git pull → pull images → restart → health-check → prune
```

Takes ~30 seconds — it's a download, not a compile. `deploy.sh` fails loudly and prints the API
logs if the health check doesn't pass, so a broken release is never reported as a success.

**Rolling back** — every build is also tagged with its commit sha:

```bash
IMAGE_TAG=sha-a1b2c3d ./deploy.sh
```

### Backups

`backup.sh` writes a gzipped `mongodump` archive and a tarball of the uploaded files (photos, menus,
private verification documents), and keeps the newest 14 of each. Schedule it nightly:

```bash
crontab -e
# 0 3 * * * /srv/truoffers/backup.sh >> /var/log/truoffers-backup.log 2>&1
```

Restore with:

```bash
docker compose exec -T mongo mongorestore --archive --gzip --drop < /var/backups/truoffers/<file>
docker compose exec -T api tar xzf - -C /app/uploads < /var/backups/truoffers/<uploads file>
```

### Operating it

| Task              | Command                                              |
| ----------------- | ---------------------------------------------------- |
| Status            | `docker compose ps`                                  |
| Logs (follow)     | `docker compose logs -f api` (or `web`, `caddy`)     |
| Restart one app   | `docker compose restart api`                         |
| Mongo shell       | `docker compose exec mongo mongosh truoffers`        |
| Stop everything   | `docker compose down` (data survives in volumes)     |
| Health            | `curl https://truoffers.co.uk/api/health`            |
| Robot worker logs | `docker compose logs -f worker` (JSON lines: runId, jobId, domain) |
| Stop the robot    | Emergency stop in `/admin/scraper/jobs`, or `docker compose stop worker` |
| Start rendering   | The render worker starts with the stack (needs a VPS with 4 GB or more); turn on **Render JavaScript-only websites** in scraper settings |

### Troubleshooting

| Symptom | Cause & fix |
| ------- | ----------- |
| `deploy.sh`: "could not pull the images" | Images not published yet (run `./build-and-push.sh`), or the VPS isn't logged in to GHCR (step 3). The script prints the full checklist. |
| Container exits with **"exec format error"** | Architecture mismatch — an arm64 image on an x86_64 VPS. Set `PLATFORM=linux/amd64` in `.env.build` and rebuild. |
| API restarts in a loop | Usually a missing/blank `JWT_SECRET` in the VPS `.env` — the app refuses to boot in production without one. Check `docker compose logs api`. |
| **"dependency mongo failed to start … is unhealthy"** | **Check `df -h /` first.** A full disk is the #1 cause and does not look like one: Mongo can't write its journal, so it shuts down uncleanly and never recovers, and the FTDC thread throws a scary stack trace. See the disk-full row below.<br><br>If there IS free space, Mongo is simply replaying its journal (`docker compose logs mongo` shows `Detected unclean shutdown` + `WT_VERB_RECOVERY_PROGRESS`), which takes minutes on a small VPS. Retrying `deploy.sh` makes it *worse* — each attempt recreates the container mid-recovery. Let it recover alone: `docker compose up -d mongo`, then `docker compose logs -f mongo` until `"Waiting for connections"`, then `./deploy.sh`. |
| **Disk 100% full** (`df -h /` shows `0` available) | Usually Docker build cache and old images, plus an oversized swapfile. Reclaim:<br>`docker builder prune -a -f`<br>`docker compose down && docker system prune -a -f` (**never** `--volumes` — that deletes your database)<br>`sudo du -sh /var/lib/docker /swapfile /var/log \| sort -h`<br>If Mongo won't recover afterwards its files were damaged by the full disk; if the data is expendable: `docker compose down -v && ./deploy.sh && docker compose exec api npm run seed:prod`. `deploy.sh` now refuses to run below 1.5GB free. |
| Site loads but every API call fails | `SITE_URL` in `.env.build` didn't match the live domain, so the wrong URL was baked into the bundle. Rebuild and repush. |
| No TLS certificate | DNS isn't pointing at the VPS yet, or ports 80/443 are firewalled. Check `dig +short <domain>` and `docker compose logs caddy`. |
| Frontend changes don't appear | You restarted instead of rebuilding. `NEXT_PUBLIC_*` is compile-time — rerun `./build-and-push.sh`. |
| CI is green but the site is stale | The `build` job only publishes images to GHCR — it doesn't run `./deploy.sh` by itself. Check the `deploy` job in the same workflow run: if it's missing/skipped, `DEPLOY_HOST`/`DEPLOY_USER`/`DEPLOY_SSH_KEY` secrets aren't set or the push wasn't to `main`. If it ran and failed, its log has the SSH/deploy.sh error. |

### Notes & gotchas

- **`NEXT_PUBLIC_*` are baked in at build time**, not runtime — they come from `SITE_URL` /
  `GOOGLE_CLIENT_ID` in **`.env.build` on the build machine**, not from the VPS's `.env`.
  Changing the domain or a client ID means `./build-and-push.sh` again, then `./deploy.sh` —
  a restart alone will not pick it up.
- **Two env files, two machines**: `.env.build` (build machine — public values only, no secrets)
  and `.env` (VPS — real secrets, never committed). Production secrets never touch your laptop.
- **Mongo publishes no ports**, by design. There's nothing to tunnel to from your laptop — use
  `docker compose exec mongo mongosh truoffers` on the box instead.
- **Sizing**: the prebuilt containers run in roughly 400-600MB, plus Redis (capped at 96MB) and the
  robot worker (capped at 256MB), so 1GB + 2GB swap is workable but tight.
  Nothing compiles on the VPS — that's the whole point of the registry flow. Don't be tempted to
  add a `build:` section back into `docker-compose.yml`; a 1GB box cannot run `tsc`/`next build`.
- **Cron jobs run in-process** (`@nestjs/schedule`) inside the always-on `api` container — offer
  expiry, promotion charges and review sync need no external scheduler. This is why the app wants
  a real server rather than serverless.
