import { useState, useMemo, useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, AlertTriangle, Loader2, MoreVertical, Pencil, Trash2, Calendar, SlidersHorizontal, MapPin, ArrowRight, CheckSquare, X, Target, Bell, BookOpen, ClipboardList, FileText } from 'lucide-react';
import { format, isSameDay, isToday, parseISO, startOfDay, addDays, getDay } from 'date-fns';
import { useSubjects } from '@/hooks/useSubjects';
import { useTasks, useToggleTaskComplete, useDeleteTask, useBulkUpdateTasks, useBulkDeleteTasks } from '@/hooks/useTasks';
import { useClasses } from '@/hooks/useClasses';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { formatRelativeDate, isOverdue } from '@/hooks/useTime';
import { EmptyState } from '@/components/shared/EmptyState';
import { EditTaskForm } from './components/EditTaskForm';
import { AgendaSettingsSheet, LayoutType } from './components/AgendaSettingsSheet';
import { AgendaWeekStrip } from './components/AgendaWeekStrip';
import { TaskDetailSheet } from './components/TaskDetailSheet';
import { Checkbox } from '@/components/ui/checkbox';
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuTrigger 
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import type { Database } from '@/integrations/supabase/types';
import { AGENDA_DATE_FILTERS, agendaFilterForDate, isAgendaDateFilter, matchesAgendaDateFilter, type AgendaDateFilter } from '@/features/planner/planner-logic';

type Task = Database['public']['Tables']['tasks']['Row'];
type TimetableClass = Database['public']['Tables']['classes']['Row'];

// Union type for agenda items (tasks or class instances)
interface ClassInstance {
  type: 'class';
  id: string;
  classData: TimetableClass;
  date: string;
}

interface TaskInstance {
  type: 'task';
  id: string;
  taskData: Task;
}

type AgendaItem = ClassInstance | TaskInstance;

interface AgendaSettings {
  layout: LayoutType;
  showUpcomingClasses: boolean;
  showCompleted: boolean;
  showArchived: boolean;
}

