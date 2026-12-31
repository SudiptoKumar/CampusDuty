import { forwardRef } from 'react';
import { Menu } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useAppStore } from '@/store/appStore';
import { NotificationPanel } from './NotificationPanel';
import { useAuth } from '@/features/auth/AuthProvider';
import { useProfile } from '@/hooks/useProfile';
import { displayNameFromSources, firstName, nameInitials } from '@/lib/display-name';

const pageTitles: Record<string, string> = {
  '/': 'Upcoming',
  '/upcoming': 'Upcoming',
  '/browse': 'Browse',
  '/legacy/overview': 'Overview',
  '/legacy/agenda': 'Agenda',
  '/legacy/classroom': 'Classroom',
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
  '/tools': 'Tools',
  '/tools/study-rooms': 'Study Rooms',
  '/tools/quick-poll': 'Quick Poll',
};

export const MobileHeader = forwardRef<HTMLElement>((_, ref) => {
  const location = useLocation();
  const setSidebarOpen = useAppStore((state) => state.setSidebarOpen);
  const { user } = useAuth();
  const { data: profile } = useProfile();
  const fullName = displayNameFromSources(user?.user_metadata?.name, profile?.name, user?.email);
  const userFirstName = firstName(fullName, 'Profile');
  const initials = nameInitials(fullName);

  const title = pageTitles[location.pathname] || 'Campus Duty';

  return (
    <header ref={ref} className="sticky top-0 z-40 border-b border-border bg-card">
      <div className="grid h-16 grid-cols-[44px_1fr_auto] items-center gap-3 px-4">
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
          <div className="min-w-0 leading-tight"><h1 className="font-display truncate text-[17px] font-bold">{title}</h1>{location.pathname === '/' && <p className="truncate text-xs text-muted-foreground">{userFirstName}</p>}</div>
        </div>

        <div className="flex items-center justify-self-end">
          <Link
            to="/profile"
            aria-label={`${userFirstName} profile`}
            title={userFirstName}
            className="grid h-11 w-11 place-items-center"
          >
            <span className="grid h-9 w-9 place-items-center rounded-full bg-[#0b3d24] text-xs font-bold text-white">
              {initials}
            </span>
          </Link>
          <div className="grid h-11 w-11 place-items-center">
            <NotificationPanel />
          </div>
        </div>
      </div>
    </header>
  );
});

MobileHeader.displayName = 'MobileHeader';
