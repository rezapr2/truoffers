/**
 * White-label ordering platforms the robot recognises even before an admin has recorded a policy for them
 * (spec §2.3). A website on one of these is held for provider review, and an "unknown" policy is created for
 * the admin to decide, instead of the site being crawled as an independent takeaway.
 *
 * Signatures are hosts the platform serves its clients' assets from; they appear in the page's asset tags,
 * structured data or embedded page data.
 */
export interface KnownPlatform {
  name: string;
  assetHosts: string[];
  // Footer wording the recorded policy matches from then on; the platform's name unless given.
  footerPatterns?: string[];
}

export const KNOWN_ORDERING_PLATFORMS: KnownPlatform[] = [
  { name: 'Foodhub', assetHosts: ['foodhub.com', 'foodhub.co.uk'] },
  { name: 'Grub24', assetHosts: ['grub24.co.uk'] },
  // Its sites load their logo and photos from the images.feedmeonline.co.uk bucket, path-style on S3. Their homepage
  // footers never name the platform, so its name would only match takeaways' own websites that link to it.
  { name: 'FeedMeOnline', assetHosts: ['feedmeonline.co.uk'], footerPatterns: [] },
];
