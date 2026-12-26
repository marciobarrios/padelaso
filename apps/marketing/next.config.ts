import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { defaultLocale, locales } from "@padelaso/i18n";

const appOrigin = "https://app.padelaso.com";

// Any path that doesn't start with a language, nor belongs to the API, Next or Vercel.
const unprefixedPath = `/:path((?!(?:${locales.join("|")}|api|_next|_vercel)(?:/|$)).*)`;

const nextConfig: NextConfig = {
  reactCompiler: true,
  experimental: {
    // Vercel restores this cache between deploys, and Turbopack can then compile the previous
    // build's stylesheet with the new code (MAR-660, vercel/next.js#100326).
    turbopackFileSystemCacheForBuild: false,
  },
  async redirects() {
    return [
      // Spanish pages have one address, without the language. The share images do carry it.
      { source: `/${defaultLocale}`, destination: "/", permanent: false },
      {
        // A path that starts with a slash would redirect to another site (`//example.com`).
        source: `/${defaultLocale}/:path((?!opengraph-image|twitter-image|[/\\\\]|%2f|%5c).*)`,
        destination: "/:path",
        permanent: false,
      },
      // The share image moved under the locale when the site became bilingual.
      { source: "/opengraph-image", destination: "/es/opengraph-image/share", permanent: false },
      // Paths used to be in Spanish; links to them live in app stores, emails and chats.
      { source: "/privacidad", destination: "/privacy", permanent: true },
      { source: "/asistentes", destination: "/assistants", permanent: true },
      { source: "/asistentes/:path*", destination: "/assistants/:path*", permanent: true },
      { source: "/login", destination: `${appOrigin}/login`, permanent: false },
      {
        source: "/matches/:path*",
        destination: `${appOrigin}/matches/:path*`,
        permanent: false,
      },
      {
        source: "/players/:path*",
        destination: `${appOrigin}/players/:path*`,
        permanent: false,
      },
      {
        source: "/groups/:path*",
        destination: `${appOrigin}/groups/:path*`,
        permanent: false,
      },
      { source: "/stats", destination: `${appOrigin}/stats`, permanent: false },
      {
        source: "/auth/callback",
        destination: `${appOrigin}/auth/callback`,
        permanent: false,
      },
    ];
  },
  async rewrites() {
    // Unprefixed pages are the Spanish ones: `/privacy` is served by `[locale]/privacy`. These
    // rules replace next-intl's proxy, which ran a function on every visit to a static page.
    return {
      // The home page goes first. On Vercel, later rules see an in-site navigation to `/` as
      // `/index.rsc`, and it would get the HTML page, or a 404, instead of the data Next asked for.
      beforeFiles: [{ source: "/", destination: `/${defaultLocale}` }],
      afterFiles: [
        {
          source: "/api/:path*",
          destination: `${appOrigin}/api/:path*`,
        },
        { source: unprefixedPath, destination: `/${defaultLocale}/:path` },
      ],
      fallback: [],
    };
  },
};

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

export default withNextIntl(nextConfig);
