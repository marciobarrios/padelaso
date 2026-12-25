import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import createNextIntlPlugin from "next-intl/plugin";
import { readFile } from "node:fs/promises";
import path from "node:path";

const sourcemapIgnore: string[] = [];

// Proxy PostHog to the region in NEXT_PUBLIC_POSTHOG_HOST: us.i.posthog.com or eu.i.posthog.com
const posthogApiHost = new URL(process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com").hostname;
const posthogAssetHost = posthogApiHost.replace(".i.posthog.com", "-assets.i.posthog.com");

const nextConfig: NextConfig = {
  transpilePackages: ["@padelaso/domain", "@padelaso/data", "@padelaso/i18n"],
  htmlLimitedBots: /.*/,
  reactCompiler: true,
  compiler: {
    // Replays are sent uncompressed (src/instrumentation-client.ts), so leave Sentry's compression
    // worker out of the bundle. Its own excludeReplayWorker option only works with webpack.
    define: { __SENTRY_EXCLUDE_REPLAY_WORKER__: true },
    async runAfterProductionCompile({ distDir }) {
      // Turbopack hashes polyfill filenames, bypassing Sentry's polyfills-* ignore.
      // These generated bundles have no source maps and contain no application code.
      const manifest = JSON.parse(await readFile(path.join(distDir, "build-manifest.json"), "utf8"));
      sourcemapIgnore.push(
        ...manifest.polyfillFiles.map((file: string) => path.join(distDir, file)),
      );
    },
  },
  turbopack: {
    // The full posthog-js also ships session replay, surveys and autocapture, which
    // posthogBrowserPrivacy turns off. If an upgrade moves this file, the build still passes
    // and ships the full library again.
    resolveAlias: { "posthog-js": "posthog-js/dist/module.slim" },
  },
  experimental: {
    optimizePackageImports: ["lucide-react"],
    // Vercel restores this cache between deploys, and Turbopack can then compile the previous
    // build's stylesheet with the new code (MAR-660, vercel/next.js#100326).
    turbopackFileSystemCacheForBuild: false,
  },
  async rewrites() {
    return [
      {
        source: "/ingest/static/:path*",
        destination: `https://${posthogAssetHost}/static/:path*`,
      },
      {
        source: "/ingest/array/:path*",
        destination: `https://${posthogAssetHost}/array/:path*`,
      },
      {
        source: "/ingest/:path*",
        destination: `https://${posthogApiHost}/:path*`,
      },
    ];
  },
  // Required to support PostHog trailing slash API requests
  skipTrailingSlashRedirect: true,
  async headers() {
    return [
      {
        // The consent page grants account access, so it must never be framed.
        source: "/oauth/consent",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
      },
    ],
  },
};

// Reads src/i18n/request.ts: the language for each request, without locale URLs.
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

export default withSentryConfig(withNextIntl(nextConfig), {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  sourcemaps: {
    ignore: sourcemapIgnore,
    disable: !(
      process.env.SENTRY_AUTH_TOKEN &&
      process.env.SENTRY_ORG &&
      process.env.SENTRY_PROJECT
    ),
  },
});
