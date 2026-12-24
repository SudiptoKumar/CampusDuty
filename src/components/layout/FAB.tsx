import { useState, forwardRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, X, Bell, Calendar, BookOpen } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '@/lib/utils';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { AddTaskForm } from '@/features/agenda/components/AddTaskForm';

interface FABProps {
  action: string;
  label: string;
  /** 'nav' renders the raised centre button of the mobile bottom nav. */
  variant?: 'fab' | 'nav';
}

interface QuickAddOption {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  taskType?: string;
}

const quickAddOptions: QuickAddOption[] = [
  { id: 'reminder', label: 'Reminder', icon: Bell, taskType: 'reminder' },
  { id: 'exam', label: 'Exam', icon: Calendar, taskType: 'exam' },
  { id: 'homework', label: 'Homework', icon: BookOpen, taskType: 'homework' },
];

export const FAB = forwardRef<HTMLButtonElement, FABProps>(({ action, label, variant = 'fab' }, ref) => {
  const [isOpen, setIsOpen] = useState(false);
  const [activeForm, setActiveForm] = useState<string | null>(null);
  const [selectedTaskType, setSelectedTaskType] = useState<string | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [discardSignal, setDiscardSignal] = useState(0);
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  
  const handleClick = () => {
    if (action === 'quick') {
      setIsOpen(!isOpen);
    } else if (action === 'subject') {
      navigate('/subjects/add');
    } else if (action === 'teacher') {
      navigate('/teachers/add');
    } else if (action === 'class') {
      navigate('/timetable/add');
    } else if (action === 'note') {
      navigate('/notes/new');
    } else {
      setActiveForm(action);
    }
  };
  
  const handleQuickAdd = (option: QuickAddOption) => {
    setIsOpen(false);
    setSelectedTaskType(option.taskType || null);
    setActiveForm('task');
  };
  
  const handleClose = () => {
    setActiveForm(null);
    setSelectedTaskType(null);
    setFormDirty(false);
  };
  const requestClose = () => {
    if (formDirty) setDiscardSignal((n) => n + 1);
    else handleClose();
  };
  
  const getFormTitle = () => {
    if (selectedTaskType === 'reminder') return 'Add Reminder';
    if (selectedTaskType === 'exam') return 'Add Exam';
    if (selectedTaskType === 'homework') return 'Add Homework';
    return 'Add Task';
  };

  return (
    <>
      {/* Backdrop overlay with fade animation */}
      <AnimatePresence>
        {isOpen && (
          <motion.div 
            className="fixed inset-0 bg-black/60 z-40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => setIsOpen(false)}
            role="presentation"
            aria-hidden="true"
          />
        )}
      </AnimatePresence>
      
      {/* Quick Add Options with spring animations */}
      <AnimatePresence>
        {isOpen && (
          <div 
            className={cn(
              'fixed z-50 flex flex-col gap-3',
              variant === 'nav'
                ? 'bottom-28 left-1/2 -translate-x-1/2 items-center'
                : 'bottom-24 right-4 items-end'
            )}
            role="menu"
            aria-label="Quick add options"
          >
            {quickAddOptions.map((option, index) => {
              const Icon = option.icon;
              return (
                <motion.button
                  key={option.id}
                  onClick={() => handleQuickAdd(option)}
                  className="flex items-center gap-3"
                  role="menuitem"
                  aria-label={`Add ${option.label}`}
                  initial={{ opacity: 0, x: 50, scale: 0.8 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={{ opacity: 0, x: 30, scale: 0.9 }}
                  transition={{
                    type: "spring",
                    stiffness: 400,
                    damping: 25,
                    delay: (quickAddOptions.length - 1 - index) * 0.05,
                  }}
                  whileHover={{ scale: 1.05 }}
                  whileTap={{ scale: 0.95 }}
                >
                  <motion.span 
                    className="rounded-lg border border-border bg-card px-3 py-1.5 text-sm font-semibold text-foreground shadow-sm"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: (quickAddOptions.length - 1 - index) * 0.05 + 0.1 }}
                    aria-hidden="true"
                  >
                    {option.label}
                  </motion.span>
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-card shadow-lg">
                    <Icon className="w-5 h-5 text-foreground/80" aria-hidden="true" />
                  </div>
                </motion.button>
              );
            })}
          </div>
        )}
      </AnimatePresence>
      
      {/* FAB Button with rotation animation */}
      <motion.button
        ref={ref}
        onClick={handleClick}
        className={cn(
          variant === 'nav'
            ? 'relative z-10 -mt-6 grid h-[52px] w-[52px] place-items-center rounded-full border-4 border-background bg-primary text-primary-foreground shadow-[0_10px_24px_rgba(21,128,61,0.3)]'
            : 'fab z-50'
        )}
        aria-label={isOpen ? 'Close quick add menu' : label}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        animate={{ rotate: isOpen ? 45 : 0 }}
        transition={{ type: "spring", stiffness: 300, damping: 20 }}
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
      >
        <Plus className="w-6 h-6" aria-hidden="true" />
      </motion.button>
      
      {/* Form Modal/Sheet */}
      {isMobile ? (
        <Sheet open={!!activeForm} onOpenChange={(open) => !open && requestClose()}>
          <SheetContent side="bottom" className="h-[85vh] rounded-t-3xl flex flex-col">
            <SheetHeader className="pb-4 flex-shrink-0">
              <SheetTitle>{getFormTitle()}</SheetTitle>
            </SheetHeader>
            <div className="overflow-y-auto flex-1 min-h-0 pb-6">
              <AddTaskForm onClose={handleClose} defaultType={selectedTaskType} onDirtyChange={setFormDirty} discardSignal={discardSignal} />
            </div>
          </SheetContent>
        </Sheet>
      ) : (
        <Dialog open={!!activeForm} onOpenChange={(open) => !open && requestClose()}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>{getFormTitle()}</DialogTitle>
            </DialogHeader>
            <AddTaskForm onClose={handleClose} defaultType={selectedTaskType} onDirtyChange={setFormDirty} discardSignal={discardSignal} />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
});

FAB.displayName = 'FAB';
