import { NavLink, useLocation } from 'react-router-dom';
import { Home, CalendarDays, LayoutGrid, Grid2x2 } from 'lucide-react';
import { cn } from '@/lib/utils';

const leftItems = [
  { path: '/upcoming', label: 'Upcoming', icon: Home },
  { path: '/calendar', label: 'Calendar', icon: CalendarDays },
];
const rightItems = [
  { path: '/timetable', label: 'Timetable', icon: LayoutGrid },
  { path: '/browse', label: 'Browse', icon: Grid2x2 },
];

/**
 * Premium v2 mobile bottom nav: five symmetrical slots with the
 * raised centre Add button (existing FAB action for the route).
 */
export function BottomNav(_props: { fabAction?: string; fabLabel?: string }) {
  const location = useLocation();

  const renderItem = ({ path, label, icon: Icon }: (typeof leftItems)[number]) => {
    const isActive = location.pathname === path || (path === '/upcoming' && location.pathname === '/');
    return (
      <NavLink
        key={path}
        to={path}
        aria-current={isActive ? 'page' : undefined}
        className={cn(
          'flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-2xl text-[11px] leading-none transition-colors active:scale-95',
          isActive ? 'bg-primary/10 font-bold text-primary' : 'font-medium text-muted-foreground'
        )}
      >
        <Icon className="h-5 w-5" strokeWidth={isActive ? 2.4 : 2} aria-hidden="true" />
        {label}
      </NavLink>
    );
  };

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card px-3 pb-[calc(8px+env(safe-area-inset-bottom))] pt-2 md:hidden"
    >
      <div className="mx-auto grid max-w-md grid-cols-4 items-end gap-1">
        {leftItems.map(renderItem)}
        {rightItems.map(renderItem)}
      </div>
    </nav>
  );
}
