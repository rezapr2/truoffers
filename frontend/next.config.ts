import type { NextConfig } from "next";
import { SUPPLIERS_ENABLED } from "./lib/features";
import { MOVED_TOWNS } from "./lib/moved-towns";

const nextConfig: NextConfig = {
  // Emits .next/standalone with a minimal server.js so the production image
  // ships without node_modules. See the Docker stage in ./Dockerfile.
  output: "standalone",
  // Titles, descriptions and canonical tags go in <head> for everyone. By default Next streams them into <body> on pages
  // rendered per request, for all but a list of bots that leaves out Googlebot: SEO checkers then report them missing,
  // and a canonical tag only counts in <head>. The pages wait for the same data anyway.
  htmlLimitedBots: /.*/,
  // React's <ViewTransition>: pages crossfade and an offer's label morphs from the list into the offer page.
  // Browsers without the View Transitions API just navigate; "reduce motion" turns it off (globals.css).
  experimental: {
    viewTransition: true,
  },
  // The service worker must never be cached, or a fix to it would take days to reach installed apps
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // 301 rather than the 308 that `permanent` sends
      ...Object.entries(MOVED_TOWNS).map(([from, to]) => ({ source: `/takeaways/${from}/:path*`, destination: `/takeaways/${to}`, statusCode: 301 as const })),
      // Pricing and the supplier marketplace moved into the For business area
      { source: "/pricing", destination: "/business/pricing", permanent: true },
      { source: "/suppliers", destination: "/business/suppliers", permanent: true },
      { source: "/suppliers/:slug", destination: "/business/suppliers/:slug", permanent: true },
      // The supplier side is on hold (lib/features.ts): its pages send people to For business, temporarily
      ...(SUPPLIERS_ENABLED
        ? []
        : [
            { source: "/business/suppliers", destination: "/business", permanent: false },
            { source: "/business/suppliers/:path*", destination: "/business", permanent: false },
          ]),
    ];
  },
};

export default nextConfig;
