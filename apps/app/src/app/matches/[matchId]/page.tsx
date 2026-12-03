import { MatchDetailContent } from "./content";

// The page has no server data: the match loads client-side through SWR, behind
// loading.tsx's skeleton. It renders per request like every page, because the
// root layout reads the visitor's language (MAR-319).
export default async function MatchDetailPage({
  params,
}: {
  params: Promise<{ matchId: string }>;
}) {
  const { matchId } = await params;
  return <MatchDetailContent matchId={matchId} />;
}
