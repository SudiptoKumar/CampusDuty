import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  CalendarDays,
  NotebookPen,
  ChartColumn,
  MapPin,
  Flame,
  Clock,
} from 'lucide-react';
import { addDays, format } from 'date-fns';
import { useProfile } from '@/hooks/useProfile';
import { usePermission } from '@/hooks/usePermission';
import { useClasses } from '@/hooks/useClasses';
import { useTasks } from '@/hooks/useTasks';
import { useSubjects } from '@/hooks/useSubjects';
import { useAttendance, calculateAttendanceStats } from '@/hooks/useAttendance';
import { useCurrentTimeUpdate, timeToMinutes, formatTimeDisplay } from '@/hooks/useCurrentTimeUpdate';
import { DashboardSkeleton, ErrorBoundary } from '@/components/shared';
import { useNewNotificationSound } from '@/hooks/useNewNotificationSound';
import {
  PendingEventsTile,
  ClassroomInboxTile,
  StickyNotesTile,
  YearProgressTile,
  WeekScheduleList,
  MonthProgressTile,
  ExamCountdownTile,
} from './components/bento';
import { cn } from '@/lib/utils';
import { useAuth } from '@/features/auth/AuthProvider';
import { displayNameFromSources, firstName as getFirstName } from '@/lib/display-name';
import { PlannerOverview } from '@/features/planner/PlannerOverview';

