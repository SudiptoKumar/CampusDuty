import { describe, expect, it } from 'vitest';
import { MemoryOfflineStore, OfflineQueue, backoffMs, coalesce, type OfflineMutation } from '@/lib/offline/queue';
import { taskBody } from '@/lib/api';

const mutation = (op: OfflineMutation['op'], payload: Record<string, unknown> = {}): OfflineMutation => ({
  id: op, idempotencyKey: op, userId: 'u1', entity: 'tasks', entityId: 't1', op, payload,
  createdAt: 1, updatedAt: 1, attempts: 0, nextRetryAt: 0, lastError: null,
});

describe('planner phase 2 + offline', () => {
  it('taskBody forwards category duration color remind subtasks attachments on create', () => {
    expect(taskBody({
      title: 'Exam', due_date: '2026-12-26', type: 'exam', category: 'Written',
      duration_minutes: 90, color: '#15803d', remind_minutes: 15,
      subtasks: [{ id: '1', title: 'Revise', is_completed: false }],
      attachments: [{ name: 'a.pdf', url: 'https://example.com/a.pdf', type: 'application/pdf', size: 10 }],
    }, 'create')).toMatchObject({
      category: 'Written', durationMinutes: 90, color: '#15803d', remindMinutes: 15,
      subtasks: [{ id: '1', title: 'Revise', is_completed: false }],
      attachments: [{ name: 'a.pdf' }],
    });
  });
  it('coalesces create+update and cancels create+delete', () => {
    const merged = coalesce([mutation('create', { title: 'A' })], mutation('update', { title: 'B' }));
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ op: 'create', payload: { title: 'B' } });
    expect(coalesce([mutation('create')], mutation('delete'))).toHaveLength(0);
    expect(coalesce([mutation('update')], mutation('delete'))[0].op).toBe('delete');
  });
  it('flush removes success and backs off failure', async () => {
    const queue = new OfflineQueue(new MemoryOfflineStore());
    await queue.init();
    await queue.enqueue({ userId: 'u1', entity: 'tasks', entityId: 'a', op: 'create', payload: { title: 'A' } });
    await queue.enqueue({ userId: 'u1', entity: 'tasks', entityId: 'b', op: 'create', payload: { title: 'B' } });
    let calls = 0;
    const status = await queue.flush(async () => { calls += 1; if (calls === 2) throw new Error('offline'); }, 1000);
    expect(status.pending).toBe(1);
    expect(queue.list()[0]).toMatchObject({ entityId: 'b', attempts: 1, lastError: 'offline' });
    expect(queue.list()[0].nextRetryAt).toBeGreaterThan(1000);
    expect(backoffMs(20)).toBeLessThanOrEqual(60 * 60 * 1000 + 1000);
  });
});
