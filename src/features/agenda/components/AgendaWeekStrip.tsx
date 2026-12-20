import { useRef, useEffect } from 'react';
import { format, addDays, subDays, isSameDay, isToday } from 'date-fns';
import { cn } from '@/lib/utils';

interface AgendaWeekStripProps {
  selectedDate: Date;
  onDateSelect: (date: Date) => void;
}

export function AgendaWeekStrip({ selectedDate, onDateSelect }: AgendaWeekStripProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<HTMLButtonElement>(null);
  
  // Generate dates: 30 days before and 60 days after today
  const today = new Date();
  const dates = Array.from({ length: 90 }, (_, i) => addDays(subDays(today, 30), i));
  
  const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  useEffect(() => {
    // Scroll to selected date whenever it changes
    const timeoutId = setTimeout(() => {
      if (selectedRef.current && scrollRef.current) {
        const container = scrollRef.current;
        const element = selectedRef.current;
        const containerWidth = container.offsetWidth;
        const elementLeft = element.offsetLeft;
        const elementWidth = element.offsetWidth;
        
        container.scrollTo({
          left: elementLeft - (containerWidth / 2) + (elementWidth / 2),
          behavior: 'smooth'
        });
      }
    }, 50);
    
    return () => clearTimeout(timeoutId);
  }, [selectedDate]);

  const scrollToDate = (date: Date) => {
    onDateSelect(date);
  };

  return (
    <div>
      <div
        ref={scrollRef}
        className="flex gap-2 overflow-x-auto scrollbar-hide"
      >
        {dates.map((date) => {
          const selected = isSameDay(date, selectedDate);
          const todayDate = isToday(date);
          const dayIndex = date.getDay();
          
          return (
            <button
              key={date.toISOString()}
              ref={selected ? selectedRef : null}
              onClick={() => scrollToDate(date)}
              aria-pressed={selected}
              aria-label={format(date, 'EEEE, d MMMM yyyy')}
              className={cn(
                'flex min-h-[68px] min-w-[52px] shrink-0 flex-col items-center justify-center rounded-2xl border py-2.5 transition-colors',
                selected
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card hover:bg-muted',
                todayDate && !selected && 'border-primary text-primary'
              )}
            >
              <span className={cn(
                'text-xs font-medium',
                selected ? 'text-primary-foreground/80' : 'text-muted-foreground'
              )}>
                {dayLabels[dayIndex]}
              </span>
              <span className="font-display text-lg font-bold leading-tight">
                {format(date, 'd')}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
