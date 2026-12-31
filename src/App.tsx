import { Suspense, lazy, useEffect, useState } from "react";
import { Toaster } from "@/components/ui/sonner";

import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "@/features/auth";
import { AppShell } from "@/components/layout/AppShell";
import { AuthLoadingScreen } from "@/components/shared/AuthLoadingScreen";
import { useNotifications } from "@/hooks/useNotifications";
import { DashboardSkeleton } from "@/components/shared/DashboardSkeleton";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { OnboardingWizard } from "@/features/onboarding";
import { PendingImportHandler } from "@/features/import/PendingImportHandler";
import { PWAInstallBanner } from "@/components/shared/PWAInstallBanner";
import { useIsUserBlocked, useMaintenanceMode } from "@/hooks/useAdminActions";

import { usePermission } from "@/hooks/usePermission";

// Eagerly loaded auth pages (needed immediately)
import { AuthActionPage, ForgotPasswordPage, LoginPage, SignupPage } from "@/features/auth";

// Lazy loaded feature pages for code-splitting
const BentoDashboard = lazy(() => import("@/features/dashboard/BentoDashboard"));
const ClassroomPage = lazy(() => import("@/features/classroom/ClassroomPage"));
const AgendaPage = lazy(() => import("@/features/agenda/AgendaPage"));
const CalendarPage = lazy(() => import("@/features/calendar/CalendarPage"));
const TimetablePage = lazy(() => import("@/features/timetable/TimetablePage"));
const AttendancePage = lazy(() => import("@/features/attendance/AttendancePage"));
const GradesPage = lazy(() => import("@/features/grades/GradesPage"));
const AddClassPage = lazy(() => import("@/features/timetable/components/AddClassPage").then(m => ({ default: m.AddClassPage })));
const EditClassPage = lazy(() => import("@/features/timetable/components/EditClassPage").then(m => ({ default: m.EditClassPage })));
const OccurrencesPage = lazy(() => import("@/features/timetable/components/OccurrencesPage").then(m => ({ default: m.OccurrencesPage })));
const SubjectsPage = lazy(() => import("@/features/subjects/SubjectsPage"));
const SubjectDetailPage = lazy(() => import("@/features/subjects/SubjectDetailPage").then(m => ({ default: m.SubjectDetailPage })));
const AddSubjectPage = lazy(() => import("@/features/subjects/components/AddSubjectPage").then(m => ({ default: m.AddSubjectPage })));
const EditSubjectPage = lazy(() => import("@/features/subjects/components/EditSubjectPage").then(m => ({ default: m.EditSubjectPage })));
const AnnouncementsPage = lazy(() => import("@/features/announcements/AnnouncementsPage").then(m => ({ default: m.AnnouncementsPage })));
const TeachersPage = lazy(() => import("@/features/teachers/TeachersPage"));
const AddTeacherPage = lazy(() => import("@/features/teachers/components/AddTeacherPage").then(m => ({ default: m.AddTeacherPage })));
const TeacherDetailPage = lazy(() => import("@/features/teachers/TeacherDetailPage").then(m => ({ default: m.TeacherDetailPage })));
const SettingsPage = lazy(() => import("@/features/settings/SettingsPage"));
const ProfilePage = lazy(() => import("@/features/profile").then(m => ({ default: m.ProfilePage })));
const IdCardPage = lazy(() => import("@/features/profile/IdCardPage"));
const PublicProfilePage = lazy(() => import("@/features/profile").then(m => ({ default: m.PublicProfilePage })));
const ImportPage = lazy(() => import("@/features/import/ImportPage"));
const ImportByCodePage = lazy(() => import("@/features/import/ImportByCodePage").then(m => ({ default: m.ImportByCodePage })));
const WhatsNewPage = lazy(() => import("@/features/whats-new").then(m => ({ default: m.WhatsNewPage })));
const AdminPage = lazy(() => import("@/features/admin").then(m => ({ default: m.AdminPage })));
const NotificationDetailPage = lazy(() => import("@/features/notifications/NotificationDetailPage"));
const NotesPage = lazy(() => import("@/features/notes/NotesPage"));
const NoteEditorPage = lazy(() => import("@/features/notes/NoteEditorPage"));
const ExamModePage = lazy(() => import("@/features/exam-mode/ExamModePage"));
const ToolsPage = lazy(() => import("@/features/tools/ToolsPage"));
const ToolAppPage = lazy(() => import("@/features/tools/ToolAppPage"));
const MarketplacePage = lazy(() => import("@/features/marketplace/MarketplacePage"));
const BlockedPage = lazy(() => import("@/pages/BlockedPage"));
const MaintenancePage = lazy(() => import("@/pages/MaintenancePage"));
const PublicPostPage = lazy(() => import("@/features/classroom/PublicPostPage"));
const PostDetailPage = lazy(() => import("@/features/classroom/PostDetailPage"));
const NotFound = lazy(() => import("./pages/NotFound"));
const TwinApp = lazy(() => import("@/twin/TwinApp"));

