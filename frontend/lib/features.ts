/**
 * Site-wide feature switches.
 *
 * SUPPLIERS_ENABLED: the supplier side (marketplace, supplier pages, "For suppliers", supplier sign-up and pricing)
 * is on hold while we decide what to do with it. Off, every link to it is hidden and /business/suppliers/* redirects
 * to /business (next.config.ts). Existing supplier accounts can still sign in and see their lead inbox. Set to true to bring it all back.
 */
export const SUPPLIERS_ENABLED = false;
