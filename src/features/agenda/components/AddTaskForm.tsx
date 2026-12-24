import { useEffect, useRef, useState } from 'react';
import { format } from 'date-fns';
import { CalendarDays, Bell, Paperclip, FileText, ListChecks, ChevronRight, Repeat } from 'lucide-react';
import { useSubjects } from '@/hooks/useSubjects';
import { useCreateTask } from '@/hooks/useTasks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { DatePickerSheet } from './DatePickerSheet';
import { TimePickerSheet } from './TimePickerSheet';
import type { Database } from '@/integrations/supabase/types';
import { scheduleTaskReminder } from '@/lib/offline/native';
import { toast } from 'sonner';
import { PlannerTaskFields, emptyPlannerExtra, type PlannerTaskExtra } from '@/features/planner/PlannerTaskFields';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';

type TaskType = Database['public']['Enums']['task_type'];
type TaskPriority = Database['public']['Enums']['task_priority'];

interface AddTaskFormProps {
  onClose: () => void;
  defaultType?: string | null;
  onDirtyChange?: (dirty: boolean) => void;
  discardSignal?: number;
}

function formatTimeDisplay(time: string): string {
  if (!time) return '';
  const [hours, minutes] = time.split(':').map(Number);
  const period = hours >= 12 ? 'PM' : 'AM';
  const displayHours = hours % 12 || 12;
  return `${displayHours}:${minutes.toString().padStart(2, '0')} ${period}`;
}

