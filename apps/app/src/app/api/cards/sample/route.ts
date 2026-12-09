import { cardRoute } from "@/cards/card-route";
import { sampleCard } from "@/cards/sample";

const sample = cardRoute(sampleCard);

/** The sample card, for building cards locally. Production never serves it. */
export async function GET(request: Request) {
  if (process.env.NODE_ENV !== "development") return new Response(null, { status: 404 });
  return sample(request);
}
