import { Link } from 'react-router-dom';
import { addDays, format } from 'date-fns';
import { BarChart3, Bell, BookOpen, CalendarDays, ChevronRight, Clock3, FileText, LayoutGrid, ListTodo } from 'lucide-react';
import { useClasses } from '@/hooks/useClasses';
import { useSubjects } from '@/hooks/useSubjects';
import { useTasks } from '@/hooks/useTasks';
import { weekDays } from './planner-logic';

const time = (value?: string | null) => {
  if (!value) return '';
  const [h, m] = value.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};
const typeIcon = (type: string) => type === 'exam' ? FileText : type === 'reminder' ? Bell : BookOpen;

export function PlannerOverview() {
  const { data: classes, isLoading: classesLoading, isError: classesError } = useClasses();
  const { data: subjects } = useSubjects();
  const { data: tasks, isLoading: tasksLoading, isError: tasksError } = useTasks();
  const today = new Date();
  const tomorrow = addDays(today, 1);
  const subject = (id?: string | null) => subjects?.find((s) => s.id === id);
  const pendingOn = (date: Date) => (tasks ?? []).filter((t) => !t.is_completed && t.due_date?.slice(0, 10) === format(date, 'yyyy-MM-dd'))
    .sort((a, b) => (a.due_time || '23:59').localeCompare(b.due_time || '23:59'));
  const classesOn = (date: Date) => (classes ?? []).filter((c) => c.day === date.getDay())
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
  const week = weekDays(today);
  const weekTaskCount = week.reduce((n, d) => n + pendingOn(d).length, 0);
  const weekClassCount = week.reduce((n, d) => n + classesOn(d).length, 0);

  const pendingSection = (label: string, date: Date, filter: 'today' | 'tomorrow') => {
    const items = pendingOn(date);
    return (
      <section className="rounded-3xl border border-border bg-card p-4" aria-label={`${label} pending events`}>
        <div className="flex items-center gap-2">
          <ListTodo className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="text-[17px] font-semibold leading-6">{label}</h2>
          <span className="ml-auto rounded-full bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary">{items.length} pending</span>
        </div>
        {items.length ? <ul className="mt-2 divide-y divide-border">
          {items.slice(0, 4).map((task) => { const Icon = typeIcon(task.type); return (
            <li key={task.id}>
              <Link to={`/agenda?date=${format(date, 'yyyy-MM-dd')}&filter=${filter}`} className="flex min-h-11 items-center gap-3 py-2.5 active:scale-[0.99]">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: subject(task.subject_id)?.color || 'hsl(var(--primary))' }} />
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{task.title}</span>
                {task.due_time && <span className="shrink-0 text-[13px] text-muted-foreground">{time(task.due_time)}</span>}
              </Link>
            </li>); })}
        </ul> : <p className="py-3 text-sm text-muted-foreground">No pending events</p>}
      </section>
    );
  };

  if (classesLoading || tasksLoading) {
    return <div className="space-y-4" aria-busy="true" aria-label="Loading planner">
      {[0,1,2].map((i) => <div key={i} className="h-36 animate-pulse rounded-3xl bg-muted" />)}
    </div>;
  }
  if (classesError || tasksError) {
    return <section className="rounded-3xl border border-border bg-card p-4" role="alert">
      <h2 className="text-[17px] font-semibold">Planner could not load</h2>
      <p className="mt-1 text-sm text-muted-foreground">Check connection and try again.</p>
    </section>;
  }
  return (
    <div className="space-y-4" data-testid="planner-overview">
      <nav className="grid grid-cols-3 gap-2" aria-label="Planner">
        {[{to:'/timetable',label:'Timetable',icon:LayoutGrid},{to:'/agenda',label:'Agenda',icon:ListTodo},{to:'/calendar',label:'Calendar',icon:CalendarDays}].map(({to,label,icon:Icon}) => (
          <Link key={to} to={to} className="flex min-h-11 items-center justify-center gap-2 rounded-full border border-border bg-card px-3 text-sm font-semibold active:scale-95">
            <Icon className="h-4 w-4 text-primary" aria-hidden="true" />{label}
          </Link>
        ))}
      </nav>

      <section className="rounded-3xl border border-border bg-card p-4" aria-label="Weekly report">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="text-[17px] font-semibold leading-6">Weekly report</h2>
          <span className="ml-auto text-[13px] text-muted-foreground">{weekClassCount} classes · {weekTaskCount} pending</span>
        </div>
        <div className="mt-4 grid grid-cols-7 gap-1.5">
          {week.map((date) => {
            const count = classesOn(date).length + pendingOn(date).length;
            const isToday = format(date,'yyyy-MM-dd') === format(today,'yyyy-MM-dd');
            return <Link key={date.toISOString()} to={`/calendar?date=${format(date, 'yyyy-MM-dd')}`} aria-label={`${format(date,'EEEE')} ${count} items`}
              className={`flex min-h-14 flex-col items-center justify-center rounded-2xl text-center active:scale-95 ${isToday ? 'bg-primary text-primary-foreground' : 'bg-muted/60'}`}>
              <span className="text-[11px] font-semibold uppercase">{format(date,'EEE')}</span>
              <span className="text-base font-bold leading-5">{format(date,'d')}</span>
              <span className="text-[11px] opacity-80">{count || '-'}</span>
            </Link>;
          })}
        </div>
      </section>

      {pendingSection('Today', today, 'today')}
      {pendingSection('Tomorrow', tomorrow, 'tomorrow')}

      <section className="rounded-3xl border border-border bg-card p-4" aria-label="Daily schedule">
        <div className="flex items-center gap-2">
          <Clock3 className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="text-[17px] font-semibold leading-6">Daily schedule</h2>
          <Link to="/timetable" className="ml-auto flex min-h-11 items-center gap-1 text-sm font-semibold text-primary">Show more<ChevronRight className="h-4 w-4" /></Link>
        </div>
        <div className="mt-1 divide-y divide-border">
          {week.map((date) => {
            const dayClasses = classesOn(date);
            return <div key={date.toISOString()} className="py-3">
              <h3 className="text-sm font-semibold">{format(date,'EEEE')}</h3>
              {dayClasses.length ? <ul className="mt-1.5 space-y-1.5">
                {dayClasses.map((item) => <li key={item.id} className="flex min-h-11 items-center gap-3 rounded-2xl bg-muted/50 px-3 py-2">
                  <span className="h-8 w-[3px] shrink-0 rounded-full" style={{ backgroundColor: subject(item.subject_id)?.color || 'hsl(var(--primary))' }} />
                  <span className="w-[104px] shrink-0 text-[13px] text-muted-foreground">{time(item.start_time)} - {time(item.end_time)}</span>
                  <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{subject(item.subject_id)?.name || 'Class'}</span>
                  {(item.room || subject(item.subject_id)?.room) && <span className="shrink-0 text-[13px] text-muted-foreground">{item.room || subject(item.subject_id)?.room}</span>}
                </li>)}
              </ul> : <p className="mt-1 text-[13px] text-muted-foreground">No classes</p>}
            </div>;
          })}
        </div>
      </section>
    </div>
  );
}
