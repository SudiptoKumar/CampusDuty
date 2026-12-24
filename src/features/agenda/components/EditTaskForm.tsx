import { useEffect, useRef, useState } from 'react';
import { useSubjects } from '@/hooks/useSubjects';
import { useUpdateTask } from '@/hooks/useTasks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { Database } from '@/integrations/supabase/types';
import { scheduleTaskReminder } from '@/lib/offline/native';
import { toast } from 'sonner';
import { PlannerTaskFields, type PlannerTaskExtra } from '@/features/planner/PlannerTaskFields';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';

type Task = Database['public']['Tables']['tasks']['Row'];
type TaskType = Database['public']['Enums']['task_type'];
type TaskPriority = Database['public']['Enums']['task_priority'];

interface EditTaskFormProps {
  task: Task;
  onClose: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  discardSignal?: number;
}

export function EditTaskForm({ task, onClose, onDirtyChange, discardSignal = 0 }: EditTaskFormProps) {
  const { data: subjects } = useSubjects();
  const updateTask = useUpdateTask();
  
  const [title, setTitle] = useState(task.title);
  const [subjectId, setSubjectId] = useState(task.subject_id || 'none');
  const [dueDate, setDueDate] = useState(task.due_date);
  const [dueTime, setDueTime] = useState(task.due_time || '');
  const [type, setType] = useState<TaskType>(task.type);
  const [priority, setPriority] = useState<TaskPriority>(task.priority);
  const [notes, setNotes] = useState(task.notes || '');
  const [recurrenceRule, setRecurrenceRule] = useState<string | null>(task.recurrence_rule || null);
  const initialExtra: PlannerTaskExtra = {
    category: task.category ?? null, durationMinutes: task.duration_minutes ?? null,
    color: task.color ?? null, remindMinutes: task.remind_minutes ?? null,
    subtasks: Array.isArray(task.subtasks) ? task.subtasks as unknown as PlannerTaskExtra['subtasks'] : [],
    attachments: Array.isArray(task.attachments) ? task.attachments as unknown as PlannerTaskExtra['attachments'] : [],
  };
  const [extra, setExtra] = useState<PlannerTaskExtra>(initialExtra);
  const [discardOpen, setDiscardOpen] = useState(false);
  const dirty = title !== task.title || subjectId !== (task.subject_id || 'none') || dueDate !== task.due_date || dueTime !== (task.due_time || '') || type !== task.type || priority !== task.priority || notes !== (task.notes || '') || recurrenceRule !== (task.recurrence_rule || null) || JSON.stringify(extra) !== JSON.stringify(initialExtra);
  const dirtyRef = useRef(false); dirtyRef.current = dirty;
  useEffect(() => { const guard = (e: BeforeUnloadEvent) => { if (dirtyRef.current) e.preventDefault(); }; window.addEventListener('beforeunload', guard); return () => window.removeEventListener('beforeunload', guard); }, []);
  const requestClose = () => { if (dirty) setDiscardOpen(true); else onClose(); };
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  const initialDiscardSignal = useRef(discardSignal);
  useEffect(() => { if (discardSignal > initialDiscardSignal.current) setDiscardOpen(true); }, [discardSignal]);
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!title.trim() || !dueDate) return;
    
    await updateTask.mutateAsync({
      id: task.id,
      title: title.trim(),
      subject_id: subjectId && subjectId !== 'none' ? subjectId : null,
      due_date: dueDate,
      due_time: dueTime || null,
      type,
      priority,
      notes: notes.trim() || null,
      recurrence_rule: recurrenceRule,
      category: extra.category,
      duration_minutes: extra.durationMinutes,
      color: extra.color,
      remind_minutes: extra.remindMinutes,
      subtasks: extra.subtasks as unknown as never,
      attachments: extra.attachments as unknown as never,
    });
    
    // Remind off cancels inside scheduleTaskReminder; a web or
    // permission-denied save schedules nothing and says so.
    const scheduled = await scheduleTaskReminder({ id: task.id, title: title.trim(), dueDate, dueTime, remindMinutes: extra.remindMinutes }).catch(() => false);
    if (extra.remindMinutes !== null && !scheduled) {
      toast.info('Reminder saved, but no alert was scheduled on this device.');
    }
    onClose();
  };
  
  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="space-y-2">
        <Label htmlFor="title">Title</Label>
        <Input
          id="title"
          placeholder="e.g., Chapter 5 Reading"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          autoFocus
        />
      </div>
      
      <div className="space-y-2">
        <Label>Subject (Optional)</Label>
        <Select value={subjectId} onValueChange={setSubjectId}>
          <SelectTrigger>
            <SelectValue placeholder="Select a subject" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">No Subject</SelectItem>
            {subjects?.map((subject) => (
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
      
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="dueDate">Due Date</Label>
          <Input
            id="dueDate"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="dueTime">Time (Optional)</Label>
          <Input
            id="dueTime"
            type="time"
            value={dueTime}
            onChange={(e) => setDueTime(e.target.value)}
          />
        </div>
      </div>
      
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Type</Label>
          <Select value={type} onValueChange={(v) => setType(v as TaskType)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="homework">Homework</SelectItem>
              <SelectItem value="exam">Exam</SelectItem>
              <SelectItem value="assignment">Assignment</SelectItem>
              <SelectItem value="reminder">Reminder</SelectItem>
            </SelectContent>
          </Select>
        </div>
        
        <div className="space-y-2">
          <Label>Priority</Label>
          <Select value={priority} onValueChange={(v) => setPriority(v as TaskPriority)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="low">Low</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="high">High</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      
      <div className="space-y-2">
        <Label>Repeat</Label>
        <div className="flex gap-2">
          {[
            { label: 'None', value: null },
            { label: 'Daily', value: 'daily' },
            { label: 'Weekly', value: 'weekly' },
            { label: 'Monthly', value: 'monthly' },
          ].map((option) => (
            <button
              key={option.label}
              type="button"
              onClick={() => setRecurrenceRule(option.value)}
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
      </div>
      
      <PlannerTaskFields value={extra} onChange={setExtra} taskId={task.id} />
      <div className="space-y-2">
        <Label htmlFor="notes">Notes (Optional)</Label>
        <Textarea
          id="notes"
          placeholder="Add notes..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
        />
      </div>
      
      <div className="flex gap-3 pt-4">
        <Button type="button" variant="outline" onClick={requestClose} className="flex-1 min-h-11">
          Cancel
        </Button>
        <Button 
          type="submit" 
          className="flex-1" 
          disabled={!title.trim() || !dueDate || updateTask.isPending}
        >
          {updateTask.isPending ? 'Saving...' : 'Save Changes'}
        </Button>
      </div>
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
