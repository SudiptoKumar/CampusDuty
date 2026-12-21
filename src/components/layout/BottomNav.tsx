import { NavLink, useLocation } from 'react-router-dom';
import { LayoutGrid, ListChecks, CalendarDays, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FAB } from './FAB';

const leftItems = [
  { path: '/', label: 'Overview', icon: LayoutGrid },
  { path: '/agenda', label: 'Agenda', icon: ListChecks },
];
const rightItems = [
  { path: '/timetable', label: 'Timetable', icon: CalendarDays },
  { path: '/classroom', label: 'Classroom', icon: Users },
];

/**
 * Premium v2 mobile bottom nav: five symmetrical slots with the
 * raised centre Add button (existing FAB action for the route).
 */
export function BottomNav({ fabAction, fabLabel }: { fabAction: string; fabLabel: string }) {
  const location = useLocation();

  const renderItem = ({ path, label, icon: Icon }: (typeof leftItems)[number]) => {
    const isActive = location.pathname === path;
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
      <div className="mx-auto grid max-w-md grid-cols-5 items-end gap-1">
        {leftItems.map(renderItem)}
        <div className="flex justify-center">
          <FAB action={fabAction} label={fabLabel} variant="nav" />
        </div>
        {rightItems.map(renderItem)}
      </div>
    </nav>
  );
}
