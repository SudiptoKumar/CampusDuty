import { useState } from 'react';
import { UserCheck, MoreVertical, Pencil, Trash2, Calendar, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AddAttendanceForm } from './components/AddAttendanceForm';
import { useSubjects } from '@/hooks/useSubjects';
import { useAttendance, useDeleteAttendance } from '@/hooks/useAttendance';
import { useIsMobile } from '@/hooks/use-mobile';
import { EmptyState } from '@/components/shared/EmptyState';
import { PageHeader, pageCardClassName } from '@/components/shared/PageHeader';
import { EditAttendanceForm } from './components/EditAttendanceForm';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { Database } from '@/integrations/supabase/types';

type Attendance = Database['public']['Tables']['attendance']['Row'];

export function AttendancePage() {
  const { data: attendance, isLoading, isError, refetch } = useAttendance();
  const { data: subjects } = useSubjects();
  const deleteAttendance = useDeleteAttendance();
  const isMobile = useIsMobile();
  
  const [view, setView] = useState<'stats' | 'records'>('stats');
  const [deleteTarget, setDeleteTarget] = useState<Attendance | null>(null);
  const [editRecord, setEditRecord] = useState<Attendance | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  
  const getSubject = (id: string) => subjects?.find((s) => s.id === id);
  
  // Calculate attendance stats per subject
  const attendanceStats = (subjects ?? []).map((subject) => {
    const records = attendance?.filter((a) => a.subject_id === subject.id) ?? [];
    const present = records.filter((a) => a.status === 'present').length;
    const absent = records.filter((a) => a.status === 'absent' && !a.excused).length;
    const excused = records.filter((a) => a.excused).length;
    const tardy = records.filter((a) => a.status === 'tardy').length;
    const total = records.length;
    const rate = total > 0 ? (present / total) * 100 : 100;
    
    return {
      subject,
      present,
      absent,
      excused,
      tardy,
      total,
      rate,
    };
  }).filter((s) => s.total > 0);
  
  const handleDelete = async () => {
    if (!deleteTarget || deleteAttendance.isPending) return;
    // Target guard: record must still exist unchanged.
    const current = attendance?.find((a) => a.id === deleteTarget.id);
    if (!current || current.date !== deleteTarget.date || current.status !== deleteTarget.status) {
      setDeleteTarget(null);
      return;
    }
    try {
      await deleteAttendance.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
    } catch { /* toast in hook; dialog stays open */ }
  };
  
  const getStatusColor = (status: string) => {
    switch (status) {
      case 'present': return 'bg-primary/10 text-primary';
      case 'absent': return 'bg-destructive/10 text-destructive';
      case 'tardy': return 'bg-muted text-[var(--cd-warning)]';
      case 'left_early': return 'bg-muted text-[var(--cd-warning)]';
      default: return 'bg-muted text-muted-foreground';
    }
  };
  
  const getStatusLabel = (status: string) => {
    switch (status) {
      case 'present': return 'Present';
      case 'absent': return 'Absent';
      case 'tardy': return 'Tardy';
      case 'left_early': return 'Left Early';
      default: return status;
    }
  };

  const AttendanceRecordCard = ({ record }: { record: Attendance }) => {
    const subject = getSubject(record.subject_id);
    
    const cardContent = (
      <div className={`${pageCardClassName} p-4 sm:p-5 flex items-center gap-3 group`}>
        {subject && (
          <div 
            className="w-1 h-12 rounded-full"
            style={{ backgroundColor: subject.color }}
          />
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-medium">{subject?.name || 'Unknown'}</h3>
            {record.excused && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-[var(--cd-info)]">
                Excused
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 mt-1">
            <Calendar className="w-3 h-3 text-muted-foreground" />
            <span className="text-sm text-muted-foreground">
              {record.date && !Number.isNaN(new Date(record.date).getTime()) ? format(new Date(record.date), 'MMM d, yyyy') : 'No date'}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={cn(
            'text-xs px-2 py-1 rounded-full capitalize',
            getStatusColor(record.status)
          )}>
            {getStatusLabel(record.status)}
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={`More actions for ${subject?.name || 'attendance'} record`}
                title="Edit or delete record"
                className="grid h-11 w-11 shrink-0 place-items-center rounded-lg hover:bg-muted transition-colors"
              >
                <MoreVertical className="w-4 h-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="bg-popover border border-border z-50">
              <DropdownMenuItem onClick={() => setEditRecord(record)}>
                <Pencil className="w-4 h-4 mr-2" />
                Edit
              </DropdownMenuItem>
              <DropdownMenuItem 
                className="text-destructive focus:text-destructive"
                onClick={() => setDeleteTarget(record)}
              >
                <Trash2 className="w-4 h-4 mr-2" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    );
    
    return <div className="stagger-item">{cardContent}</div>;
  };

  if (isLoading && attendance === undefined) {
    return (
      <div className="p-4 md:p-6 lg:p-8 pb-24" aria-busy="true" aria-label="Loading attendance">
        <div className="h-8 w-40 animate-pulse rounded-lg bg-muted" />
        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={`${pageCardClassName} h-28 animate-pulse p-4`} />
          ))}
        </div>
      </div>
    );
  }

  // First-load failure must not render as "0 records": that read
  // as an error/empty page with no way to recover.
  if (isError && attendance === undefined) {
    return (
      <div className="p-4 md:p-6 lg:p-8 pb-24">
        <PageHeader icon={UserCheck} title="Attendance" description="Could not load records" className="mb-6" />
        <EmptyState
          icon={<UserCheck className="w-8 h-8" />}
          title="Attendance could not load"
          description="Check your connection and try again. Your records are safe."
          action={<Button className="min-h-11 px-5" onClick={() => void refetch()}>Try again</Button>}
        />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 lg:p-8 pb-24">
      <PageHeader
        icon={UserCheck}
        title="Attendance"
        description={`${attendance?.length ?? 0} record${(attendance?.length ?? 0) !== 1 ? 's' : ''}`}
        className="mb-6"
        actions={<Button className="h-11 rounded-xl px-4" onClick={() => setAddOpen(true)}><Plus className="mr-1 h-4 w-4" />Mark Attendance</Button>}
      />
      
      <Tabs value={view} onValueChange={(v) => setView(v as 'stats' | 'records')}>
        <TabsList className="mb-4 grid h-11 w-full grid-cols-2 rounded-xl p-1">
          <TabsTrigger value="stats" className="rounded-lg">
            Statistics
          </TabsTrigger>
          <TabsTrigger value="records" className="rounded-lg">
            Records ({attendance?.length ?? 0})
          </TabsTrigger>
        </TabsList>
        
        <TabsContent value="stats" className="mt-0">
          {attendanceStats.length > 0 ? (
            <div className="grid items-stretch gap-3 sm:grid-cols-2">
              {attendanceStats.map(({ subject, present, absent, excused, tardy, total, rate }) => (
                <div key={subject.id} className={`${pageCardClassName} flex h-full flex-col p-4 sm:p-5`}>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <div 
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: subject.color }}
                      />
                      <span className="font-medium">{subject.name}</span>
                    </div>
                    <span className={cn(
                      'text-lg font-bold',
                      rate >= 90 ? 'text-primary' : rate >= 75 ? 'text-[var(--cd-warning)]' : 'text-destructive'
                    )}>
                      {rate.toFixed(0)}%
                    </span>
                  </div>
                  
                  {/* Progress bar */}
                  <div className="h-2 bg-muted rounded-full overflow-hidden">
                    <div 
                      className={cn(
                        'h-full transition-all',
                        rate >= 90 ? 'bg-primary' : rate >= 75 ? 'bg-[var(--cd-warning)]' : 'bg-destructive'
                      )}
                      style={{ width: `${rate}%` }}
                    />
                  </div>
                  
                  <div className="mt-auto flex flex-wrap gap-x-4 gap-y-1 pt-3 text-xs text-muted-foreground">
                    <span>Present: {present}</span>
                    <span>Absent: {absent}</span>
                    <span>Tardy: {tardy}</span>
                    <span>Excused: {excused}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<UserCheck className="w-8 h-8" />}
              title="No attendance records"
              description="Start tracking your attendance for each class"
              action={<Button className="min-h-11 px-5" onClick={() => setAddOpen(true)}><Plus className="mr-1 h-4 w-4" />Mark Attendance</Button>}
            />
          )}
        </TabsContent>
        
        <TabsContent value="records" className="mt-0">
          {attendance && attendance.length > 0 ? (
            <div className="grid gap-3">
              {[...attendance]
                .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                .map((record) => (
                  <AttendanceRecordCard key={record.id} record={record} />
                ))}
            </div>
          ) : (
            <EmptyState
              icon={<UserCheck className="w-8 h-8" />}
              title="No attendance records"
              description="Start tracking your attendance for each class"
              action={<Button className="min-h-11 px-5" onClick={() => setAddOpen(true)}><Plus className="mr-1 h-4 w-4" />Mark Attendance</Button>}
            />
          )}
        </TabsContent>
      </Tabs>
      
      {/* Delete Confirmation */}
      {isMobile ? (
        <Sheet open={addOpen} onOpenChange={setAddOpen}>
          <SheetContent side="bottom" className="h-auto max-h-[90vh] rounded-t-2xl overflow-y-auto">
            <SheetHeader><SheetTitle>Mark Attendance</SheetTitle></SheetHeader>
            <div className="pt-4 pb-8"><AddAttendanceForm onClose={() => setAddOpen(false)} /></div>
          </SheetContent>
        </Sheet>
      ) : (
        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader><DialogTitle>Mark Attendance</DialogTitle></DialogHeader>
            <AddAttendanceForm onClose={() => setAddOpen(false)} />
          </DialogContent>
        </Dialog>
      )}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open && !deleteAttendance.isPending) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Record?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete {deleteTarget ? (getSubject(deleteTarget.subject_id)?.name || 'subject') : ''} attendance for {deleteTarget?.date} ({deleteTarget?.status})? This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={(e) => { e.preventDefault(); void handleDelete(); }} 
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteAttendance.isPending}
            >
              {deleteAttendance.isPending ? 'Deleting...' : 'Delete record'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      
      {/* Edit Form - Desktop Dialog */}
      {!isMobile && (
        <Dialog open={!!editRecord} onOpenChange={() => setEditRecord(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Edit Attendance</DialogTitle>
            </DialogHeader>
            {editRecord && (
              <EditAttendanceForm 
                attendance={editRecord} 
                onClose={() => setEditRecord(null)} 
              />
            )}
          </DialogContent>
        </Dialog>
      )}
      
      {/* Edit Form - Mobile Sheet */}
      {isMobile && (
        <Sheet open={!!editRecord} onOpenChange={() => setEditRecord(null)}>
          <SheetContent side="bottom" className="h-auto max-h-[90vh] rounded-t-2xl overflow-y-auto">
            <SheetHeader>
              <SheetTitle>Edit Attendance</SheetTitle>
            </SheetHeader>
            <div className="pt-4 pb-8">
              {editRecord && (
                <EditAttendanceForm 
                  attendance={editRecord} 
                  onClose={() => setEditRecord(null)} 
                />
              )}
            </div>
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

export default AttendancePage;