// Skeleton fallback for lazy routes: reloads and route changes
// show layout-shaped placeholders, never a blank splash.
function PageLoader() {
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setStuck(true), 10000);
    return () => clearTimeout(timer);
  }, []);
  if (stuck) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="w-full max-w-md text-left">
          <h1 className="text-xl font-semibold">This page is taking too long</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Check your connection, then try again.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 min-h-[44px] rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="min-[769px]:pl-64">
      <DashboardSkeleton />
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading, bootError, retryBoot, accessState, signOut } = useAuth();
  const { isAdmin } = usePermission('admin');
  const { data: blockData } = useIsUserBlocked(user?.id);
  const { data: maintenanceMode } = useMaintenanceMode();
  
  // Initialize notifications for logged-in users
  useNotifications();
  
  // Skeleton only while boot runs and no cached user exists.
  // Cached user goes straight home; boot has a hard deadline in
  // AuthProvider, so this can never spin forever.
  if (isLoading && !user) {
    return <AuthLoadingScreen />;
  }

  if (!user && bootError) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="w-full max-w-md text-left">
          <h1 className="text-xl font-semibold">Could not check your account</h1>
          <p className="mt-3 text-sm text-muted-foreground">{bootError}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={retryBoot}
              className="min-h-[44px] rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground"
            >
              Try again
            </button>
            <a
              href="/login"
              className="inline-flex min-h-[44px] items-center rounded-md border px-5 text-sm font-medium"
            >
              Go to sign in
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // Migrated account awaiting a role grant: clear state, not blank.
  if (accessState === 'role_pending') {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold">Account pending approval</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Your account was migrated and is waiting for an admin to assign
            your role. Your data is preserved. Please check back later or
            contact your campus admin.
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-6 min-h-[44px] rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  // Check if user is blocked
  if (blockData?.is_blocked) {
    return <BlockedPage reason={blockData.reason} expiresAt={blockData.expires_at} />;
  }

  // Check maintenance mode (admins bypass)
  if (maintenanceMode && !isAdmin) {
    return <MaintenancePage />;
  }
  
  return (
    <>
      <PendingImportHandler />
      <ErrorBoundary compact label="Profile setup">
        <OnboardingWizard />
      </ErrorBoundary>
      <PWAInstallBanner />
      {children}
    </>
  );
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  
  // For login/signup, allow immediate render - no loading blocker
  // The page content shows immediately while auth state resolves
  if (isLoading) {
    // Return children immediately - login form shows while auth checks in background
    // If user turns out to be logged in, they'll redirect after
    return <>{children}</>;
  }
  
  if (user) {
    return <Navigate to="/" replace />;
  }
  
  return <>{children}</>;
}

