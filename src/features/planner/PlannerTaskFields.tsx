import { useRef, useState } from 'react';
import { Camera, FileText, ImagePlus, Loader2, Paperclip, Plus, Tag, Timer, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAuth } from '@/features/auth/AuthProvider';
import { supabase } from '@/integrations/supabase/client';
import { cn } from '@/lib/utils';
import { cancelTaskReminder, requestNotificationPermissionOnTap } from '@/lib/offline/native';
import {
  MAX_ATTACHMENT_TOTAL_BYTES, attachmentsWithinBudget, dataUrlDecodedBytes,
} from './planner-logic';

export interface PlannerSubtask { id: string; title: string; is_completed: boolean }
export interface PlannerAttachment { name: string; url: string; type: string; size: number }
export interface PlannerTaskExtra {
  category: string | null; durationMinutes: number | null; color: string | null;
  remindMinutes: number | null; subtasks: PlannerSubtask[]; attachments: PlannerAttachment[];
}
export const emptyPlannerExtra = (): PlannerTaskExtra => ({
  category: null, durationMinutes: null, color: null, remindMinutes: null, subtasks: [], attachments: [],
});
const CATEGORIES = ['Written', 'Oral', 'Quiz', 'Assignment', 'Lab', 'Project', 'Other'];
const COLORS = ['#15803d', '#2563eb', '#7c3aed', '#db2777', '#ea580c', '#ca8a04'];
const REMIND = [
  { label: 'At time', value: 0 }, { label: '5 min', value: 5 }, { label: '15 min', value: 15 },
  { label: '1 hour', value: 60 }, { label: '1 day', value: 1440 },
];

