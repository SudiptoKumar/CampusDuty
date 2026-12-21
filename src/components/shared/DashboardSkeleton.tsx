import { Skeleton } from '@/components/ui/skeleton';
import { PremiumLoadingScreen } from './PremiumLoadingScreen';

export function DashboardSkeleton() {
  return <PremiumLoadingScreen />;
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
