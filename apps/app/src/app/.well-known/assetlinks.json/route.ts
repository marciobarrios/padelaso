import { assetLinks, wellKnownResponse } from "@/lib/app-links";

// Android reads this to verify the app may open shared season links.
export function GET() {
  return wellKnownResponse(assetLinks());
}