export function PlannerTaskFields({ value, onChange, taskId }: { value: PlannerTaskExtra; onChange: (v: PlannerTaskExtra) => void; taskId?: string }) {
  const { user } = useAuth();
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [uploading, setUploading] = useState(false);
  const pdfRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<PlannerTaskExtra>) => onChange({ ...value, ...patch });

  const upload = async (files: FileList | null, allowed: string[]) => {
    if (!files?.length) return;
    if (!user) { toast.error('Sign in to add attachments'); return; }
    setUploading(true);
    try {
      const added: PlannerAttachment[] = [];
      for (const file of Array.from(files)) {
        if (!allowed.includes(file.type)) { toast.error(`Unsupported file: ${file.name}`); continue; }
        if (value.attachments.length + added.length >= 20) { toast.error('Max 20 attachments'); break; }
        // Attachments are stored inline as base64 inside a
        // 524288-byte request body: the honest cap is 350 KB of
        // files in total. PDFs cannot shrink, so reject early;
        // images may shrink on upload, so they are checked on
        // their actual stored size below.
        if (!file.type.startsWith('image/') && file.size > MAX_ATTACHMENT_TOTAL_BYTES) {
          toast.error(`File too large (max 350 KB total): ${file.name}`); continue;
        }
        const ext = file.name.split('.').pop()?.toLowerCase() || 'bin';
        const path = `${user.id}/planner/${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
        const { error } = await supabase.storage.from('classroom-files').upload(path, file);
        if (error) { toast.error(`Upload failed: ${file.name}`); continue; }
        const { data } = supabase.storage.from('classroom-files').getPublicUrl(path);
        if (!data.publicUrl) { toast.error(`Upload failed: ${file.name}`); continue; }
        // Record the actual stored mime/size (a shrunk image is a
        // smaller JPEG), which the server verifies against the
        // decoded base64.
        const decoded = dataUrlDecodedBytes(data.publicUrl);
        const candidate: PlannerAttachment = {
          name: file.name, url: data.publicUrl,
          type: decoded?.mime ?? file.type, size: decoded?.bytes ?? file.size,
        };
        if (!attachmentsWithinBudget([...value.attachments, ...added], candidate)) {
          toast.error(`Attachments too large together (max 350 KB total): ${file.name}`); continue;
        }
        added.push(candidate);
      }
      if (added.length) set({ attachments: [...value.attachments, ...added].slice(0, 20) });
    } finally { setUploading(false); }
  };

  return (
    <div className="space-y-4 px-1 py-2" data-testid="planner-task-fields">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Tag className="h-4 w-4" />Category</label>
          <Select value={value.category || 'none'} onValueChange={(v) => set({ category: v === 'none' ? null : v })}>
            <SelectTrigger className="min-h-11 rounded-xl"><SelectValue placeholder="Category" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No category</SelectItem>
              {CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div>
          <label htmlFor="planner-duration" className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Timer className="h-4 w-4" />Duration (min)</label>
          <Input id="planner-duration" type="number" min={1} max={10080} inputMode="numeric" placeholder="Not set"
            value={value.durationMinutes ?? ''} className="min-h-11 rounded-xl"
            onChange={(e) => set({ durationMinutes: e.target.value ? Math.max(1, Math.min(10080, Number(e.target.value))) : null })} />
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-xs font-medium text-muted-foreground">Remind me</p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Remind me">
          <button type="button" aria-pressed={value.remindMinutes === null} onClick={() => { set({ remindMinutes: null }); if (taskId) void cancelTaskReminder(taskId).catch(() => false); }}
            className={cn('min-h-11 rounded-full px-3 text-xs font-semibold', value.remindMinutes === null ? 'bg-primary text-primary-foreground' : 'bg-muted')}>Off</button>
          {REMIND.map((r) => (
            <button key={r.value} type="button" aria-pressed={value.remindMinutes === r.value} onClick={() => {
              set({ remindMinutes: r.value });
              void requestNotificationPermissionOnTap().then((granted) => {
                if (!granted) toast.error('Notifications are off. Reminder saved, but no alert will show.');
              }).catch(() => undefined);
            }}
              className={cn('min-h-11 rounded-full px-3 text-xs font-semibold', value.remindMinutes === r.value ? 'bg-primary text-primary-foreground' : 'bg-muted')}>
              {r.label} before
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-xs font-medium text-muted-foreground">Color</p>
        <div className="flex gap-2" role="group" aria-label="Color">
          {COLORS.map((color) => (
            <button key={color} type="button" aria-label={`Color ${color}`} aria-pressed={value.color === color}
              onClick={() => set({ color: value.color === color ? null : color })}
              className={cn('h-11 w-11 rounded-full active:scale-95', value.color === color && 'ring-2 ring-primary ring-offset-2 ring-offset-background')}
              style={{ backgroundColor: color }} />
          ))}
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-xs font-medium text-muted-foreground">Subtasks</p>
        {value.subtasks.map((subtask) => (
          <div key={subtask.id} className="flex min-h-11 items-center gap-2 border-b border-border py-1.5 last:border-0">
            <span className="min-w-0 flex-1 truncate text-sm">{subtask.title}</span>
            <button type="button" aria-label={`Remove subtask ${subtask.title}`}
              onClick={() => set({ subtasks: value.subtasks.filter((s) => s.id !== subtask.id) })}
              className="grid h-11 w-11 place-items-center rounded-xl text-destructive active:scale-95"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        <div className="flex gap-2">
          <Input value={subtaskTitle} onChange={(e) => setSubtaskTitle(e.target.value)} placeholder="Add subtask"
            className="min-h-11 rounded-xl" aria-label="Subtask title"
            onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
          <button type="button" aria-label="Add subtask" disabled={!subtaskTitle.trim()}
            onClick={() => { set({ subtasks: [...value.subtasks, { id: crypto.randomUUID(), title: subtaskTitle.trim(), is_completed: false }] }); setSubtaskTitle(''); }}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground disabled:opacity-40 active:scale-95">
            <Plus className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div>
        <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Paperclip className="h-4 w-4" />Attachments<span className="ml-auto text-[11px]">Max 350 KB total</span></p>
        {value.attachments.map((attachment) => (
          <div key={attachment.url} className="flex min-h-11 items-center gap-2 border-b border-border py-1.5 last:border-0">
            <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
            <a href={attachment.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate text-sm font-medium text-primary">{attachment.name}</a>
            <button type="button" aria-label={`Remove attachment ${attachment.name}`}
              onClick={() => set({ attachments: value.attachments.filter((a) => a.url !== attachment.url) })}
              className="grid h-11 w-11 place-items-center rounded-xl text-destructive active:scale-95"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: 'PDF', icon: FileText, ref: pdfRef },
            { label: 'Photo', icon: ImagePlus, ref: photoRef },
            { label: 'Camera', icon: Camera, ref: cameraRef },
          ].map(({ label, icon: Icon, ref }) => (
            <button key={label} type="button" disabled={uploading} onClick={() => ref.current?.click()}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card text-sm font-semibold disabled:opacity-50 active:scale-95">
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4 text-primary" />}{label}
            </button>
          ))}
        </div>
        <input ref={pdfRef} type="file" accept="application/pdf" multiple className="hidden" aria-label="Attach PDF"
          onChange={(e) => { void upload(e.target.files, ['application/pdf']); e.target.value = ''; }} />
        <input ref={photoRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple className="hidden" aria-label="Attach photo"
          onChange={(e) => { void upload(e.target.files, ['image/jpeg', 'image/png', 'image/webp', 'image/gif']); e.target.value = ''; }} />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" aria-label="Take photo"
          onChange={(e) => { void upload(e.target.files, ['image/jpeg', 'image/png', 'image/webp', 'image/gif']); e.target.value = ''; }} />
      </div>
    </div>
  );
}
