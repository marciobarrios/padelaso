import SharedLinkPage, { generateMetadata as sharedLinkMetadata } from "../../compartido/[tipo]/page";

// A shared Wrapped image's link (MAR-497) lands here rather than under
// /compartido/, which installed apps claim: the Wrapped is web-only for now.
// Same landing as the other shared cards.

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const params = Promise.resolve({ tipo: "wrapped" });

export function generateMetadata({ searchParams }: Props) {
  return sharedLinkMetadata({ params, searchParams });
}

export default function SharedWrappedPage({ searchParams }: Props) {
  return SharedLinkPage({ params, searchParams });
}