export function AddTaskForm({ onClose, defaultType, onDirtyChange, discardSignal = 0 }: AddTaskFormProps) {
  const { data: subjects } = useSubjects();
  const createTask = useCreateTask();
  
  const getInitialType = (): TaskType => {
    if (defaultType === 'reminder') return 'reminder';
    if (defaultType === 'exam') return 'exam';
    if (defaultType === 'homework') return 'homework';
    if (defaultType === 'assignment') return 'assignment';
    return 'homework';
  };
  
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [dueDate, setDueDate] = useState<Date | undefined>(undefined);
  const [dueTime, setDueTime] = useState('');
  const [type, setType] = useState<TaskType>(getInitialType());
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [notes, setNotes] = useState('');
  const [recurrenceRule, setRecurrenceRule] = useState<string | null>(null);
  const [extra, setExtra] = useState<PlannerTaskExtra>(emptyPlannerExtra());
  const [discardOpen, setDiscardOpen] = useState(false);
  const dirty = Boolean(title.trim() || subjectId || dueDate || dueTime || notes.trim() || recurrenceRule || type !== getInitialType() || priority !== 'medium' || extra.color || extra.category || extra.durationMinutes || extra.remindMinutes !== null || extra.subtasks.length || extra.attachments.length);
  const dirtyRef = useRef(false); dirtyRef.current = dirty;
  useEffect(() => { const guard = (e: BeforeUnloadEvent) => { if (dirtyRef.current) e.preventDefault(); }; window.addEventListener('beforeunload', guard); return () => window.removeEventListener('beforeunload', guard); }, []);
  const requestClose = () => { if (dirty) setDiscardOpen(true); else onClose(); };
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  const initialDiscardSignal = useRef(discardSignal);
  useEffect(() => { if (discardSignal > initialDiscardSignal.current) setDiscardOpen(true); }, [discardSignal]);
  
  // Sheet states
  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  const [showRecurrence, setShowRecurrence] = useState(false);
  const [timeSheetOpen, setTimeSheetOpen] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!title.trim() || !dueDate) return;
    
    const created = await createTask.mutateAsync({
      title: title.trim(),
      subject_id: subjectId && subjectId !== 'none' ? subjectId : null,
      due_date: format(dueDate, 'yyyy-MM-dd'),
      due_time: dueTime || null,
      type,
      priority,
      notes: notes.trim() || null,
      is_completed: false,
      category: extra.category,
      duration_minutes: extra.durationMinutes,
      color: extra.color,
      remind_minutes: extra.remindMinutes,
      subtasks: extra.subtasks as unknown as never,
      attachments: extra.attachments as unknown as never,
      recurrence_rule: recurrenceRule,
    });
    
    // Stable per-task reminder id (server id, or the offline id
    // until sync moves it), never the title: two tasks with the
    // same title must not share or cancel each other's alert.
    const scheduled = await scheduleTaskReminder({ id: created.id, title: title.trim(), dueDate: format(dueDate, 'yyyy-MM-dd'), dueTime, remindMinutes: extra.remindMinutes }).catch(() => false);
    if (extra.remindMinutes !== null && !scheduled) {
      toast.info('Reminder saved, but no alert was scheduled on this device.');
    }
    onClose();
  };
  
  const getTypeLabel = () => {
    switch (type) {
      case 'reminder': return 'Reminder';
      case 'exam': return 'Exam';
      case 'homework': return 'Homework';
      case 'assignment': return 'Assignment';
      default: return 'Task';
    }
  };
  
  return (
    <form onSubmit={handleSubmit} className="flex flex-col h-full">
      {/* Title Input - Clean, minimal */}
      <div className="px-1 py-2">
        <Input
          placeholder="Add a title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="text-lg border-0 px-0 h-auto focus-visible:ring-0 bg-transparent placeholder:text-muted-foreground/60"
          autoFocus
        />
      </div>
      
      {/* Type selector: exam/assignment must be reachable from Agenda
          itself, not only from the Overview quick-add menu. */}
      <div className="px-1 pt-2" role="group" aria-label="Task type">
        <p className="mb-2 text-xs font-medium text-muted-foreground">Type</p>
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-muted/50 p-1">
          {([
            ['homework', 'Homework'],
            ['assignment', 'Assignment'],
            ['exam', 'Exam'],
            ['reminder', 'Reminder'],
          ] as [TaskType, string][]).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={type === value}
              onClick={() => setType(value)}
              className={cn(
                'min-h-11 rounded-lg px-1 text-xs font-semibold transition-colors',
                type === value
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Action Items - List style */}
      <div className="flex-1 space-y-1 py-4">
        {/* Date Selection */}
        <button
          type="button"
          onClick={() => setDateSheetOpen(true)}
          className={cn(
            'w-full flex items-center gap-4 px-1 py-3 rounded-xl transition-colors hover:bg-muted/40',
            dueDate && 'text-foreground'
          )}
        >
          <div className={cn(
            'w-10 h-10 rounded-full flex items-center justify-center',
            dueDate ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'
          )}>
            <CalendarDays className="w-5 h-5" />
          </div>
          <span className={cn('flex-1 text-left', !dueDate && 'text-muted-foreground')}>
            {dueDate ? format(dueDate, 'EEEE, MMM d, yyyy') : 'Add date'}
          </span>
          <ChevronRight className="w-5 h-5 text-muted-foreground/50" />
        </button>
        
        {/* Time/Reminder Selection */}
        <button
          type="button"
          onClick={() => setTimeSheetOpen(true)}
          className={cn(
            'w-full flex items-center gap-4 px-1 py-3 rounded-xl transition-colors hover:bg-muted/40',
            dueTime && 'text-foreground'
          )}
        >
          <div className={cn(
            'w-10 h-10 rounded-full flex items-center justify-center',
            dueTime ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'
          )}>
            <Bell className="w-5 h-5" />
          </div>
          <span className={cn('flex-1 text-left', !dueTime && 'text-muted-foreground')}>
            {dueTime ? `Remind me at ${formatTimeDisplay(dueTime)}` : 'Remind me'}
          </span>
          <ChevronRight className="w-5 h-5 text-muted-foreground/50" />
        </button>
        
        {/* Subject Selection (for homework/exam) */}
        {(type === 'homework' || type === 'exam' || type === 'assignment') && subjects && subjects.length > 0 && (
          <div className="px-1 py-3">
            <Select value={subjectId} onValueChange={setSubjectId}>
              <SelectTrigger className="h-auto py-3 rounded-xl border-0 bg-muted/40 hover:bg-muted/60">
                <div className="flex items-center gap-3">
                  <div className="w-6 h-6 rounded-full bg-muted flex items-center justify-center">
                    <ListChecks className="w-4 h-4 text-muted-foreground" />
                  </div>
                  <SelectValue placeholder="Link to subject (optional)" />
                </div>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No Subject</SelectItem>
                {subjects.map((subject) => (
                  <SelectItem key={subject.id} value={subject.id}>
                    <div className="flex items-center gap-2">
                      <div 
                        className="w-3 h-3 rounded-full" 
                        style={{ backgroundColor: subject.color }} 
                      />
                      {subject.name}
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        
        {/* Recurrence */}
        <button
          type="button"
          onClick={() => setShowRecurrence(!showRecurrence)}
          className="w-full flex items-center gap-4 px-1 py-3 rounded-xl transition-colors hover:bg-muted/40"
        >
          <div className={cn(
            'w-10 h-10 rounded-full flex items-center justify-center',
            recurrenceRule ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'
          )}>
            <Repeat className="w-5 h-5" />
          </div>
          <span className={cn('flex-1 text-left', !recurrenceRule && 'text-muted-foreground')}>
            {recurrenceRule ? `Repeats ${recurrenceRule}` : 'Repeat'}
          </span>
          <ChevronRight className="w-5 h-5 text-muted-foreground/50" />
        </button>
        
        {showRecurrence && (
          <div className="flex gap-2 px-14 py-2">
            {[
              { label: 'None', value: null },
              { label: 'Daily', value: 'daily' },
              { label: 'Weekly', value: 'weekly' },
              { label: 'Monthly', value: 'monthly' },
            ].map((option) => (
              <button
                key={option.label}
                type="button"
                onClick={() => {
                  setRecurrenceRule(option.value);
                  setShowRecurrence(false);
                }}
                className={cn(
                  'px-3 py-1.5 rounded-full text-xs font-medium transition-colors',
                  recurrenceRule === option.value
                    ? 'bg-primary/20 text-primary'
                    : 'bg-muted text-muted-foreground hover:bg-muted/80'
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        )}
        
        <PlannerTaskFields value={extra} onChange={setExtra} />

        {/* Notes */}
        <button
          type="button"
          onClick={() => setShowNotes(!showNotes)}
          className="w-full flex items-center gap-4 px-1 py-3 rounded-xl transition-colors hover:bg-muted/40"
        >
          <div className={cn(
            'w-10 h-10 rounded-full flex items-center justify-center',
            notes ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'
          )}>
            <FileText className="w-5 h-5" />
          </div>
          <span className={cn('flex-1 text-left', !notes && 'text-muted-foreground')}>
            {notes ? 'Note added' : 'Add a note'}
          </span>
          <ChevronRight className="w-5 h-5 text-muted-foreground/50" />
        </button>
        
        {showNotes && (
          <div className="px-1 py-2">
            <Textarea
              placeholder="Write your notes here..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="rounded-xl bg-muted/40 border-0 focus-visible:ring-1"
            />
          </div>
        )}
        
        {/* Priority (Hidden but can be added if needed) */}
        <div className="px-1 py-3">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Priority:</span>
            <div className="flex gap-1">
              {(['low', 'medium', 'high'] as TaskPriority[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriority(p)}
                  className={cn(
                    'px-3 py-1 rounded-full text-xs font-medium transition-colors capitalize',
                    priority === p 
                      ? p === 'high' 
                        ? 'bg-red-500/20 text-red-500' 
                        : p === 'medium'
                          ? 'bg-yellow-500/20 text-yellow-600'
                          : 'bg-green-500/20 text-green-600'
                      : 'bg-muted text-muted-foreground hover:bg-muted/80'
                  )}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
      
      {/* Footer Actions */}
      <div className="flex gap-3 pt-4 border-t border-border/30">
        <Button type="button" variant="ghost" onClick={requestClose} className="flex-1 min-h-11">
          Cancel
        </Button>
        <Button 
          type="submit" 
          className="flex-1" 
          disabled={!title.trim() || !dueDate || createTask.isPending}
        >
          {createTask.isPending ? 'Saving...' : 'Save'}
        </Button>
      </div>
      
      {/* Bottom Sheets */}
      <DatePickerSheet
        open={dateSheetOpen}
        onOpenChange={setDateSheetOpen}
        value={dueDate}
        onSelect={setDueDate}
      />
      
      <TimePickerSheet
        open={timeSheetOpen}
        onOpenChange={setTimeSheetOpen}
        value={dueTime}
        onSelect={setDueTime}
      />
      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard changes?</AlertDialogTitle>
            <AlertDialogDescription>Your unsaved changes will be lost.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={onClose}>Discard</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
