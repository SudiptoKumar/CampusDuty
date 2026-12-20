import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * One card surface for every premium-pass page: same radius, border,
 * background and shadow everywhere. Pair with equal padding
 * (`p-4 sm:p-5`) and `h-full` inside grids so cards stay symmetrical.
 * Colours come only from the design tokens (card / border / foreground).
 */
export const pageCardClassName =
  'rounded-2xl border border-border bg-card text-card-foreground shadow-sm';

export interface PageHeaderProps {
  /** Lucide icon shown in the square tile. Omit when `leading` is used. */
  icon?: LucideIcon;
  /** Custom leading element (e.g. an avatar) replacing the icon tile. */
  leading?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** Right-aligned actions (buttons); wraps below the title on narrow screens. */
  actions?: ReactNode;
  className?: string;
}

/**
 * Consistent page header: symmetrical icon tile, title, muted description,
 * and actions on the same baseline row on every page.
 */
export function PageHeader({
  icon: Icon,
  leading,
  title,
  description,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-4 gap-y-3',
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        {leading ?? (Icon ? (
          <span
            aria-hidden="true"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm"
          >
            <Icon className="h-5 w-5" />
          </span>
        ) : null)}
        <div className="min-w-0">
          <h1 className="text-2xl font-bold leading-tight tracking-tight text-foreground">
            {title}
          </h1>
          {description ? (
            <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
          ) : null}
        </div>
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  );
}

export default PageHeader;
