import { forwardRef } from 'react';
import { Menu } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAppStore } from '@/store/appStore';
import { NotificationPanel } from './NotificationPanel';

const pageTitles: Record<string, string> = {
  '/': 'Overview',
  '/agenda': 'Agenda',
  '/calendar': 'Calendar',
  '/timetable': 'Timetable',
  '/grades': 'Grades',
  '/subjects': 'Subjects',
  '/attendance': 'Attendance',
  '/teachers': 'Teachers',
  '/analytics': 'Analytics',
  '/settings': 'Settings',
  '/profile': 'Profile',
  '/exam-mode': 'Exam Mode',
  '/announcements': 'Announcements',
  '/classroom': 'Classroom',
  '/notes': 'Notes',
  '/tools': 'Mini Store',
};

export const MobileHeader = forwardRef<HTMLElement>((_, ref) => {
  const location = useLocation();
  const setSidebarOpen = useAppStore((state) => state.setSidebarOpen);

  const title = pageTitles[location.pathname] || 'Campus Duty';

  return (
    <header ref={ref} className="sticky top-0 z-40 border-b border-border bg-card">
      <div className="grid h-16 grid-cols-[44px_1fr_44px] items-center gap-3 px-4">
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          className="grid h-11 w-11 place-items-center rounded-2xl border border-border bg-background transition-colors hover:bg-muted"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex min-w-0 items-center justify-center gap-2.5">
          <img
            src="/logo.svg"
            width={36}
            height={36}
            alt=""
            aria-hidden="true"
            className="h-9 w-9 shrink-0 rounded-[22%]"
          />
          <h1 className="font-display truncate text-[17px] font-bold">{title}</h1>
        </div>

        <div className="grid h-11 w-11 place-items-center justify-self-end">
          <NotificationPanel />
        </div>
      </div>
    </header>
  );
});

MobileHeader.displayName = 'MobileHeader';
