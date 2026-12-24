import { supabase } from '@/integrations/supabase/client';

/**
 * Aggregate vote counts via the security-definer RPC. Counting
 * poll_votes rows client-side only ever saw the viewer's own vote
 * (API owner filter voter_id = current user), so totals were 0/1
 * no matter how many people voted.
 */
export async function fetchPollCounts(pollId: string): Promise<Record<number, number>> {
  const { data, error } = await supabase.rpc('poll_vote_counts', { _poll_id: pollId });
  if (error || !Array.isArray(data)) return {};
  const counts: Record<number, number> = {};
  for (const row of data as { option_index: number; votes: number }[]) {
    counts[row.option_index] = Number(row.votes) || 0;
  }
  return counts;
}

export async function fetchPollTotal(pollId: string): Promise<number> {
  const counts = await fetchPollCounts(pollId);
  return Object.values(counts).reduce((s, c) => s + c, 0);
}
