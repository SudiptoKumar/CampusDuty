import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

describe('Dec24 remaining live fails', () => {
  it('poll control exists in classroom composer collapsed and expanded', () => {
    const form = read('src/features/classroom/components/CreatePostForm.tsx');
    // Two entries: always-visible collapsed row + expanded toolbar.
    expect(form.split('/tools/quick-poll?create=1').length - 1).toBe(2);
    expect(form).toContain('aria-label="Create poll"');
    expect(form).toContain('{!expanded && (');
  });

  it('poll control exists in mobile drawer and sidebar menu', () => {
    for (const path of [
      'src/components/layout/MobileDrawer.tsx',
      'src/components/layout/Sidebar.tsx',
    ]) {
      const nav = read(path);
      expect(nav).toContain("path: '/tools/quick-poll', label: 'Quick Poll'");
      // /tools must not double-highlight on sub-tool routes.
      expect(nav).toContain("item.path !== '/tools'");
    }
  });

  it('quick poll create deep link opens create tab', () => {
    const app = read('src/features/tools/apps/poll/QuickPollApp.tsx');
    expect(app).toContain("searchParams.get('create') === '1'");
    expect(app).toContain("setActiveTab('create')");
  });

  it('attendance first-load failure is an error state with retry, not 0 records', () => {
    const page = read('src/features/attendance/AttendancePage.tsx');
    expect(page).toContain('isError && attendance === undefined');
    expect(page).toContain('Attendance could not load');
    expect(page).toContain('onClick={() => void refetch()}');
    expect(page).toContain('aria-label="Loading attendance"');
    // Bad/missing date cannot crash the page into the error boundary.
    expect(page).toContain("Number.isNaN(new Date(record.date).getTime())");
  });

  it('attendance query refetches fresh and retries transient failure', () => {
    const hook = read('src/hooks/useAttendance.ts');
    expect(hook).toContain('staleTime: 0');
    expect(hook).toContain("refetchOnMount: 'always'");
    expect(hook).toContain('retry: 2');
  });

  it('overview attendance never shows stale 0% while loading or on error', () => {
    const dash = read('src/features/dashboard/BentoDashboard.tsx');
    expect(dash).toContain('attendancePending');
    expect(dash).toContain('attendanceLoading || (attendance?.length === 0 && attendanceFetching)');
    expect(dash).toContain('Loading attendance…');
    expect(dash).toContain('Could not load attendance');
    expect(dash).toContain('refetchAttendance');
  });

  it('timetable More options opens a working menu', () => {
    const page = read('src/features/timetable/TimetablePage.tsx');
    expect(page).toContain('<DropdownMenu>');
    expect(page).toContain('aria-label="More options"');
    expect(page).toContain("onSelect={() => navigate('/timetable/add')}");
    expect(page).toContain('onSelect={handleGoToToday}');
    expect(page).toContain("onSelect={() => navigate('/attendance')}");
    // The old inert button had no handler at all.
    expect(page).not.toMatch(/aria-label="More options"\s*\n\s*className="h-10/);
    expect(page.split('DropdownMenuItem className="min-h-11"').length - 1).toBe(5);
  });
});
