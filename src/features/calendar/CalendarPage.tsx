import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameMonth, isSameDay, addMonths, subMonths, getDay, addDays, startOfDay } from 'date-fns';
import { motion } from 'framer-motion';
import { useTasks, useToggleTaskComplete } from '@/hooks/useTasks';
import { useSubjects } from '@/hooks/useSubjects';
import { useClasses } from '@/hooks/useClasses';
import { useCampusEvents, useCreateEvent, useUpdateEvent, useDeleteEvent, type CampusEvent } from '@/hooks/useEvents';
import { useAuth } from '@/features/auth/AuthProvider';
import { usePermission } from '@/hooks/usePermission';
import { useCurrentTimeUpdate, timeToMinutes, formatTimeDisplay, getClassStatus, getEffectiveEndMinutes } from '@/hooks/useCurrentTimeUpdate';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ChevronLeft, ChevronRight, Loader2, ArrowRight, CalendarDays, Clock, MapPin, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { PageHeader, pageCardClassName } from '@/components/shared/PageHeader';
import { normalizeTimeInput } from '@/lib/time-input';

// Exam is a first-class calendar type (it already has a colour above);
// it was missing from both create and edit selects, so an exam event
// could not be created or recognised from Calendar at all.
const EVENT_TYPES = [
  ['general', 'General'],
  ['exam', 'Exam'],
  ['workshop', 'Workshop'],
  ['seminar', 'Seminar'],
  ['holiday', 'Holiday'],
  ['sports', 'Sports'],
  ['cultural', 'Cultural'],
] as const;

function EventTypeOptions() {
  return <>{EVENT_TYPES.map(([value, label]) => (
    <SelectItem key={value} value={value}>{label}</SelectItem>
  ))}</>;
}

// Event type colors
// Token colours only (see src/styles/tokens.css + premium token remap).
const EVENT_TYPE_COLORS = {
  exam: 'hsl(var(--destructive))',
  assignment: 'var(--cd-info)',
  homework: 'var(--cd-info)',
  reminder: 'var(--cd-warning)',
  class: 'hsl(var(--primary))',
} as const;

const getEventColor = (type: string, eventType: 'task' | 'class') => {
  if (eventType === 'class') return EVENT_TYPE_COLORS.class;
  return EVENT_TYPE_COLORS[type as keyof typeof EVENT_TYPE_COLORS] || 'hsl(var(--muted-foreground))';
};

