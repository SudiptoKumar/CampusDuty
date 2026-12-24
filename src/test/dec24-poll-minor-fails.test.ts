import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');

describe('Dec24 minor poll fails', () => {
  it('My Polls shows loading, never misleading 0 or empty, before fetch resolves', () => {
    const view = read('src/features/tools/apps/poll/MyPollsView.tsx');
    expect(view).toContain('const [loading, setLoading] = useState(true)');
    expect(view).toContain('aria-label="Loading polls"');
    expect(view).toContain('Loading polls…');
    // Loading branch comes before the empty branch.
    expect(view.indexOf('{loading ? (')).toBeLessThan(view.indexOf('polls.length === 0'));
    // Hero counts are placeholders while loading / on error.
    expect(view).toContain('loading ? "…" : loadError ? "-" : totalPolls');
    expect(view).toContain('countsLoading');
  });

  it('My Polls load failure is an error state with retry, not 0 polls', () => {
    const view = read('src/features/tools/apps/poll/MyPollsView.tsx');
    expect(view).toContain('setLoadError(true)');
    expect(view).toContain('Polls could not load');
    expect(view).toContain('onClick={() => setRetryKey(k => k + 1)}');
  });

  it('Vote tab leaves the live/share screen for the voting screen', () => {
    const app = read('src/features/tools/apps/poll/QuickPollApp.tsx');
    expect(app).toContain('const handleTabChange = (tab: Tab) => {');
    expect(app).toContain("if (tab === 'vote') setSelectedPoll(livePoll);");
    expect(app).toContain('setLivePoll(null);');
    expect(app).toContain('onClick={() => handleTabChange(tab.id)}');
    expect(app).not.toContain('onClick={() => setActiveTab(tab.id)}');
    // Created/shared poll is selectable for voting immediately.
    expect(app.split('setSelectedPoll(poll);').length - 1).toBeGreaterThanOrEqual(2);
  });

  it('live screen itself offers a Vote now exit', () => {
    const live = read('src/features/tools/apps/poll/PollLiveView.tsx');
    expect(live).toContain('onVote: () => void;');
    expect(live).toContain('Vote now');
    const app = read('src/features/tools/apps/poll/QuickPollApp.tsx');
    expect(app).toContain('onVote={() => { setSelectedPoll(livePoll); setLivePoll(null);');
  });
});
