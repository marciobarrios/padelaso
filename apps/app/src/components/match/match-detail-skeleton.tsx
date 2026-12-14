import { MobileShell } from "@/components/layout/mobile-shell";
import { PageHeader } from "@/components/layout/page-header";
import { MatchCardSkeleton } from "@/components/layout/skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export function MatchDetailSkeleton() {
  return (
    <MobileShell>
      <PageHeader
        back
        title={<Skeleton className="h-5 w-48" />}
        action={
          <div className="flex gap-1">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex size-9 items-center justify-center">
                <Skeleton className="size-4 rounded" />
              </div>
            ))}
          </div>
        }
      />
      <div className="max-w-lg mx-auto px-4 py-6 space-y-6" aria-busy="true">
        <MatchCardSkeleton />
        <div className="space-y-4">
          <div className="flex h-7 items-center gap-2 mb-3">
            <Skeleton className="size-5 rounded" />
            <Skeleton className="h-3.5 w-24" />
          </div>
        </div>

        <div>
          <div className="flex h-8 items-center justify-between mb-3">
            <Skeleton className="h-3.5 w-44" />
            <Skeleton className="h-3.5 w-16" />
          </div>
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full rounded-lg" />
            ))}
          </div>
        </div>
      </div>
    </MobileShell>
  );
}