export function CalendarPage() {
  const { user } = useAuth();
  const { data: tasks, isLoading: tasksLoading } = useTasks();
  const { data: subjects } = useSubjects();
  const { data: classes, isLoading: classesLoading } = useClasses();
  const toggleTask = useToggleTaskComplete();
  const [searchParams] = useSearchParams();
  const initialDate = (() => {
    const value = searchParams.get('date');
    const parsed = value ? new Date(`${value}T12:00:00`) : new Date();
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  })();
  const [currentMonth, setCurrentMonth] = useState(initialDate);
  const [selectedDate, setSelectedDate] = useState<Date | null>(initialDate);
  const [calendarView, setCalendarView] = useState<'month'|'week'>('month');
  const { isCR, isAdmin } = usePermission('cr');
  const canCreateEvent = true; void isCR; void isAdmin;
  const { data: campusEvents } = useCampusEvents(currentMonth);
  const deleteEvent = useDeleteEvent();
  
  // Use reactive time state - updates every minute for progress bars
  const { currentMinutes, dayOfWeek } = useCurrentTimeUpdate();
  
  const getSubject = (id?: string | null) => subjects?.find((s) => s.id === id);
  
  // Get all days in the current month view
  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const daysInMonth = eachDayOfInterval({ start: monthStart, end: monthEnd });
  
  // Pad with days from previous month to start on Sunday
  const startPadding = monthStart.getDay();
  const paddedDays = Array(startPadding).fill(null).concat(daysInMonth);
  
  // Get tasks for a specific date (assignments, exams, etc.)
  const getTasksForDate = (date: Date) => 
    tasks?.filter((t) => isSameDay(new Date(t.due_date), date)) ?? [];
  
  // Get classes for a specific date (based on day of week)
  const getClassesForDate = (date: Date) => {
    const dateDayOfWeek = getDay(date); // 0 = Sunday, 1 = Monday, etc.
    return classes?.filter((c) => c.day === dateDayOfWeek) ?? [];
  };
  
  // Get campus events for a specific date
  const getCampusEventsForDate = (date: Date) =>
    campusEvents?.filter(e => isSameDay(new Date(e.event_date), date)) ?? [];

  // Get unique event type indicators for a date (one dot per type, not per event)
  const getEventsForDate = (date: Date) => {
    const dayTasks = getTasksForDate(date);
    const dayClasses = getClassesForDate(date);
    const dayCampusEvents = getCampusEventsForDate(date);
    
    const eventTypes = new Map<string, { id: string; color: string; type: 'task' | 'class' }>();
    
    if (dayClasses.length > 0) {
      eventTypes.set('class', { id: 'class', color: EVENT_TYPE_COLORS.class, type: 'class' });
    }
    
    if (dayCampusEvents.length > 0) {
      eventTypes.set('campus_event', { id: 'campus_event', color: 'var(--cd-warning)', type: 'task' });
    }
    
    dayTasks.forEach((task) => {
      if (!eventTypes.has(task.type)) {
        eventTypes.set(task.type, { id: task.type, color: getEventColor(task.type, 'task'), type: 'task' });
      }
    });
    
    return Array.from(eventTypes.values());
  };
  
  const selectedDateTasks = selectedDate ? getTasksForDate(selectedDate) : [];
  const selectedDateClasses = selectedDate ? getClassesForDate(selectedDate) : [];
  const selectedDateEvents = selectedDate ? getCampusEventsForDate(selectedDate) : [];

  const isLoading = tasksLoading || classesLoading;

  const handleGoToToday = () => {
    const today = new Date();
    setCurrentMonth(today);
    setSelectedDate(today);
  };

  if (isLoading) {
    // Skeleton immediately (header + rows), never a blank/spinner
    // page while grades/calendar data loads.
    return (
      <div className="p-4 md:p-6 lg:p-8 pb-24" aria-busy="true" aria-label="Loading Calendar">
        <div className="mb-6 h-11 w-48 animate-pulse rounded-xl bg-muted" />
        <div className="space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 lg:p-8 pb-24">
      <PageHeader
        icon={CalendarDays}
        title="Calendar"
        description={format(currentMonth, 'MMMM yyyy')}
        className="mb-6"
        actions={<>
          <Button 
            variant="ghost" 
            size="icon"
            onClick={handleGoToToday}
            title="Go to today"
            aria-label="Go to today"
            className="h-10 w-10 rounded-xl"
          >
            <CalendarDays className="w-5 h-5" />
          </Button>
          <Button 
            variant="outline" 
            size="icon"
            onClick={() => setCurrentMonth(subMonths(currentMonth, 1))}
            aria-label="Previous month"
            className="h-10 w-10 rounded-xl"
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <Button 
            variant="outline" 
            size="icon"
            onClick={() => setCurrentMonth(addMonths(currentMonth, 1))}
            aria-label="Next month"
            className="h-10 w-10 rounded-xl"
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
        </>}
      />
      
      <div className="mb-3 grid grid-cols-2 gap-2" role="group" aria-label="Calendar view">
        {(['month','week'] as const).map((view) => (
          <button key={view} type="button" aria-pressed={calendarView===view} onClick={() => setCalendarView(view)}
            className={cn('min-h-11 rounded-full border text-sm font-semibold capitalize active:scale-95', calendarView===view ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card')}>
            {view}
          </button>
        ))}
      </div>
      {calendarView==='week' && selectedDate && (
        <div className={`${pageCardClassName} mb-4 grid grid-cols-7 gap-1.5 p-3`} aria-label="Week strip">
          {Array.from({length:7},(_,i)=>addDays(startOfDay(selectedDate),i-selectedDate.getDay())).map((day)=>(
            <button key={day.toISOString()} type="button" onClick={()=>{setSelectedDate(day);setCurrentMonth(day);}}
              aria-label={`${format(day,'EEEE d MMMM')} ${getClassesForDate(day).length} classes`}
              className={cn('flex min-h-16 flex-col items-center justify-center rounded-2xl active:scale-95', isSameDay(day,selectedDate)?'bg-primary text-primary-foreground':'bg-muted/60')}>
              <span className="text-[11px] font-semibold uppercase">{format(day,'EEE')}</span>
              <span className="text-base font-bold">{format(day,'d')}</span>
              <span className="text-[11px] opacity-80">{getClassesForDate(day).length} class</span>
            </button>
          ))}
        </div>
      )}

      {/* Calendar Grid */}
      {calendarView==='month' && <div className={`${pageCardClassName} p-4 sm:p-5`}>
        {/* Day headers */}
        <div className="grid grid-cols-7 gap-1 mb-2">
          {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, idx) => (
            <div key={`${day}-${idx}`} className="text-center text-xs text-muted-foreground py-2 font-medium">
              {day}
            </div>
          ))}
        </div>
        
        {/* Days grid */}
        <div className="grid grid-cols-7 gap-1">
          {paddedDays.map((day, index) => {
            if (!day) {
              return <div key={`pad-${index}`} className="aspect-square" />;
            }
            
            const events = getEventsForDate(day);
            const isToday = isSameDay(day, new Date());
            const isSelected = selectedDate && isSameDay(day, selectedDate);
            
            return (
              <button
                key={day.toISOString()}
                onClick={() => setSelectedDate(day)}
                className={cn(
                  'aspect-square rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all relative',
                  'hover:bg-muted',
                  isToday && !isSelected && 'bg-primary text-primary-foreground',
                  isSelected && 'bg-primary/10 text-primary ring-2 ring-inset ring-primary',
                  !isSameMonth(day, currentMonth) && 'opacity-30'
                )}
              >
                <span className="text-sm font-medium">{format(day, 'd')}</span>
                {events.length > 0 && (
                  <div className="flex gap-0.5 absolute bottom-1">
                    {events.slice(0, 3).map((event) => (
                      <div 
                        key={event.id}
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: event.color }}
                      />
                    ))}
                    {events.length > 3 && (
                      <span className="text-[8px] text-muted-foreground">+{events.length - 3}</span>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>}
      
      {/* Selected Date Events */}
      {selectedDate && (
        <div className="mt-6 space-y-4">
          {/* Tasks Section (Assignments, Exams, etc.) */}
          {selectedDateTasks.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-2 text-xs font-bold text-primary-foreground">
                  {selectedDateTasks.length}
                </span>
                <h2 className="font-semibold tracking-tight">Your events</h2>
                <span className="ml-auto text-sm text-muted-foreground">
                  {format(selectedDate, 'M/d/yy')}
                </span>
              </div>
              
              <div className="space-y-2">
                {selectedDateTasks.map((task) => {
                  const subject = getSubject(task.subject_id);
                  const typeColor = getEventColor(task.type, 'task');
                  return (
                    <div 
                      key={task.id}
                      className={`${pageCardClassName} flex items-center gap-3 p-4 sm:p-5`}
                    >
                      <Checkbox
                        checked={task.is_completed}
                        onCheckedChange={() => toggleTask.mutate({ 
                          id: task.id, 
                          is_completed: !task.is_completed 
                        })}
                        style={{ 
                          borderColor: typeColor,
                          backgroundColor: task.is_completed ? typeColor : 'transparent'
                        }}
                      />
                      <div 
                        className="w-1 h-10 rounded-full"
                        style={{ backgroundColor: typeColor }}
                      />
                      <div className="flex-1">
                        {subject && (
                          <p className="text-sm text-muted-foreground">{subject.name}</p>
                        )}
                        <p className={cn('font-medium', task.is_completed && 'line-through opacity-50')}>
                          {task.title} <span className="text-xs text-muted-foreground">({task.type})</span>
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          
          {/* Classes Section - Reordered: Now → Upcoming → Earlier */}
          {selectedDateClasses.length > 0 && (() => {
            const isToday = isSameDay(selectedDate, new Date());
            
            // Group classes by status
            const classesWithStatus = selectedDateClasses
              .map((cls) => {
                const { status, progress } = getClassStatus(
                  cls.start_time,
                  cls.end_time,
                  cls.day,
                  currentMinutes,
                  isToday ? dayOfWeek : -1
                );
                return { cls, status, progress };
              })
              .sort((a, b) => a.cls.start_time.localeCompare(b.cls.start_time));
            
            const ongoingClasses = classesWithStatus.filter(c => c.status === 'ongoing');
            const upcomingClasses = classesWithStatus.filter(c => c.status === 'upcoming' || c.status === 'starting_soon');
            const pastClasses = classesWithStatus.filter(c => c.status === 'past');
            
            const renderClassCard = ({ cls, status, progress }: typeof classesWithStatus[0]) => {
              const subject = getSubject(cls.subject_id);
              const isOngoing = status === 'ongoing';
              const isStartingSoon = status === 'starting_soon';
              
              return (
                <div 
                  key={cls.id}
                  className={`${pageCardClassName} relative overflow-hidden p-4 sm:p-5`}
                >
                  <div className="flex items-start gap-3">
                    <div 
                      className="w-3 h-3 rounded-full mt-1 flex-shrink-0"
                      style={{ backgroundColor: subject?.color || EVENT_TYPE_COLORS.class }}
                    />
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <p className="text-sm text-muted-foreground flex items-center gap-1">
                          {formatTimeDisplay(cls.start_time)}
                          <ArrowRight className="w-3 h-3" />
                          {formatTimeDisplay(cls.end_time)}
                        </p>
                        {isOngoing && (
                          <span className="flex items-center gap-1 text-xs font-medium text-primary">
                            <Clock className="w-3 h-3" />
                            Now
                          </span>
                        )}
                        {isStartingSoon && (
                          <span className="flex items-center gap-1 text-xs font-medium text-[var(--cd-warning)]">
                            <Clock className="w-3 h-3" />
                            Soon
                          </span>
                        )}
                      </div>
                      <p className="font-medium">{subject?.name || 'Unknown Subject'}</p>
                      {cls.room && (
                        <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                          <MapPin className="w-3 h-3" /> {cls.room}
                        </p>
                      )}
                    </div>
                  </div>
                  
                  {/* Progress bar for ongoing class */}
                  {isOngoing && (
                    <div className="mt-3 h-1.5 rounded-full bg-muted/50 overflow-hidden">
                      <motion.div
                        className="h-full rounded-full"
                        style={{ backgroundColor: subject?.color || EVENT_TYPE_COLORS.class }}
                        initial={{ width: 0 }}
                        animate={{ width: `${progress}%` }}
                        transition={{ duration: 0.5 }}
                      />
                    </div>
                  )}
                </div>
              );
            };
            
            return (
              <div className="space-y-4">
                {/* Right now section */}
                {isToday && ongoingClasses.length > 0 && (
                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-2 text-xs font-bold text-primary-foreground">
                        {ongoingClasses.length}
                      </span>
                      <h2 className="font-semibold tracking-tight">Right now</h2>
                    </div>
                    <div className="space-y-2">
                      {ongoingClasses.map(renderClassCard)}
                    </div>
                  </div>
                )}
                
                {/* Coming up section */}
                {isToday && upcomingClasses.length > 0 && (
                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-2 text-xs font-bold text-primary-foreground">
                        {upcomingClasses.length}
                      </span>
                      <h2 className="font-semibold tracking-tight">Coming up</h2>
                    </div>
                    <div className="space-y-2">
                      {upcomingClasses.map(renderClassCard)}
                    </div>
                  </div>
                )}
                
                {/* Earlier today section */}
                {isToday && pastClasses.length > 0 && (
                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-muted px-2 text-xs font-bold text-muted-foreground">
                        {pastClasses.length}
                      </span>
                      <h2 className="font-semibold tracking-tight text-muted-foreground">Earlier today</h2>
                    </div>
                    <div className="space-y-2 opacity-60">
                      {pastClasses.map(renderClassCard)}
                    </div>
                  </div>
                )}
                
                {/* For non-today dates, just show all classes */}
                {!isToday && (
                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-2 text-xs font-bold text-primary-foreground">
                        {selectedDateClasses.length}
                      </span>
                      <h2 className="font-semibold tracking-tight">Your classes</h2>
                    </div>
                    <div className="space-y-2">
                      {classesWithStatus.map(renderClassCard)}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
          
          {/* Campus Events Section */}
          {selectedDateEvents.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-secondary px-2 text-xs font-bold text-secondary-foreground">
                  {selectedDateEvents.length}
                </span>
                <h2 className="font-semibold tracking-tight">Campus Events</h2>
              </div>
              <div className="space-y-2">
                {selectedDateEvents.map((event) => (
                  <div key={event.id} className={`${pageCardClassName} relative overflow-hidden p-4 sm:p-5`}>
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <Sparkles className="h-4 w-4 text-primary" />
                          <p className="font-medium text-sm">{event.title}</p>
                        </div>
                        {event.description && <p className="text-xs text-muted-foreground mt-1">{event.description}</p>}
                        <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground">
                          {event.start_time && (
                            <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{event.start_time.slice(0, 5)}{event.end_time ? ` - ${event.end_time.slice(0, 5)}` : ''}</span>
                          )}
                          {event.location && (
                            <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{event.location}</span>
                          )}
                        </div>
                      </div>
                      {canCreateEvent && event.created_by === user?.id && (
                        <div className="flex items-center gap-1 shrink-0">
                          <EditEventSheet event={event} />
                          <Button variant="ghost" size="icon" aria-label="Delete event" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => deleteEvent.mutate(event.id)}>
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Create Event Button for CRs/Admins */}
          {canCreateEvent && selectedDate && <CreateEventSheet date={selectedDate} />}

          {/* Empty State */}
          {selectedDateTasks.length === 0 && selectedDateClasses.length === 0 && selectedDateEvents.length === 0 && (
            <div className={`${pageCardClassName} space-y-2 p-6 text-center sm:p-8`}>
              <CalendarDays className="w-10 h-10 mx-auto text-muted-foreground/60" />
              <p className="text-muted-foreground font-medium">No events or classes for this day</p>
              <p className="text-xs text-muted-foreground/80 max-w-xs mx-auto">
                Add classes in Timetable or tasks in Agenda to see them here
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CreateEventSheet({ date }: { date: Date }) {
  const createEvent = useCreateEvent();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', start_time: '', end_time: '', location: '', event_type: 'general' });

  const handleSubmit = () => {
    if (!form.title.trim()) return;
    createEvent.mutate(
      { title: form.title, description: form.description || undefined, event_date: format(date, 'yyyy-MM-dd'), start_time: form.start_time || undefined, end_time: form.end_time || undefined, location: form.location || undefined, event_type: form.event_type },
      { onSuccess: () => { setOpen(false); setForm({ title: '', description: '', start_time: '', end_time: '', location: '', event_type: 'general' }); } }
    );
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm" className="w-full gap-1"><Plus className="w-4 h-4" /> Add Campus Event</Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="rounded-t-2xl max-h-[85vh] overflow-y-auto">
        <SheetHeader><SheetTitle>Create Event for {format(date, 'MMM d, yyyy')}</SheetTitle></SheetHeader>
        <div className="space-y-4 mt-4">
          <div><Label>Title *</Label><Input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="Event name" /></div>
          <div><Label>Description</Label><Textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} rows={2} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Start Time</Label><Input type="time" value={form.start_time} onChange={e => setForm(f => ({ ...f, start_time: e.target.value }))} /></div>
            <div><Label>End Time</Label><Input type="time" value={form.end_time} onChange={e => setForm(f => ({ ...f, end_time: e.target.value }))} /></div>
          </div>
          <div><Label>Location</Label><Input value={form.location} onChange={e => setForm(f => ({ ...f, location: e.target.value }))} placeholder="Room / Building" /></div>
          <div><Label>Type</Label>
            <Select value={form.event_type} onValueChange={v => setForm(f => ({ ...f, event_type: v }))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <EventTypeOptions />
              </SelectContent>
            </Select>
          </div>
          <Button onClick={handleSubmit} disabled={!form.title.trim() || createEvent.isPending} className="w-full">
            {createEvent.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null} Create Event
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}


function EditEventSheet({ event }: { event: CampusEvent }) {
  const updateEvent = useUpdateEvent();
  const [open, setOpen] = useState(false);
  // Form state is re-seeded from the latest event every time the sheet
  // opens. Seeding once at mount left stale (often blank) start/end
  // times after a refetch, and saving then wiped the stored times.
  const seedForm = () => ({
    title: event.title,
    description: event.description ?? '',
    event_date: event.event_date?.slice(0, 10) ?? '',
    start_time: normalizeTimeInput(event.start_time),
    end_time: normalizeTimeInput(event.end_time),
    location: event.location ?? '',
    event_type: event.event_type || 'general',
  });
  const [form, setForm] = useState(seedForm);
  const [timeTouched, setTimeTouched] = useState({ start_time: false, end_time: false });

  const handleOpenChange = (next: boolean) => {
    if (next) {
      setForm(seedForm());
      setTimeTouched({ start_time: false, end_time: false });
    }
    setOpen(next);
  };

  const handleSubmit = () => {
    if (!form.title.trim() || !form.event_date) return;
    // A blank field the user never touched must never wipe a stored
    // time (e.g. an unparseable legacy value); only an explicit clear
    // sends null.
    const start_time = form.start_time || (timeTouched.start_time ? null : normalizeTimeInput(event.start_time) || null);
    const end_time = form.end_time || (timeTouched.end_time ? null : normalizeTimeInput(event.end_time) || null);
    updateEvent.mutate(
      { id: event.id, title: form.title.trim(), description: form.description || null, event_date: form.event_date, start_time, end_time, location: form.location || null, event_type: form.event_type },
      { onSuccess: () => setOpen(false) }
    );
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Edit event" className="h-7 w-7 text-muted-foreground">
          <Pencil className="w-3.5 h-3.5" />
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="rounded-t-2xl max-h-[85vh] overflow-y-auto">
        <SheetHeader><SheetTitle>Edit Event</SheetTitle></SheetHeader>
        <div className="space-y-4 mt-4">
          <div><Label>Title *</Label><Input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="Event name" /></div>
          <div><Label>Description</Label><Textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} rows={2} /></div>
          <div><Label>Date *</Label><Input type="date" value={form.event_date} onChange={e => setForm(f => ({ ...f, event_date: e.target.value }))} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Start Time</Label><Input type="time" value={form.start_time} onChange={e => { setTimeTouched(t => ({ ...t, start_time: true })); setForm(f => ({ ...f, start_time: e.target.value })); }} /></div>
            <div><Label>End Time</Label><Input type="time" value={form.end_time} onChange={e => { setTimeTouched(t => ({ ...t, end_time: true })); setForm(f => ({ ...f, end_time: e.target.value })); }} /></div>
          </div>
          <div><Label>Location</Label><Input value={form.location} onChange={e => setForm(f => ({ ...f, location: e.target.value }))} placeholder="Room / Building" /></div>
          <div><Label>Type</Label>
            <Select value={form.event_type} onValueChange={v => setForm(f => ({ ...f, event_type: v }))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <EventTypeOptions />
              </SelectContent>
            </Select>
          </div>
          <Button onClick={handleSubmit} disabled={!form.title.trim() || !form.event_date || updateEvent.isPending} className="w-full">
            {updateEvent.isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null} Save Changes
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export default CalendarPage;
