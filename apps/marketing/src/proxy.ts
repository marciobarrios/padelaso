import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

// Maps `/en/privacy` to English and `/privacy` to Spanish, both served by the
// `[locale]/privacy` route. It never redirects by browser language (see routing.ts).
export default createMiddleware(routing);

export const config = {
  // Skip the API rewrite to the app, Next internals, files with an extension
  // (sitemap.xml, robots.txt, icon.svg, screenshots) and the share images,
  // whose generated URLs already carry the locale (`/es/opengraph-image`).
  matcher: "/((?!api|_next|_vercel|.*opengraph-image|.*twitter-image|.*\\..*).*)",
};
