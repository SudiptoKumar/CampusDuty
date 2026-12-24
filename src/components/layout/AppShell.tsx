import { ReactNode, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { MobileHeader } from './MobileHeader';
import { MobileDrawer } from './MobileDrawer';
import { FAB } from './FAB';
import { BottomNav } from './BottomNav';
import { OfflineBanner } from '@/components/shared/OfflineBanner';
import { useAppStore } from '@/store/appStore';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { useThemeApplicator } from '@/hooks/useThemeApplicator';
import { useAuth } from '@/features/auth/AuthProvider';
import { useQueryClient } from '@tanstack/react-query';
import { startOfflineSync } from '@/lib/offline/sync';

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const isMobile = useIsMobile();
  const location = useLocation();
  const sidebarOpen = useAppStore((state) => state.sidebarOpen);
  const setSidebarOpen = useAppStore((state) => state.setSidebarOpen);
  
  // Apply theme and primary color from profile
  useThemeApplicator();
  const { user, authVerified } = useAuth();
  const queryClient = useQueryClient();
  const userId = user?.id;
  useEffect(() => {
    if (!userId || !authVerified) return;
    // Cleanup removes this user's online listener and backoff
    // timer on sign-out, account switch and unmount, so a queued
    // change can never flush under the next user's session.
    return startOfflineSync(userId, (status) => {
      if (status.pending === 0) {
        void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      }
    });
  }, [userId, authVerified, queryClient]);
  
  // Close sidebar on route change (mobile)
  useEffect(() => {
    if (isMobile) {
      setSidebarOpen(false);
    }
  }, [location.pathname, isMobile, setSidebarOpen]);
  
  // Determine FAB action based on current route
  const getFabConfig = () => {
    const path = location.pathname;
    
    if (path.includes('/subjects')) {
      return { show: true, label: 'Add Subject', action: 'subject' };
    }
    if (path.includes('/timetable')) {
      return { show: true, label: 'Add Class', action: 'class' };
    }
    if (path.includes('/agenda')) {
      return { show: true, label: 'Add Task', action: 'task' };
    }
    if (path.includes('/grades')) {
      return { show: true, label: 'Add Grade', action: 'grade' };
    }
    if (path === '/notes') {
      return { show: true, label: 'Add Note', action: 'note' };
    }
    if (path.includes('/teachers')) {
      return { show: true, label: 'Add Teacher', action: 'teacher' };
    }
    if (path === '/') {
      return { show: true, label: 'Quick Add', action: 'quick' };
    }
    
    return { show: false, label: '', action: '' };
  };
  
  const fabConfig = getFabConfig();

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      {/* Offline Banner */}
      <OfflineBanner />
      
      <div className="flex flex-1 min-h-0">
      {!isMobile && <Sidebar />}
      
      {/* Mobile Drawer */}
      {isMobile && (
        <MobileDrawer 
          open={sidebarOpen} 
          onClose={() => setSidebarOpen(false)} 
        />
      )}
      
      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Mobile Header */}
        {isMobile && <MobileHeader />}
        
        {/* Page Content */}
        <main className="flex-1 overflow-auto" id="main-content">
          <div className="animate-fade-in pb-[calc(84px+env(safe-area-inset-bottom))] md:pb-0">
            {children}
          </div>
        </main>
      </div>
      
      {/* Desktop floating action; mobile uses the bottom-nav centre Add */}
      {!isMobile && fabConfig.show && (
        <FAB action={fabConfig.action} label={fabConfig.label} />
      )}
      {isMobile && (
        <BottomNav
          fabAction={fabConfig.show ? fabConfig.action : 'task'}
          fabLabel={fabConfig.show ? fabConfig.label : 'Add Task'}
        />
      )}
      </div>
    </div>
  );
}
