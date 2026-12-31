import { NavLink, useLocation } from 'react-router-dom';
import { StickyNote } from 'lucide-react';
import { 
  LayoutDashboard, 
  CalendarDays, 
  Calendar, 
  Clock, 
  BookOpen, 
  Users,
  Settings,
  User,
  Bell,
  Shield,
  Store,
  ShoppingBag,
  ClipboardCheck,
  ChartColumn,
  Video,
  BarChart3
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePermission } from '@/hooks/usePermission';
import { useUnreadClassroomPosts } from '@/hooks/useUnreadClassroomPosts';
import { useUnreadNotificationCount } from '@/hooks/useAppNotifications';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';

interface NavItem {
  path: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  requiresCR?: boolean;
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
  { path: '/settings', label: 'Settings', icon: Settings },
];

interface MobileDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function MobileDrawer({ open, onClose }: MobileDrawerProps) {
  const location = useLocation();
  const { isCR, isAdmin } = usePermission('cr');
  
  // Get unread counts for notification dots
  const { data: classroomData } = useUnreadClassroomPosts();
  const whatsNewUnread = useUnreadNotificationCount();
  const classroomUnread = classroomData?.unreadCount || 0;
  
  // Filter nav items based on role
  const filteredNavItems = navItems.filter(item => {
    if (item.requiresAdmin && !isAdmin) return false;
    if (item.requiresCR && !isCR) return false;
    return true;
  });
  
  const hasNotificationDot = (item: NavItem) => {
    if (item.showDot === 'classroom' && classroomUnread > 0) return true;
    if (item.showDot === 'whats-new' && whatsNewUnread > 0) return true;
    return false;
  };
  
  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent side="left" className="w-72 p-0 bg-sidebar border-sidebar-border flex flex-col overflow-hidden">
        <SheetHeader className="flex h-[72px] shrink-0 flex-row items-center justify-between border-b border-sidebar-border px-5">
          <div className="flex items-center gap-3">
            <img src="/logo.svg" width={44} height={44} alt="Campus Duty" className="h-11 w-11 rounded-[22%]" />
            <div className="text-left leading-tight">
              <SheetTitle className="font-display text-[17px] font-bold text-sidebar-foreground">
                Campus Duty
              </SheetTitle>
              <p className="text-xs text-muted-foreground">Student planner</p>
            </div>
          </div>
        </SheetHeader>
        
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {filteredNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.path || (item.path !== '/' && item.path !== '/tools' && location.pathname.startsWith(`${item.path}/`));
            const showDot = hasNotificationDot(item);
            
            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={onClose}
                className={cn(
                  'flex h-12 items-center gap-3 rounded-2xl px-3 text-sm font-semibold transition-colors',
                  isActive
                    ? 'bg-primary text-primary-foreground'
                    : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground'
                )}
              >
                <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-xl', isActive ? 'bg-white/15' : 'bg-muted')}>
                  <Icon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {/* Single notification dot on right side */}
                {showDot && !isActive && (
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-destructive" aria-label="Unread updates" />
                )}
              </NavLink>
            );
          })}
        </nav>
      </SheetContent>
    </Sheet>
  );
}