export function AgendaPage() {
  const { data: subjects } = useSubjects();
  const { data: tasks, isLoading: tasksLoading } = useTasks();
  const { data: classes } = useClasses();
  const toggleTask = useToggleTaskComplete();
  const deleteTask = useDeleteTask();
  const bulkUpdate = useBulkUpdateTasks();
  const bulkDelete = useBulkDeleteTasks();
  const isMobile = useIsMobile();
  
  const [searchParams] = useSearchParams();
  const [selectedDate, setSelectedDate] = useState(() => {
    const value = searchParams.get('date');
    const parsed = value ? parseISO(value) : new Date();
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  });
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [editTask, setEditTask] = useState<Task | null>(null);
  const [viewTask, setViewTask] = useState<Task | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkPriorityOpen, setBulkPriorityOpen] = useState(false);
  const [deadlinesMode, setDeadlinesMode] = useState(false);
  const [typeFilter, setTypeFilter] = useState<'all' | 'tasks' | 'exams' | 'reminders'>('all');
  const [dateFilter, setDateFilter] = useState<AgendaDateFilter>(() => {
    const filter = searchParams.get('filter');
    if (isAgendaDateFilter(filter)) return filter;
    const date = searchParams.get('date');
    return date ? agendaFilterForDate(date) : 'all';
  });
  const deepLinkDate = searchParams.get('date');
  const deepLinkFilter = searchParams.get('filter');
  useEffect(() => {
    if (!deepLinkDate && !deepLinkFilter) return;
    if (deepLinkDate) {
      const parsed = parseISO(deepLinkDate);
      if (!Number.isNaN(parsed.getTime())) setSelectedDate(parsed);
    }
    setDateFilter(isAgendaDateFilter(deepLinkFilter)
      ? deepLinkFilter
      : deepLinkDate ? agendaFilterForDate(deepLinkDate) : 'all');
  }, [deepLinkDate, deepLinkFilter]);
  const [editDirty, setEditDirty] = useState(false);
  const [editDiscardSignal, setEditDiscardSignal] = useState(0);
  const requestEditClose = () => { if (editDirty) setEditDiscardSignal((n) => n + 1); else setEditTask(null); };

  const matchesTypeFilter = useCallback(
    (task: Task) => {
      if (typeFilter === 'all') return true;
      if (typeFilter === 'exams') return task.type === 'exam';
      if (typeFilter === 'reminders') return task.type === 'reminder';
      return task.type === 'homework' || task.type === 'assignment';
    },
    [typeFilter]
  );
  const [settings, setSettings] = useState<AgendaSettings>({
    layout: 'agenda',
    showUpcomingClasses: false,
    showCompleted: true,
    showArchived: false,
  });
  
  const getSubject = (id?: string | null) => subjects?.find((s) => s.id === id);

  // Helper to format time
  const formatTime = (time: string) => {
    const [hours, minutes] = time.split(':').map(Number);
    const period = hours >= 12 ? 'PM' : 'AM';
    const displayHours = hours % 12 || 12;
    return `${displayHours}:${minutes.toString().padStart(2, '0')} ${period}`;
  };

  // Generate class instances for the next 14 days when showUpcomingClasses is enabled
  const classInstances = useMemo(() => {
    if (!settings.showUpcomingClasses || !classes) return [];
    
    const instances: ClassInstance[] = [];
    const today = startOfDay(new Date());
    
    // Generate class instances for next 14 days
    for (let i = 0; i < 14; i++) {
      const date = addDays(today, i);
      const dayOfWeek = getDay(date);
      const dateStr = format(date, 'yyyy-MM-dd');
      
      // Find classes that occur on this day of week
      classes.forEach(cls => {
        if (cls.day === dayOfWeek) {
          instances.push({
            type: 'class',
            id: `class-${cls.id}-${dateStr}`,
            classData: cls,
            date: dateStr,
          });
        }
      });
    }
    
    return instances;
  }, [classes, settings.showUpcomingClasses]);

  // Group all items (tasks + classes) by date
  const groupedItems = useMemo(() => {
    const groups: Record<string, AgendaItem[]> = {};
    
    // Add tasks
    (tasks ?? []).forEach(task => {
      // Filter based on settings
      if (task.is_completed && !settings.showCompleted) return;
      if (!matchesTypeFilter(task)) return;
      if (!matchesAgendaDateFilter(task.due_date?.slice(0,10), dateFilter)) return;
      // Note: showArchived would need an 'archived' field on tasks - skip for now
      
      const dateKey = task.due_date;
      if (!groups[dateKey]) {
        groups[dateKey] = [];
      }
      groups[dateKey].push({
        type: 'task',
        id: task.id,
        taskData: task,
      });
    });
    
    // Add class instances if enabled
    if (settings.showUpcomingClasses && typeFilter === 'all') {
      classInstances.filter((instance) => matchesAgendaDateFilter(instance.date, dateFilter)).forEach(instance => {
        const dateKey = instance.date;
        if (!groups[dateKey]) {
          groups[dateKey] = [];
        }
        groups[dateKey].push(instance);
      });
    }
    
    // Sort items within each date by time
    Object.keys(groups).forEach(dateKey => {
      groups[dateKey].sort((a, b) => {
        const timeA = a.type === 'task' 
          ? (a.taskData.due_time || '23:59:59')
          : a.classData.start_time;
        const timeB = b.type === 'task'
          ? (b.taskData.due_time || '23:59:59')
          : b.classData.start_time;
        return timeA.localeCompare(timeB);
      });
    });
    
    return groups;
  }, [tasks, classInstances, settings.showCompleted, settings.showUpcomingClasses, typeFilter, matchesTypeFilter, dateFilter]);

  // Get sorted date keys
  const sortedDates = useMemo(() => {
    return Object.keys(groupedItems).sort(
      (a, b) => new Date(a).getTime() - new Date(b).getTime()
    );
  }, [groupedItems]);

  // Filter dates that have visible items
  const filteredDates = useMemo(() => {
    return sortedDates.filter(dateKey => {
      const items = groupedItems[dateKey];
      return items && items.length > 0;
    });
  }, [sortedDates, groupedItems]);

  const getDateLabel = (dateStr: string) => {
    const date = parseISO(dateStr);
    const today = startOfDay(new Date());
    
    if (isSameDay(date, today)) {
      return `Today, ${format(date, 'd MMMM')}`;
    }
    
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    if (isSameDay(date, tomorrow)) {
      return `Tomorrow, ${format(date, 'd MMMM')}`;
    }

    return `${format(date, 'EEEE')}, ${format(date, 'd MMMM')}`;
  };
  
  const pendingCount = tasks?.filter((t) => !t.is_completed).length ?? 0;
  const completedCount = tasks?.filter((t) => t.is_completed).length ?? 0;

  // Deadlines view: only incomplete tasks sorted by urgency
  const deadlineItems = useMemo(() => {
    if (!deadlinesMode || !tasks) return [];
    const today = startOfDay(new Date());
    return tasks
      .filter(t => !t.is_completed && matchesTypeFilter(t))
      .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())
      .map(t => {
        const dueDate = new Date(t.due_date);
        const diff = Math.ceil((dueDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
        let urgency: 'overdue' | 'today' | 'week' | 'later' = 'later';
        if (diff < 0) urgency = 'overdue';
        else if (diff === 0) urgency = 'today';
        else if (diff <= 7) urgency = 'week';
        return { task: t, urgency, diff };
      });
  }, [deadlinesMode, tasks, matchesTypeFilter]);
  
  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'exam': return FileText;
      case 'assignment': return ClipboardList;
      case 'reminder': return Bell;
      default: return BookOpen;
    }
  };

  const typeLabel = (type: string) =>
    type.charAt(0).toUpperCase() + type.slice(1);
  
  const handleDelete = async () => {
    if (deleteId) {
      await deleteTask.mutateAsync(deleteId);
      setDeleteId(null);
    }
  };

  const handleGoToToday = () => {
    setSelectedDate(new Date());
  };

  const toggleSelection = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  const handleBulkComplete = async () => {
    if (selectedIds.size === 0) return;
    await bulkUpdate.mutateAsync({ ids: Array.from(selectedIds), updates: { is_completed: true } });
    exitSelectionMode();
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    await bulkDelete.mutateAsync(Array.from(selectedIds));
    exitSelectionMode();
  };

  const handleBulkPriority = async (priority: 'high' | 'low' | 'medium') => {
    if (selectedIds.size === 0) return;
    await bulkUpdate.mutateAsync({ ids: Array.from(selectedIds), updates: { priority } });
    setBulkPriorityOpen(false);
    exitSelectionMode();
  };

  const TaskCard = ({ task, isCompleted }: { task: Task; isCompleted: boolean }) => {
    const subject = getSubject(task.subject_id);
    const overdue = !isCompleted && isOverdue(task.due_date);
    const TypeIcon = getTypeIcon(task.type);

    const handleCardClick = (e: React.MouseEvent) => {
      // Don't open detail if clicking on checkbox or menu
      const target = e.target as HTMLElement;
      if (target.closest('button') || target.closest('[role="checkbox"]')) {
        return;
      }
      if (selectionMode) {
        toggleSelection(task.id);
        return;
      }
      setViewTask(task);
    };

    const pill = isCompleted
      ? 'Done'
      : overdue
        ? 'Overdue'
        : task.priority === 'high'
          ? 'High'
          : task.priority === 'medium'
            ? 'Medium'
            : 'Low';

    return (
      <div
        onClick={handleCardClick}
        className={cn(
          'group flex cursor-pointer items-center gap-3 border-b border-border py-4 transition-colors last:border-0 hover:bg-muted/40',
          isCompleted && 'opacity-60',
          selectionMode && selectedIds.has(task.id) && 'bg-primary/10'
        )}
      >
        {selectionMode ? (
          <Checkbox
            checked={selectedIds.has(task.id)}
            onCheckedChange={() => toggleSelection(task.id)}
            aria-label={`Select ${task.title}`}
            className="h-[26px] w-[26px] shrink-0 rounded-[9px] border-2"
          />
        ) : (
          <Checkbox
            checked={task.is_completed}
            onCheckedChange={() => toggleTask.mutate({
              id: task.id,
              is_completed: !task.is_completed
            })}
            aria-label={`Mark ${task.title} ${task.is_completed ? 'not done' : 'done'}`}
            className="h-[26px] w-[26px] shrink-0 rounded-[9px] border-2"
          />
        )}

        <div className="min-w-0 flex-1">
          <h3
            title={task.title}
            className={cn('flex items-start gap-2 font-semibold leading-snug', isCompleted && 'line-through')}
          >
            <span
              className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: task.color || subject?.color || 'hsl(var(--primary))' }}
              aria-hidden="true"
            />
            <span className="min-w-0 [overflow-wrap:anywhere] line-clamp-2">{task.title}</span>
          </h3>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            <TypeIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {subject ? `${subject.name} · ` : ''}{typeLabel(task.type)}{task.category ? ` · ${task.category}` : ''}{task.duration_minutes ? ` · ${task.duration_minutes} min` : ''}
              {task.due_time ? ` · ${formatTime(task.due_time)}` : ''}
            </span>
          </p>
          {task.notes && !isCompleted && (
            <p className="mt-1 line-clamp-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">{task.notes}</p>
          )}
        </div>

        <span
          className={cn(
            'shrink-0 rounded-full px-2 py-1 text-xs font-bold',
            overdue && !isCompleted
              ? 'bg-destructive/10 text-destructive'
              : 'bg-primary/10 text-primary'
          )}
        >
          {pill}
        </span>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`More actions for ${task.title}`}
              className={cn(
                'grid h-11 w-11 shrink-0 place-items-center rounded-xl transition-colors hover:bg-muted',
                !isMobile && 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100'
              )}
            >
              <MoreVertical className="h-5 w-5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="z-50 border border-border bg-popover">
            <DropdownMenuItem onClick={() => setEditTask(task)}>
              <Pencil className="mr-2 h-4 w-4" />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onClick={() => setDeleteId(task.id)}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  };

  // Tasks are migrated to the Neon API; classes still come from the
  // legacy Supabase query. Never hold the task list hostage to that
  // query settling - class instances simply appear when it resolves.
  const isLoading = tasksLoading;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const iconButtonClass =
    'grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-border bg-card transition-colors hover:bg-muted';
  const filters = [
    { id: 'all', label: 'All' },
    { id: 'tasks', label: 'Tasks' },
    { id: 'exams', label: 'Exams' },
    { id: 'reminders', label: 'Reminders' },
  ] as const;

  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col px-5 md:px-8">
      <header className="flex items-center justify-between gap-3 pb-5 pt-6">
        {selectionMode ? (
          <div className="flex items-center gap-3">
            <button type="button" onClick={exitSelectionMode} aria-label="Exit selection" className={iconButtonClass}>
              <X className="h-5 w-5" />
            </button>
            <span className="font-display text-lg font-bold">{selectedIds.size} selected</span>
          </div>
        ) : (
          <>
            <div className="min-w-0">
              <h1 className="font-display text-3xl font-bold leading-tight">Agenda</h1>
              <p className="mt-1 truncate text-sm text-muted-foreground">
                {pendingCount} pending {pendingCount === 1 ? 'task' : 'tasks'} · {completedCount} done
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setDeadlinesMode(!deadlinesMode)}
                aria-pressed={deadlinesMode}
                className={cn(iconButtonClass, deadlinesMode && 'border-primary bg-primary text-primary-foreground hover:bg-primary')}
                title="Deadlines view"
                aria-label="Deadlines view"
              >
                <Target className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setSelectionMode(true)}
                className={iconButtonClass}
                title="Select tasks"
                aria-label="Select tasks"
              >
                <CheckSquare className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={handleGoToToday}
                className={iconButtonClass}
                title="Go to today"
                aria-label="Go to today"
              >
                <Calendar className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className={iconButtonClass}
                title="Agenda settings"
                aria-label="Agenda settings"
              >
                <SlidersHorizontal className="h-5 w-5" />
              </button>
            </div>
          </>
        )}
      </header>

      {/* Week Strip */}
      <AgendaWeekStrip
        selectedDate={selectedDate}
        onDateSelect={setSelectedDate}
      />

      <div className="flex gap-2 overflow-x-auto pt-4 scrollbar-hide" role="group" aria-label="Filter by date">
        {AGENDA_DATE_FILTERS.map((filter) => (
          <button key={filter.id} type="button" aria-pressed={dateFilter === filter.id} onClick={() => setDateFilter(filter.id)}
            className={cn('h-11 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors', dateFilter === filter.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted')}>
            {filter.label}
          </button>
        ))}
      </div>

      <div className="flex gap-2 overflow-x-auto py-3 scrollbar-hide" role="group" aria-label="Filter agenda">
        {filters.map((filter) => (
          <button
            key={filter.id}
            type="button"
            aria-pressed={typeFilter === filter.id}
            onClick={() => setTypeFilter(filter.id)}
            className={cn(
              'h-11 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors',
              typeFilter === filter.id
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card hover:bg-muted'
            )}
          >
            {filter.label}
          </button>
        ))}
      </div>

      {/* Items List by Date */}
      <div className="flex-1 overflow-y-auto pb-6">
        {/* Deadlines Mode */}
        {deadlinesMode ? (
          deadlineItems.length > 0 ? (
            <div>
              {/* Urgency groups */}
              {(['overdue', 'today', 'week', 'later'] as const).map(urgency => {
                const items = deadlineItems.filter(d => d.urgency === urgency);
                if (items.length === 0) return null;
                const labels = {
                  overdue: { text: 'Overdue', color: 'text-destructive' },
                  today: { text: 'Due Today', color: 'text-orange-500' },
                  week: { text: 'This Week', color: 'text-yellow-500' },
                  later: { text: 'Upcoming', color: 'text-muted-foreground' },
                };
                const label = labels[urgency];
                return (
                  <div key={urgency}>
                    <div className="sticky top-0 z-10 flex items-center gap-2 bg-background py-3">
                      <div className={cn(
                        "w-2 h-2 rounded-full",
                        urgency === 'overdue' ? 'bg-destructive' :
                        urgency === 'today' ? 'bg-orange-500' :
                        urgency === 'week' ? 'bg-yellow-500' : 'bg-muted-foreground'
                      )} />
                      <h2 className={cn("font-display text-lg font-bold", label.color)}>
                        {label.text} ({items.length})
                      </h2>
                    </div>
                    <div className="cd-card px-4 py-1">
                      {items.map(({ task }) => (
                        <TaskCard key={task.id} task={task} isCompleted={false} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div>
              <EmptyState
                icon={<Target className="w-8 h-8" />}
                title="No deadlines"
                description="All tasks are completed!"
              />
            </div>
          )
        ) : filteredDates.length > 0 ? (
          <div>
            {filteredDates.map((dateKey) => {
              const items = groupedItems[dateKey];
              
              if (!items || items.length === 0) return null;
              
              return (
                <div key={dateKey}>
                  {/* Date Header */}
                  <div className="sticky top-0 z-10 bg-background py-3">
                    <h2 className="font-display text-lg font-bold">
                      {getDateLabel(dateKey)}
                    </h2>
                  </div>

                  {/* Items for this date */}
                  <div className="cd-card px-4 py-1">
                    {items.map((item) => {
                      if (item.type === 'task') {
                        return (
                          <TaskCard 
                            key={item.id} 
                            task={item.taskData} 
                            isCompleted={item.taskData.is_completed} 
                          />
                        );
                      } else {
                        // Render class card
                        const subject = getSubject(item.classData.subject_id);
                        if (!subject) return null;
                        
                        return (
                          <div
                            key={item.id}
                            className="flex items-center gap-3 border-b border-border py-4 last:border-0"
                          >
                            <span className="w-12 shrink-0 text-sm tabular-nums text-muted-foreground">
                              {item.classData.start_time.slice(0, 5)}
                            </span>
                            <span
                              className="h-3 w-3 shrink-0 rounded-full border-[3px] border-border bg-card"
                              style={{ borderColor: subject.color }}
                              aria-hidden="true"
                            />
                            <div className="min-w-0 flex-1">
                              <h3 title={subject.name} className="flex items-start gap-2 font-semibold leading-snug">
                                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: subject.color }} aria-hidden="true" />
                                <span className="min-w-0 [overflow-wrap:anywhere] line-clamp-2">{subject.name}</span>
                              </h3>
                              <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                                <span>{formatTime(item.classData.start_time)}</span>
                                <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>{formatTime(item.classData.end_time)}</span>
                                {item.classData.room && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span className="truncate">{item.classData.room}</span>
                                  </>
                                )}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-full bg-primary/10 px-2 py-1 text-xs font-bold text-primary">
                              Class
                            </span>
                          </div>
                        );
                      }
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div>
            <EmptyState
              icon={<CheckCircle2 className="w-8 h-8" />}
              title="All caught up!"
              description={settings.showUpcomingClasses 
                ? "No tasks or classes to show" 
                : "No tasks to show"}
            />
          </div>
        )}

      </div>

      {/* Bulk Actions Bar */}
      {selectionMode && selectedIds.size > 0 && (
        <div className="fixed bottom-[calc(96px+env(safe-area-inset-bottom))] left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-border bg-card p-2 shadow-xl md:bottom-8">
          <button
            onClick={handleBulkComplete}
            disabled={bulkUpdate.isPending}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary/10 text-primary text-sm font-medium hover:bg-primary/20 transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            Complete
          </button>
          <button
            onClick={() => setBulkPriorityOpen(!bulkPriorityOpen)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-muted text-foreground text-sm font-medium hover:bg-muted/80 transition-colors"
          >
            <AlertTriangle className="w-4 h-4" />
            Priority
          </button>
          <button
            onClick={handleBulkDelete}
            disabled={bulkDelete.isPending}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-destructive/10 text-destructive text-sm font-medium hover:bg-destructive/20 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            Delete
          </button>
        </div>
      )}

      {/* Bulk Priority Picker */}
      {bulkPriorityOpen && (
        <div className="fixed bottom-[calc(160px+env(safe-area-inset-bottom))] left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-border bg-card p-3 shadow-xl md:bottom-24">
          {(['low', 'medium', 'high'] as const).map((p) => (
            <button
              key={p}
              onClick={() => handleBulkPriority(p)}
              className={cn(
                'px-4 py-2 rounded-xl text-sm font-medium capitalize transition-colors',
                p === 'high' ? 'bg-destructive/10 text-destructive hover:bg-destructive/20' :
                p === 'medium' ? 'bg-yellow-500/10 text-yellow-600 hover:bg-yellow-500/20' :
                'bg-green-500/10 text-green-600 hover:bg-green-500/20'
              )}
            >
              {p}
            </button>
          ))}
        </div>
      )}

      {/* Settings Sheet */}
      <AgendaSettingsSheet
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        settings={settings}
        onSettingsChange={setSettings}
      />
      
      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Task?</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. The task will be permanently deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleDelete} 
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteTask.isPending}
            >
              {deleteTask.isPending ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      
      {/* Edit Form - Desktop Dialog */}
      {!isMobile && (
        <Dialog open={!!editTask} onOpenChange={(open) => !open && requestEditClose()}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Edit Task</DialogTitle>
            </DialogHeader>
            {editTask && (
              <EditTaskForm 
                task={editTask} 
                onClose={() => { setEditTask(null); setEditDirty(false); }} onDirtyChange={setEditDirty} discardSignal={editDiscardSignal}
              />
            )}
          </DialogContent>
        </Dialog>
      )}
      
      {/* Edit Form - Mobile Sheet */}
      {isMobile && (
        <Sheet open={!!editTask} onOpenChange={(open) => !open && requestEditClose()}>
          <SheetContent side="bottom" className="h-auto max-h-[90vh] rounded-t-2xl overflow-y-auto">
            <SheetHeader>
              <SheetTitle>Edit Task</SheetTitle>
            </SheetHeader>
            <div className="pt-4 pb-8">
              {editTask && (
                <EditTaskForm 
                  task={editTask} 
                  onClose={() => { setEditTask(null); setEditDirty(false); }} onDirtyChange={setEditDirty} discardSignal={editDiscardSignal}
                />
              )}
            </div>
          </SheetContent>
        </Sheet>
      )}
      
      {/* Task Detail Sheet */}
      <TaskDetailSheet
        task={viewTask}
        open={!!viewTask}
        onOpenChange={(open) => !open && setViewTask(null)}
        onEdit={(task) => {
          setViewTask(null);
          setEditTask(task);
        }}
      />
    </div>
  );
}

export default AgendaPage;
