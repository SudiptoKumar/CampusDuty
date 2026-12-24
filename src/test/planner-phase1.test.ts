import { describe, expect, it } from 'vitest';
import { matchesAgendaDateFilter, weekDays } from '@/features/planner/planner-logic';

describe('planner phase 1', () => {
  const now = new Date(2026, 11, 25, 12);
  it('agenda date filters', () => {
    expect(matchesAgendaDateFilter('2026-12-24','yesterday',now)).toBe(true);
    expect(matchesAgendaDateFilter('2026-12-25','today',now)).toBe(true);
    expect(matchesAgendaDateFilter('2026-12-26','tomorrow',now)).toBe(true);
    expect(matchesAgendaDateFilter('2026-12-31','next7',now)).toBe(true);
    expect(matchesAgendaDateFilter('2027-01-01','next7',now)).toBe(false);
    expect(matchesAgendaDateFilter('2026-12-01','thisMonth',now)).toBe(true);
    expect(matchesAgendaDateFilter('2027-01-31','nextMonth',now)).toBe(true);
    expect(matchesAgendaDateFilter('2030-01-01','all',now)).toBe(true);
  });
  it('week starts Sunday with 7 days', () => {
    const week = weekDays(now);
    expect(week).toHaveLength(7);
    expect(week[0].getDay()).toBe(0);
    expect(week[6].getDay()).toBe(6);
  });
});
