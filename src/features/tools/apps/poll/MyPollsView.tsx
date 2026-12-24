import { useState, useEffect, useRef } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { BarChart3, Copy, PlusCircle, Trash2, Users, ChevronRight, Loader2, RefreshCw } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/features/auth/AuthProvider';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import { fetchPollTotal } from './pollCounts';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface Poll {
  id: string;
  question: string;
  options: { label: string }[];
  share_code: string | null;
  created_at: string;
  user_id: string;
}

interface Props {
  refreshKey: number;
  onViewResults: (poll: Poll) => void;
  onVote: (poll: Poll) => void;
  onShare: (poll: Poll) => void;
  onCreate: () => void;
}

export default function MyPollsView({ refreshKey, onViewResults, onVote, onShare, onCreate }: Props) {
  const { user } = useAuth();
  const [polls, setPolls] = useState<Poll[]>([]);
  const [voteCounts, setVoteCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [countsLoading, setCountsLoading] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  const [deleteTarget, setDeleteTarget] = useState<Poll | null>(null);
  const [deleting, setDeleting] = useState(false);
  const fetchSeq = useRef(0);

  useEffect(() => {
    if (!user) { setLoading(true); return; }
    const seq = ++fetchSeq.current;
    setLoading(true);
    setLoadError(false);
    supabase.from('polls').select('*').eq('user_id', user.id).order('created_at', { ascending: false })
      .then(async ({ data, error }) => {
        if (seq !== fetchSeq.current) return; // stale fetch must not resurrect
        if (error) { setLoadError(true); setLoading(false); toast.error('Could not load polls'); return; }
        const parsed = (data || []).map(d => ({ ...d, options: d.options as any })) as Poll[];
        setPolls(parsed);
        setLoading(false);
        setCountsLoading(parsed.length > 0);
        const counts = await Promise.all(parsed.map(async poll => ({ id: poll.id, count: await fetchPollTotal(poll.id) })));
        if (seq !== fetchSeq.current) return;
        const map: Record<string, number> = {};
        counts.forEach(c => { map[c.id] = c.count; });
        setVoteCounts(map);
        setCountsLoading(false);
      });
  }, [user, refreshKey, retryKey]);

  const totalPolls = polls.length;
  const totalVotes = Object.values(voteCounts).reduce((s, c) => s + c, 0);

  const copyShareLink = (code: string | null) => {
    if (!code) return;
    navigator.clipboard.writeText(`${window.location.origin}/tools/quick-poll?poll=${code}`);
    toast.success('Share link copied!');
  };

  const confirmDelete = async () => {
    const target = deleteTarget;
    if (!target || deleting) return;
    // Target guard: list may have re-sorted/refetched under the
    // dialog (Mango collateral). Only delete the exact poll named.
    const current = polls.find(p => p.id === target.id);
    if (!current || current.question !== target.question) {
      toast.error('List changed - check the poll and try again');
      setDeleteTarget(null);
      return;
    }
    setDeleting(true);
    const { data, error, count } = await supabase.from('polls').delete().eq('id', target.id);
    setDeleting(false);
    const rows = Array.isArray(data) ? data.length : data ? 1 : 0;
    if (error || (rows === 0 && (count === undefined || count === 0))) {
      toast.error('Poll was not deleted. It may already be gone.');
      return;
    }
    fetchSeq.current++;
    setPolls(prev => prev.filter(p => p.id !== target.id));
    setVoteCounts(prev => { const next = { ...prev }; delete next[target.id]; return next; });
    setDeleteTarget(null);
    toast.success('Poll deleted');
  };

  return (
    <div className="flex flex-col gap-4 py-3">
      {/* Hero Stats */}
      <div className="rounded-2xl bg-gradient-to-br from-primary to-primary/70 p-5 text-primary-foreground relative overflow-hidden">
        <div className="absolute -top-6 -right-6 w-24 h-24 rounded-full bg-white/10" />
        <div className="absolute -bottom-4 -left-4 w-16 h-16 rounded-full bg-white/5" />
        <div className="relative">
          <p className="text-xs font-medium opacity-80 mb-1">My Polls</p>
          <div className="flex items-end gap-6">
            <div>
              <p className="text-3xl font-bold" aria-label={loading ? "Loading polls" : undefined}>{loading ? "…" : loadError ? "-" : totalPolls}</p>
              <p className="text-[10px] opacity-70">Total Polls</p>
            </div>
            <div>
              <p className="text-3xl font-bold">{loading || countsLoading ? "…" : loadError ? "-" : totalVotes}</p>
              <p className="text-[10px] opacity-70">Total Votes</p>
            </div>
          </div>
          <Button
            onClick={onCreate}
            className="mt-4 min-h-11 w-full bg-white font-semibold text-primary hover:bg-white/90"
          >
            <PlusCircle className="mr-2 h-4 w-4" /> Create Poll
          </Button>
        </div>
      </div>

      {/* Poll List */}
      {loading ? (
        <div className="space-y-2" aria-label="Loading polls" aria-busy="true">
          {[0, 1, 2].map(i => (
            <div key={i} className="h-20 animate-pulse rounded-2xl border border-border bg-muted/60" />
          ))}
          <p className="flex items-center gap-2 pt-1 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading polls…
          </p>
        </div>
      ) : loadError ? (
        <div className="py-12 text-left">
          <p className="text-sm font-medium text-foreground">Polls could not load</p>
          <p className="mt-1 text-sm text-muted-foreground">Check your connection and try again.</p>
          <Button onClick={() => setRetryKey(k => k + 1)} className="mt-4 min-h-11 px-5">
            <RefreshCw className="mr-2 h-4 w-4" /> Try again
          </Button>
        </div>
      ) : polls.length === 0 ? (
        <div className="text-center py-12">
          <Users className="w-10 h-10 text-muted-foreground/30 mx-auto mb-2" />
          <p className="text-sm text-muted-foreground">No polls yet. Create your first one!</p>
          <Button onClick={onCreate} className="mt-4 min-h-11 px-5">
            <PlusCircle className="mr-2 h-4 w-4" /> Create Poll
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          {polls.map((poll, i) => (
            <motion.div
              key={poll.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
            >
              <Card className="cursor-pointer hover:shadow-md transition-shadow" onClick={() => onVote(poll)}>
                <CardContent className="p-3">
                  <div className="flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm text-foreground truncate">{poll.question}</p>
                      <div className="flex items-center gap-2 mt-1">
                        <Badge variant="secondary" className="text-[10px] h-4 px-1.5">
                          {poll.options.length} options
                        </Badge>
                        <span className="text-[10px] text-muted-foreground">
                          {countsLoading ? '… votes' : `${voteCounts[poll.id] || 0} votes`}
                        </span>
                        {poll.share_code && (
                          <span className="text-[10px] text-muted-foreground">
                            · {poll.share_code}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="icon" aria-label="View poll results" title="Results" className="h-11 w-11" onClick={e => { e.stopPropagation(); onViewResults(poll); }}>
                        <BarChart3 className="w-3.5 h-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" aria-label="Copy poll share link" title="Copy share link" className="h-11 w-11" onClick={e => { e.stopPropagation(); copyShareLink(poll.share_code); }}>
                        <Copy className="w-3 h-3" />
                      </Button>
                      <Button variant="ghost" size="icon" aria-label={`Delete poll: ${poll.question}`} title="Delete poll" className="h-11 w-11" onClick={e => { e.stopPropagation(); setDeleteTarget(poll); }}>
                        <Trash2 className="w-3 h-3 text-destructive" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          ))}
        </div>
      )}
    
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open && !deleting) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this poll?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="block break-words font-medium text-foreground">{deleteTarget?.question}</span>
              {(voteCounts[deleteTarget?.id || ''] || 0)} votes will be permanently deleted. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={deleting} onClick={confirmDelete}>
              {deleting ? 'Deleting...' : 'Delete poll'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
</div>
  );
}
