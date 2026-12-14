import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";

export function PageHeaderShell({ title }: { title: string }) {
  return (
    <header className="app-header">
      <div className="header-row">
        <h1 className="text-lg font-bold font-heading flex-1 truncate">{title}</h1>
      </div>
    </header>
  );
}

function NavSkeleton() {
  return (
    <nav className="fixed bottom-0 inset-x-0 z-40 border-t-[3px] border-line bg-card pb-[env(safe-area-inset-bottom)]">
      <div className="flex items-center justify-around h-16 max-w-lg mx-auto">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex flex-col items-center gap-1 px-3 py-2">
            <Skeleton className="size-5 rounded" />
            <Skeleton className="h-3 w-8" />
          </div>
        ))}
      </div>
    </nav>
  );
}

export function MobileShellSkeleton({ children, detail = false }: { children?: React.ReactNode; detail?: boolean }) {
  return (
    <div className="flex flex-col min-h-dvh">
      <main className="flex-1 pb-28">{children ?? <HomePageSkeleton />}</main>
      {!detail && <NavSkeleton />}
    </div>
  );
}

export function MatchCardSkeleton() {
  return (
    <Card>
      <CardContent className="space-y-3 p-3.5">
        <Skeleton className="h-3 w-44" />
        {[0, 1].map((row) => (
          <div key={row} className="flex items-center gap-3">
            <Skeleton className="h-8 w-14 rounded-full" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="ml-auto size-8" />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function HomePageSkeleton() {
  return (
    <div>
      <div className="app-header mb-6">
        <div className="header-row">
          <Skeleton className="h-14 w-48 bg-white/25" />
        </div>
      </div>
      <div className="max-w-lg mx-auto px-4">
        <div className="space-y-2 mb-3">
          <Skeleton className="h-3 w-20" />
        </div>
        <div className="space-y-6">
          {Array.from({ length: 3 }).map((_, i) => (
            <MatchCardSkeleton key={i} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function MatchesListSkeleton() {
  return (
    <div className="max-w-lg mx-auto px-4 py-4 space-y-3">
      {Array.from({ length: 4 }).map((_, i) => (
        <MatchCardSkeleton key={i} />
      ))}
    </div>
  );
}

export function PlayerListSkeleton() {
  return (
    <div className="space-y-3 p-4">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-xl border-2 px-4 py-3">
          <Skeleton className="size-9 rounded-full" />
          <Skeleton className="h-4 w-28" />
        </div>
      ))}
    </div>
  );
}

export function StatsPageSkeleton() {
  return (
    <div className="mx-auto max-w-lg space-y-5 px-4" aria-busy="true">
      <div className="stats-controls space-y-4 pb-6 pt-1">
        <div className="flex gap-3">
          <Skeleton className="h-11 flex-2 rounded-full bg-white/25" />
          <Skeleton className="h-11 flex-1 rounded-full bg-white/25" />
        </div>
        <Skeleton className="h-12 w-full rounded-full bg-white/25" />
        <div className="grid grid-cols-2 gap-3">
          <Skeleton className="h-19 rounded-lg bg-white/25" />
          <Skeleton className="h-19 rounded-lg bg-white/25" />
        </div>
      </div>
      <Skeleton className="h-36 rounded-xl" />
      {Array.from({ length: 5 }, (_, i) => (
        <Skeleton className="h-20 rounded-xl" key={i} />
      ))}
    </div>
  );
}
