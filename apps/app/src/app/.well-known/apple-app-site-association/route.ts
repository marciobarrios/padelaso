import { appleAppSiteAssociation, wellKnownResponse } from "@/lib/app-links";

// Apple's CDN reads this to let the iOS app open shared season and invite links.
export function GET() {
  return wellKnownResponse(appleAppSiteAssociation());
}
