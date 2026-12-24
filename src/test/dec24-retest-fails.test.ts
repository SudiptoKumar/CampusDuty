import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { enqueueDesired } from '@/lib/optimistic';

const read = (path: string) => readFileSync(path, 'utf8');

describe('Dec24 retest fails', () => {
  it('coalesces rapid toggles to final desired state only', async () => {
    const sent: boolean[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const first = enqueueDesired('test-bookmark', true, async (v: boolean) => {
      sent.push(v);
      await gate;
    });
    // 9 more rapid taps while first send is in flight; final = false
    const rest = [false, true, false, true, false, true, false, true, false].map((v) =>
      enqueueDesired('test-bookmark', v, async (value: boolean) => { sent.push(value); }),
    );
    release();
    await Promise.all([first, ...rest]);
    expect(sent).toEqual([true, false]);
  });

  it('skeleton width matches loaded dashboard (max-w-3xl, sidebar offset)', () => {
    const skeleton = read('src/components/shared/DashboardSkeleton.tsx');
    expect(skeleton).toContain('max-w-3xl');
    expect(skeleton).toContain('px-5 py-6 md:px-8 md:py-8');
    const boot = read('index.html');
    expect(boot).toContain('max-width:768px');
    expect(boot).toContain('padding-left:256px');
    expect(boot).not.toContain('min(92vw,560px)');
  });

  it('composer clears immediately, restores on error, no pending spinner', () => {
    const form = read('src/features/classroom/components/CreatePostForm.tsx');
    expect(form.indexOf("setContent('')")).toBeLessThan(form.indexOf('createPost.mutate({'));
    expect(form).toContain('onError: () => {');
    expect(form).toContain('setContent(snapshot.content)');
    expect(form).not.toContain('createPost.isPending');
  });

  it('poll counts use aggregate RPC, delete confirms exact target', () => {
    expect(read('src/features/tools/apps/poll/pollCounts.ts')).toContain("rpc('poll_vote_counts'");
    const api = read('api/[...path].ts');
    expect(api).toContain('cd_private.poll_vote_counts');
    const my = read('src/features/tools/apps/poll/MyPollsView.tsx');
    expect(my).toContain('Delete this poll?');
    expect(my).toContain('current.question !== target.question');
    expect(my).toContain('/tools/quick-poll?poll=');
    const resources = read('api/_lib/resources.ts');
    expect(resources).toContain('ON DELETE CASCADE');
    expect(resources).not.toContain('DELETE FROM public.poll_votes');
  });

  it('poll tabs do not clear selection', () => {
    const app = read('src/features/tools/apps/poll/QuickPollApp.tsx');
    expect(app).toContain('onClick={() => handleTabChange(tab.id)}');
    // Selection is preserved into the voting screen, live trap cleared.
    expect(app).toContain("if (tab === 'vote') setSelectedPoll(livePoll);");
    expect(app).toContain("searchParams.get('poll')");
  });

  it('attendance optimistic with zero-row guard', () => {
    const hook = read('src/hooks/useAttendance.ts');
    expect(hook).toContain('beginOptimistic');
    expect(hook).toContain('was not deleted');
    expect(read('src/features/attendance/components/AddAttendanceForm.tsx')).toContain("classId !== 'none'");
  });

  it('share lookup does not count, returns token for code import', () => {
    const migration = read('db/migrations/0014_shared_link_lookup_no_count.sql');
    expect(migration.split('increment_shared_link_import')[0]).not.toContain('view_count = view_count + 1');
    expect(migration).toContain("'token',r.token");
    expect(migration).toContain('increment_shared_link_import');
    expect(read('api/[...path].ts')).toContain('isRpc ? { data }');
    expect(read('src/integrations/supabase/client.ts')).toContain("'data' in data");
    expect(read('src/features/import/PendingImportHandler.tsx')).toContain('normalizeSharedLink(data)');
  });

  it('voice feature removed entirely', () => {
    for (const f of ['src/features/tools/ToolsPage.tsx','src/features/tools/ToolAppPage.tsx','src/features/settings/SettingsPage.tsx','src/features/agenda/components/TaskDetailSheet.tsx']) {
      expect(read(f).toLowerCase()).not.toContain('text-to-speech');
      expect(read(f).toLowerCase()).not.toContain('text to speech');
      expect(read(f)).not.toContain('speechSynthesis');
    }
  });
});
