import { Skeleton } from '@/components/ui/skeleton';

/**
 * Route-level fallback while a lazy page chunk loads, and the
 * dashboard's own loading state. This used to render the brand
 * splash, so reloads showed splash, then splash again, then the
 * page: a long blank-feeling wait with no skeleton. It now
 * mirrors the app layout (header, summary card, list rows) at a
 * phone-first width so content replaces it without a jump.
 */
export function DashboardSkeleton() {
  return (
    <div
      className="mx-auto w-full max-w-3xl space-y-4 px-5 py-6 md:px-8 md:py-8" data-skeleton-width="768"
      role="status"
      aria-label="Loading"
      data-testid="dashboard-skeleton"
    >
      <div className="flex items-center gap-3" aria-hidden="true">
        <Skeleton className="h-10 w-10 rounded-xl shrink-0" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-24" />
        </div>
        <Skeleton className="h-10 w-10 rounded-full shrink-0" />
      </div>
      <Skeleton className="h-28 w-full rounded-2xl" aria-hidden="true" />
      <div className="grid grid-cols-3 gap-3" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-20 rounded-2xl" />
        ))}
      </div>
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="flex gap-3 rounded-2xl border border-border bg-card p-4"
          aria-hidden="true"
        >
          <Skeleton className="h-11 w-11 rounded-full shrink-0" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
            <div className="flex gap-2 pt-1">
              <Skeleton className="h-6 flex-1 rounded-lg" />
              <Skeleton className="h-6 flex-1 rounded-lg" />
              <Skeleton className="h-6 flex-1 rounded-lg" />
              <Skeleton className="h-6 flex-1 rounded-lg" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function CardSkeleton({ className = '' }: { className?: string }) {
  return (
    <div className={`surface-card p-4 space-y-3 ${className}`}>
      <div className="flex items-center gap-3">
        <Skeleton className="h-10 w-10 rounded-lg shimmer" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-3/4 shimmer" />
          <Skeleton className="h-3 w-1/2 shimmer" />
        </div>
      </div>
      <Skeleton className="h-16 w-full rounded-lg shimmer" />
    </div>
  );
}

export function StatSkeleton() {
  return (
    <div className="flex flex-col items-center p-3 rounded-xl bg-muted/30">
      <Skeleton className="w-9 h-9 rounded-lg mb-2 shimmer" />
      <Skeleton className="h-5 w-8 mb-1 shimmer" />
      <Skeleton className="h-2 w-12 shimmer" />
    </div>
  );
}

export function ListItemSkeleton() {
  return (
    <div className="flex items-center gap-3 p-3 rounded-xl">
      <Skeleton className="h-9 w-9 rounded-lg shimmer" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-4 w-3/4 shimmer" />
        <Skeleton className="h-3 w-1/2 shimmer" />
      </div>
    </div>
  );
}
