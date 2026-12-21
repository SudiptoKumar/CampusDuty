import { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('empty-state', className)}>
      <div className="mb-4 grid h-16 w-16 place-items-center rounded-[20px] border border-border bg-muted text-muted-foreground">
        {icon}
      </div>
      <h3 className="mb-1 text-lg font-bold tracking-tight">{title}</h3>
      {description && (
        <p className="mb-5 max-w-xs text-sm leading-relaxed text-muted-foreground">{description}</p>
      )}
      {action}
    </div>
  );
}
