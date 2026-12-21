import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const appOrigin = "https://app.padelaso.com";

const nextConfig: NextConfig = {
  reactCompiler: true,
  experimental: {
    // Vercel restores this cache between deploys, and Turbopack can then compile the previous
    // build's stylesheet with the new code (MAR-660, vercel/next.js#100326).
    turbopackFileSystemCacheForBuild: false,
  },
  async redirects() {
    return [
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
    return [
      {
        source: "/api/:path*",
        destination: `${appOrigin}/api/:path*`,
      },
    ];
  },
};

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

export default withNextIntl(nextConfig);