function getGreeting(hour: number) {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

const quickActions = [
  { label: 'Add task', to: '/agenda', icon: Plus },
  { label: 'Timetable', to: '/timetable', icon: CalendarDays },
  { label: 'Notes', to: '/notes', icon: NotebookPen },
  { label: 'Grades', to: '/grades', icon: ChartColumn },
];

const STREAK_MILESTONES = [7, 14, 30, 60, 100, 180, 365];

export function BentoDashboard() {
  const { user } = useAuth();
  const { data: profile, isLoading: profileLoading, error: profileError, refetch: refetchProfile } = useProfile();
  const { isLoading: roleLoading } = usePermission('student');
  const { data: classes } = useClasses();
  const { data: tasks, error: tasksError, refetch: refetchTasks } = useTasks();
  const { data: subjects } = useSubjects();
  const { data: attendance, isLoading: attendanceLoading, isFetching: attendanceFetching, isError: attendanceError, refetch: refetchAttendance } = useAttendance();
  // Cached empty list + in-flight refetch is still loading, not 0%.
  const attendancePending = attendanceLoading || (attendance?.length === 0 && attendanceFetching);
  // 1s tick drives the hero countdown.
  const { timestamp } = useCurrentTimeUpdate(1000);

  useNewNotificationSound();

  const now = useMemo(() => new Date(timestamp), [timestamp]);
  const dayOfWeek = now.getDay();

  const todayClasses = useMemo(
    () =>
      (classes ?? [])
        .filter((c) => c.day === dayOfWeek)
        .sort((a, b) => timeToMinutes(a.start_time) - timeToMinutes(b.start_time)),
    [classes, dayOfWeek]
  );

  // Next class: ongoing/upcoming today, otherwise the first class in the
  // coming week. Start/end are real Date objects for the countdown.
  const nextClass = useMemo(() => {
    const at = (base: Date, time: string) => {
      const [h, m] = time.split(':').map(Number);
      const d = new Date(base);
      d.setHours(h, m, 0, 0);
      return d;
    };
    for (let offset = 0; offset <= 7; offset++) {
      const date = addDays(now, offset);
      const dayClasses = (classes ?? [])
        .filter((c) => c.day === date.getDay())
        .sort((a, b) => timeToMinutes(a.start_time) - timeToMinutes(b.start_time));
      for (const classItem of dayClasses) {
        const start = at(date, classItem.start_time);
        let end = at(date, classItem.end_time);
        if (end <= start) end = addDays(end, 1); // crosses midnight
        if (end > now) return { classItem, start, end, isToday: offset === 0 };
      }
    }
    return null;
  }, [classes, now]);

  if (profileLoading || roleLoading) {
    return <DashboardSkeleton />;
  }

  const loadError = profileError ?? tasksError;
  if (loadError) {
    return (
      <div className="mx-auto max-w-md p-6 text-center" role="alert">
        <h1 className="text-xl font-semibold">Dashboard could not load</h1>
        <p className="mt-3 text-sm text-muted-foreground">{loadError.message}</p>
        <button
          type="button"
          onClick={() => { void refetchProfile(); void refetchTasks(); }}
          className="mt-6 min-h-[44px] rounded-2xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
        >
          Try again
        </button>
      </div>
    );
  }

  const firstName = getFirstName(displayNameFromSources(user?.user_metadata?.name, profile?.name));
  const pendingTaskCount = (tasks ?? []).filter((t) => !t.is_completed).length;
  const subjectOf = (subjectId: string) => subjects?.find((s) => s.id === subjectId);

  const doneToday = todayClasses.filter((c) => {
    const end = timeToMinutes(c.end_time);
    const start = timeToMinutes(c.start_time);
    const effectiveEnd = end < start ? end + 1440 : end;
    return effectiveEnd <= now.getHours() * 60 + now.getMinutes();
  }).length;
  const todayPercent = todayClasses.length
    ? Math.round((doneToday / todayClasses.length) * 100)
    : 0;

  const nextSubject = nextClass ? subjectOf(nextClass.classItem.subject_id) : undefined;
  const isOngoing = !!nextClass && nextClass.start <= now;
  const countdownTarget = nextClass ? (isOngoing ? nextClass.end : nextClass.start) : null;
  const secondsLeft = countdownTarget
    ? Math.max(0, Math.floor((countdownTarget.getTime() - now.getTime()) / 1000))
    : 0;
  const countdown =
    secondsLeft >= 86400
      ? [
          { value: Math.floor(secondsLeft / 86400), label: 'Days' },
          { value: Math.floor((secondsLeft % 86400) / 3600), label: 'Hour' },
          { value: Math.floor((secondsLeft % 3600) / 60), label: 'Min' },
        ]
      : [
          { value: Math.floor(secondsLeft / 3600), label: 'Hour' },
          { value: Math.floor((secondsLeft % 3600) / 60), label: 'Min' },
          { value: secondsLeft % 60, label: 'Sec' },
        ];

  const attendanceStats = calculateAttendanceStats(attendance ?? []);
  const attendanceRate = attendanceStats.total > 0 ? Math.round(attendanceStats.rate) : 0;
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(now, i - 6);
    const key = format(date, 'yyyy-MM-dd');
    const records = (attendance ?? []).filter((a) => a.date?.slice(0, 10) === key);
    const stats = calculateAttendanceStats(records);
    return { key, label: format(date, 'EEE'), rate: records.length ? stats.rate : null };
  });

  const streak = profile?.visit_streak ?? 0;
  const nextMilestone = STREAK_MILESTONES.find((m) => m > streak) ?? streak;
  const streakPercent = nextMilestone ? Math.min(100, Math.round((streak / nextMilestone) * 100)) : 100;

  const ringCircumference = 2 * Math.PI * 32;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-5 py-6 md:px-8 md:py-8">
      {/* Greeting */}
      <div>
        <h1 className="font-display text-3xl font-bold leading-tight">
          {getGreeting(now.getHours())}, {firstName}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {format(now, 'EEEE, d MMMM yyyy')} · {todayClasses.length}{' '}
          {todayClasses.length === 1 ? 'class' : 'classes'} today · {pendingTaskCount} pending{' '}
          {pendingTaskCount === 1 ? 'task' : 'tasks'}
        </p>
      </div>

      <PlannerOverview />

      {/* Next class hero */}
      <section className="cd-hero p-5" aria-label="Next class">
        {nextClass ? (
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-emerald-200">
                {isOngoing ? 'Now in class' : nextClass.isToday ? 'Next class' : `Next class · ${format(nextClass.start, 'EEEE')}`}
              </p>
              <h2 className="font-display mt-2 truncate text-2xl font-bold">
                {nextSubject?.name ?? 'Class'}
              </h2>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-emerald-50/85">
                <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {nextClass.classItem.room || nextSubject?.room || 'Room not set'} ·{' '}
                  {formatTimeDisplay(nextClass.classItem.start_time)} -{' '}
                  {formatTimeDisplay(nextClass.classItem.end_time)}
                </span>
              </p>
              <div className="mt-4 flex gap-2" aria-label={isOngoing ? 'Time remaining' : 'Starts in'}>
                {countdown.map(({ value, label }) => (
                  <div
                    key={label}
                    className="w-16 rounded-2xl border border-white/15 bg-white/10 py-2 text-center"
                  >
                    <span className="block text-xl font-bold tabular-nums">
                      {String(value).padStart(2, '0')}
                    </span>
                    <span className="text-xs text-emerald-200">{label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="shrink-0 text-center">
              <div className="relative h-[76px] w-[76px]">
                <svg viewBox="0 0 76 76" className="h-full w-full" role="img" aria-label={`${todayPercent}% of today's classes done`}>
                  <circle cx="38" cy="38" r="32" fill="none" strokeWidth="8" className="stroke-white/20" />
                  <circle
                    cx="38"
                    cy="38"
                    r="32"
                    fill="none"
                    strokeWidth="8"
                    strokeLinecap="round"
                    className="stroke-emerald-400"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringCircumference * (1 - todayPercent / 100)}
                    transform="rotate(-90 38 38)"
                  />
                </svg>
                <span className="absolute inset-0 grid place-items-center font-display text-base font-bold tabular-nums">
                  {todayPercent}%
                </span>
              </div>
              <p className="mt-1 text-xs text-emerald-200">Today done</p>
            </div>
          </div>
        ) : (
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-emerald-200">Next class</p>
            <h2 className="font-display mt-2 text-2xl font-bold">No classes scheduled</h2>
            <p className="mt-1 text-sm text-emerald-50/85">
              Add your timetable and your next class will appear here.
            </p>
            <Link
              to="/timetable/add"
              className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-white px-4 text-sm font-bold text-emerald-950"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add class
            </Link>
          </div>
        )}
      </section>

      {/* Quick actions */}
      <section aria-label="Quick actions">
        <h2 className="font-display mb-3 text-lg font-bold">Quick actions</h2>
        <div className="grid grid-cols-4 gap-3">
          {quickActions.map(({ label, to, icon: Icon }) => (
            <Link
              key={label}
              to={to}
              className="cd-card flex flex-col items-center px-1 py-3.5 text-center transition-colors hover:border-primary/40"
            >
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-primary/10 text-primary">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="mt-2 text-xs font-semibold">{label}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Attendance + streak */}
      <div className="grid grid-cols-2 gap-3">
        <section className="cd-card min-w-0 p-4" aria-label="Attendance">
          <h3 className="text-sm font-semibold text-muted-foreground">Attendance</h3>
          <p className="font-display mt-1.5 text-3xl font-extrabold tabular-nums">
            {attendancePending || (attendanceError && attendance === undefined) ? '—' : `${attendanceRate}%`}
          </p>
          <p className="text-xs text-muted-foreground">
            {attendancePending
              ? 'Loading attendance…'
              : attendanceError && attendance === undefined
                ? 'Could not load attendance'
                : attendanceStats.total > 0
                  ? `${attendanceStats.present} of ${attendanceStats.total} classes present`
                  : 'No attendance recorded yet'}
          </p>
          {attendanceError && attendance === undefined && (
            <button type="button" onClick={() => void refetchAttendance()} className="mt-2 min-h-11 text-xs font-semibold text-primary">
              Try again
            </button>
          )}
          <div className="mt-3 flex h-14 items-end gap-2" aria-hidden="true">
            {last7Days.map((day) => (
              <div
                key={day.key}
                title={`${day.label}${day.rate === null ? '' : ` ${Math.round(day.rate)}%`}`}
                className={cn(
                  'flex-1 rounded-t-md rounded-b-sm',
                  day.rate !== null && day.rate >= 75 ? 'bg-primary' : 'bg-primary/15'
                )}
                style={{ height: `${day.rate === null ? 14 : Math.max(14, day.rate)}%` }}
              />
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Last 7 days</p>
        </section>

        <section className="cd-card min-w-0 p-4" aria-label="Study streak">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-muted-foreground">Study streak</h3>
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-400">
              <Flame className="h-5 w-5" aria-hidden="true" />
            </span>
          </div>
          <p className="font-display mt-1.5 text-3xl font-extrabold tabular-nums">
            {streak} {streak === 1 ? 'day' : 'days'}
          </p>
          <p className="text-xs text-muted-foreground">
            {profile?.total_visits ?? 0} total visits
          </p>
          <div
            className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={streakPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Progress to ${nextMilestone}-day streak`}
          >
            <div className="h-full rounded-full bg-primary" style={{ width: `${streakPercent}%` }} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {nextMilestone > streak
              ? `${nextMilestone - streak} ${nextMilestone - streak === 1 ? 'day' : 'days'} to ${nextMilestone}-day streak`
              : 'Top streak milestone reached'}
          </p>
        </section>
      </div>

      {/* Today timeline */}
      <section aria-label="Today's classes">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-display text-lg font-bold">Today</h2>
          <Link to="/timetable" className="text-sm font-semibold text-primary hover:underline">
            Timetable
          </Link>
        </div>
        {todayClasses.length > 0 ? (
          <div className="cd-card px-4 py-1">
            {todayClasses.map((classItem) => {
              const subject = subjectOf(classItem.subject_id);
              const startMins = timeToMinutes(classItem.start_time);
              const endMinsRaw = timeToMinutes(classItem.end_time);
              const endMins = endMinsRaw < startMins ? endMinsRaw + 1440 : endMinsRaw;
              const nowMins = now.getHours() * 60 + now.getMinutes();
              const status =
                nowMins >= endMins
                  ? 'Done'
                  : nowMins >= startMins
                    ? 'Now'
                    : nextClass?.classItem.id === classItem.id
                      ? 'Next'
                      : formatTimeDisplay(classItem.start_time);
              const isCurrent = status === 'Now' || status === 'Next';
              return (
                <div
                  key={classItem.id}
                  className="grid grid-cols-[48px_16px_1fr_auto] items-center gap-3 border-b border-border py-3.5 last:border-0"
                >
                  <span className="text-sm tabular-nums text-muted-foreground">
                    {classItem.start_time.slice(0, 5)}
                  </span>
                  <span
                    className={cn(
                      'mx-auto h-3 w-3 rounded-full border-[3px] bg-card',
                      isCurrent ? 'border-primary bg-primary' : 'border-border'
                    )}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 truncate font-semibold">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: subject?.color || 'hsl(var(--primary))' }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{subject?.name ?? 'Class'}</span>
                    </p>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {classItem.room || subject?.room || 'Room not set'} · ends{' '}
                      {formatTimeDisplay(classItem.end_time)}
                    </p>
                  </div>
                  <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-bold text-primary">
                    {status}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="cd-card flex items-center gap-4 p-4">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">
              <Clock className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">No classes today</p>
              <p className="text-sm text-muted-foreground">Enjoy the break, or plan ahead in your timetable.</p>
            </div>
            <Link to="/timetable" className="shrink-0 text-sm font-semibold text-primary hover:underline">
              Open
            </Link>
          </div>
        )}
      </section>

      {/* Remaining overview tiles (unchanged wiring) */}
      <div className="space-y-4">
        <ErrorBoundary compact label="Classroom"><ClassroomInboxTile /></ErrorBoundary>
        <ErrorBoundary compact label="Pending events"><PendingEventsTile variant="today" /></ErrorBoundary>
        <ErrorBoundary compact label="Exam countdown"><ExamCountdownTile /></ErrorBoundary>
        <ErrorBoundary compact label="My Notes"><StickyNotesTile /></ErrorBoundary>
        <ErrorBoundary compact label="Week schedule"><WeekScheduleList /></ErrorBoundary>
        <ErrorBoundary compact label="Month progress"><MonthProgressTile /></ErrorBoundary>
        <ErrorBoundary compact label="Year progress"><YearProgressTile /></ErrorBoundary>
      </div>
    </div>
  );
}

export default BentoDashboard;
