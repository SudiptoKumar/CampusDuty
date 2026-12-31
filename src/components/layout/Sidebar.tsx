import { NavLink, useLocation } from 'react-router-dom';
import { 
  LayoutDashboard, 
  CalendarDays, 
  Calendar, 
  Clock, 
  BookOpen, 
  Users,
  Settings,
  LogOut,
  User,
  Bell,
  Shield,
  StickyNote,
  Store,
  ClipboardCheck,
  ChartColumn,
  ShoppingBag,
  Video,
  BarChart3
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/AuthProvider';
import { usePermission } from '@/hooks/usePermission';
import { NotificationPanel } from './NotificationPanel';
import { useUnreadClassroomPosts } from '@/hooks/useUnreadClassroomPosts';
import { useUnreadNotificationCount } from '@/hooks/useAppNotifications';
import { useProfile } from '@/hooks/useProfile';
import { displayNameFromSources, firstName, nameInitials } from '@/lib/display-name';

interface NavItem {
  path: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  requiresAdmin?: boolean;
  showDot?: 'classroom' | 'whats-new';
}

const navItems: NavItem[] = [
  { path: '/upcoming', label: 'Upcoming', icon: LayoutDashboard },
  { path: '/calendar', label: 'Calendar', icon: Calendar },
  { path: '/timetable', label: 'Timetable', icon: Clock },
  { path: '/browse', label: 'Browse', icon: LayoutDashboard },
  { path: '/notes', label: 'Notes', icon: StickyNote },
  { path: '/subjects', label: 'Subjects', icon: BookOpen },
  { path: '/attendance', label: 'Attendance', icon: ClipboardCheck },
  { path: '/grades', label: 'Grades', icon: ChartColumn },
  { path: '/teachers', label: 'Teachers', icon: Users },
  { path: '/tools', label: 'Tools', icon: Store },
  { path: '/tools/study-rooms', label: 'Study Rooms', icon: Video },
  { path: '/tools/quick-poll', label: 'Quick Poll', icon: BarChart3 },
  { path: '/marketplace', label: 'Marketplace', icon: ShoppingBag },
  
  { path: '/legacy/overview', label: 'Overview (legacy)', icon: LayoutDashboard },
  { path: '/legacy/agenda', label: 'Agenda (legacy)', icon: CalendarDays },
  { path: '/legacy/classroom', label: 'Classroom (legacy)', icon: Users, showDot: 'classroom' },
  { path: '/profile', label: 'Profile', icon: User },
  { path: '/whats-new', label: "What's New", icon: Bell, showDot: 'whats-new' },
  { path: '/admin', label: 'Admin Panel', icon: Shield, requiresAdmin: true },
];

export function Sidebar() {
  const location = useLocation();
  const { user, signOut } = useAuth();
  const { isAdmin } = usePermission('cr');
  const { data: profile } = useProfile();
  
  // Get unread counts for notification dots
  const { data: classroomData } = useUnreadClassroomPosts();
  const whatsNewUnread = useUnreadNotificationCount();
  const classroomUnread = classroomData?.unreadCount || 0;
  
  // Filter nav items based on role
  const filteredNavItems = navItems.filter(item => {
    if (item.requiresAdmin && !isAdmin) return false;
    return true;
  });
  
  const hasNotificationDot = (item: NavItem) => {
    if (item.showDot === 'classroom' && classroomUnread > 0) return true;
    if (item.showDot === 'whats-new' && whatsNewUnread > 0) return true;
    return false;
  };
  
  const fullName = displayNameFromSources(user?.user_metadata?.name, profile?.name, user?.email);
  const displayName = firstName(fullName, 'Campus Duty');
  const initials = nameInitials(fullName);

  const itemClass = (isActive: boolean) =>
    cn(
      'group flex h-12 items-center gap-3 rounded-2xl px-3 text-sm font-semibold transition-colors',
      isActive
        ? 'bg-primary text-primary-foreground'
        : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground'
    );
  const tileClass = (isActive: boolean) =>
    cn(
      'grid h-9 w-9 shrink-0 place-items-center rounded-xl transition-colors',
      isActive ? 'bg-white/15' : 'bg-muted group-hover:bg-primary/10 group-hover:text-primary'
    );

  return (
    <aside
      className="hidden w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex"
      aria-label="Main navigation"
    >
      <div className="flex h-[72px] items-center justify-between gap-3 border-b border-sidebar-border px-5">
        <div className="flex min-w-0 items-center gap-3">
          <img src="/logo.svg" width={44} height={44} alt="Campus Duty" className="h-11 w-11 shrink-0 rounded-[22%]" />
          <div className="min-w-0 leading-tight">
            <p className="font-display truncate text-[17px] font-bold text-sidebar-foreground">Campus Duty</p>
            <p className="text-xs text-muted-foreground">Student planner</p>
          </div>
        </div>
        <NotificationPanel />
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Primary navigation">
        {filteredNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = location.pathname === item.path || (item.path !== '/' && item.path !== '/tools' && location.pathname.startsWith(`${item.path}/`));
          const showDot = hasNotificationDot(item);
          return (
            <NavLink
              key={item.path}
              to={item.path}
              aria-current={isActive ? 'page' : undefined}
              className={itemClass(isActive)}
            >
              <span className={tileClass(isActive)}>
                <Icon className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {showDot && !isActive && (
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-destructive" aria-label="Unread updates" />
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="space-y-1 border-t border-sidebar-border p-3">
        <NavLink
          to="/settings"
          aria-current={location.pathname === '/settings' ? 'page' : undefined}
          className={itemClass(location.pathname === '/settings')}
        >
          <span className={tileClass(location.pathname === '/settings')}>
            <Settings className="h-5 w-5" />
          </span>
          <span className="flex-1">Settings</span>
        </NavLink>

        <div className="flex h-12 items-center gap-3 rounded-2xl px-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#0b3d24] text-xs font-bold text-white">
            {initials}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-sidebar-foreground">
            {displayName}
          </span>
          <button
            type="button"
            onClick={() => signOut()}
            aria-label="Sign out"
            title="Sign out"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
          >
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </div>
    </aside>
  );
}