function AppRoutes() {
  const location = useLocation();
  return (
    <ErrorBoundary label="This page" resetKey={location.pathname}>
    <Suspense fallback={<PageLoader />}>
      <Routes>
        {/* Auth routes */}
        <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
        <Route path="/forgot-password" element={<PublicRoute><ForgotPasswordPage /></PublicRoute>} />
        <Route path="/signup" element={<PublicRoute><SignupPage /></PublicRoute>} />
        {/* Firebase email action links (verify, reset, recover). No PublicRoute:
            a signed-in user opening the link must still complete the action. */}
        <Route path="/auth/action" element={<AuthActionPage />} />
        
        {/* Protected routes */}
        <Route path="/" element={<ProtectedRoute><TwinApp section="upcoming" /></ProtectedRoute>} />
        <Route path="/legacy/overview" element={<ProtectedRoute><AppShell><BentoDashboard /></AppShell></ProtectedRoute>} />
        <Route path="/classroom" element={<Navigate to="/legacy/classroom" replace />} />
        <Route path="/legacy/classroom" element={<ProtectedRoute><AppShell><ClassroomPage /></AppShell></ProtectedRoute>} />
        <Route path="/classroom/post/:id" element={<ProtectedRoute><PostDetailPage /></ProtectedRoute>} />
        <Route path="/agenda" element={<Navigate to="/calendar?view=agenda" replace />} />
        <Route path="/legacy/agenda" element={<ProtectedRoute><AppShell><AgendaPage /></AppShell></ProtectedRoute>} />
        <Route path="/upcoming" element={<ProtectedRoute><TwinApp section="upcoming" /></ProtectedRoute>} />
        <Route path="/calendar" element={<ProtectedRoute><TwinApp section="calendar" /></ProtectedRoute>} />
        <Route path="/legacy/calendar" element={<ProtectedRoute><AppShell><CalendarPage /></AppShell></ProtectedRoute>} />
        <Route path="/timetable" element={<ProtectedRoute><TwinApp section="timetable" /></ProtectedRoute>} />
        <Route path="/legacy/timetable" element={<ProtectedRoute><AppShell><TimetablePage /></AppShell></ProtectedRoute>} />
        <Route path="/browse" element={<ProtectedRoute><TwinApp section="browse" /></ProtectedRoute>} />
        <Route path="/holidays" element={<ProtectedRoute><TwinApp section="holidays" /></ProtectedRoute>} />
        <Route path="/attachments" element={<ProtectedRoute><TwinApp section="attachments" /></ProtectedRoute>} />
        <Route path="/timetable/add" element={<ProtectedRoute><AddClassPage /></ProtectedRoute>} />
        <Route path="/timetable/edit/:id" element={<ProtectedRoute><EditClassPage /></ProtectedRoute>} />
        <Route path="/timetable/occurrences" element={<ProtectedRoute><OccurrencesPage /></ProtectedRoute>} />
        <Route path="/attendance" element={<ProtectedRoute><TwinApp section="attendance" /></ProtectedRoute>} />
        <Route path="/legacy/attendance" element={<ProtectedRoute><AppShell><AttendancePage /></AppShell></ProtectedRoute>} />
        <Route path="/grades" element={<ProtectedRoute><TwinApp section="grades" /></ProtectedRoute>} />
        <Route path="/legacy/grades" element={<ProtectedRoute><AppShell><GradesPage /></AppShell></ProtectedRoute>} />
        <Route path="/subjects" element={<ProtectedRoute><TwinApp section="subjects" /></ProtectedRoute>} />
        <Route path="/legacy/subjects" element={<ProtectedRoute><AppShell><SubjectsPage /></AppShell></ProtectedRoute>} />
        <Route path="/subjects/add" element={<ProtectedRoute><AddSubjectPage /></ProtectedRoute>} />
        <Route path="/subjects/:id" element={<ProtectedRoute><SubjectDetailPage /></ProtectedRoute>} />
        <Route path="/subjects/:id/edit" element={<ProtectedRoute><EditSubjectPage /></ProtectedRoute>} />
        <Route path="/announcements" element={<ProtectedRoute><AppShell><AnnouncementsPage /></AppShell></ProtectedRoute>} />
        <Route path="/teachers" element={<ProtectedRoute><TwinApp section="teachers" /></ProtectedRoute>} />
        <Route path="/legacy/teachers" element={<ProtectedRoute><AppShell><TeachersPage /></AppShell></ProtectedRoute>} />
        <Route path="/teachers/add" element={<ProtectedRoute><AddTeacherPage /></ProtectedRoute>} />
        <Route path="/teachers/:id" element={<ProtectedRoute><TeacherDetailPage /></ProtectedRoute>} />
        
        
        <Route path="/profile" element={<ProtectedRoute><AppShell><ProfilePage /></AppShell></ProtectedRoute>} />
        <Route path="/id-card" element={<ProtectedRoute><AppShell><IdCardPage /></AppShell></ProtectedRoute>} />
        <Route path="/settings" element={<ProtectedRoute><TwinApp section="settings" /></ProtectedRoute>} />
        <Route path="/legacy/settings" element={<ProtectedRoute><AppShell><SettingsPage /></AppShell></ProtectedRoute>} />
        <Route path="/whats-new" element={<ProtectedRoute><AppShell><WhatsNewPage /></AppShell></ProtectedRoute>} />
        <Route path="/admin" element={<ProtectedRoute><AppShell><AdminPage /></AppShell></ProtectedRoute>} />
        <Route path="/notes" element={<ProtectedRoute><AppShell><NotesPage /></AppShell></ProtectedRoute>} />
        <Route path="/notes/new" element={<ProtectedRoute><NoteEditorPage /></ProtectedRoute>} />
        <Route path="/notes/:id/edit" element={<ProtectedRoute><NoteEditorPage /></ProtectedRoute>} />
        <Route path="/exam-mode" element={<ProtectedRoute><AppShell><ExamModePage /></AppShell></ProtectedRoute>} />
        <Route path="/tools" element={<ProtectedRoute><AppShell><ToolsPage /></AppShell></ProtectedRoute>} />
        <Route path="/tools/:appId" element={<ProtectedRoute><ToolAppPage /></ProtectedRoute>} />
        <Route path="/marketplace" element={<ProtectedRoute><AppShell><MarketplacePage /></AppShell></ProtectedRoute>} />
        <Route path="/notifications/:id" element={<ProtectedRoute><AppShell><NotificationDetailPage /></AppShell></ProtectedRoute>} />
        
        {/* Public profile route - no auth required */}
        <Route path="/u/:username/p/:slug" element={<PublicPostPage />} />
        <Route path="/p/:slug" element={<PublicPostPage />} />
        <Route path="/u/:username" element={<PublicProfilePage />} />
        
        {/* Import shared data routes */}
        <Route path="/import" element={<ImportByCodePage />} />
        <Route path="/import/:token" element={<ImportPage />} />
        
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
    </ErrorBoundary>
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      
      <BrowserRouter>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
