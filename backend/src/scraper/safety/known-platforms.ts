/**
 * White-label ordering platforms the robot recognises even before an admin has recorded a policy for them
 * (spec §2.3). A website on one of these is held for provider review, and an "unknown" policy is created for
 * the admin to decide, instead of the site being crawled as an independent takeaway.
 *
 * Signatures are hosts the platform serves its clients' assets from; they appear in the page's asset tags and
 * styles, structured data or embedded page data. Where the platform signs its clients' footers, that wording too.
 */
export interface KnownPlatform {
  name: string;
  assetHosts: string[];
  // Footer wording that names the platform as the site's host. Without it, the footer isn't used to recognise the
  // platform, and the recorded policy matches the platform's name from then on.
  footerPatterns?: string[];
  // Hosts its clients' own logos are served from, when that isn't the client's website. The robot takes a client's
  // logo from these, and nothing else, once an admin has allowed the platform (CrawlGateService.platformLogos).
  logoHosts?: string[];
}

export const KNOWN_ORDERING_PLATFORMS: KnownPlatform[] = [
  { name: 'Foodhub', assetHosts: ['foodhub.com', 'foodhub.co.uk'], logoHosts: ['assets.foodhub.com'] },
  { name: 'Grub24', assetHosts: ['grub24.co.uk'] },
  // Its sites load their logo and photos from the images.feedmeonline.co.uk bucket, path-style on S3. Their homepage
  // footers never name the platform, so its name would only match takeaways' own websites that link to it.
  { name: 'FeedMeOnline', assetHosts: ['feedmeonline.co.uk'], footerPatterns: [], logoHosts: ['images.feedmeonline.co.uk'] },
  // Its clients' footers say "Powered by Mealzo" and show a payment logo from its image host. mealzo.co.uk itself is
  // its marketplace, which takeaways link to from their own websites, so neither that host nor the bare name counts.
  { name: 'Mealzo', assetHosts: ['images.mealzo.co.uk'], footerPatterns: ['Powered by Mealzo'] },
  // Its clients' sites keep every asset on their own domain, but each page names the platform's API host in a
  // dns-prefetch link and signs its footer "OrderYOYO © 2026".
  { name: 'OrderYoyo', assetHosts: ['oyyservices.com'], footerPatterns: ['OrderYOYO ©'] },
];
