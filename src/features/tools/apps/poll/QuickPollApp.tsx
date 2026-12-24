import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { AnimatePresence, motion } from 'framer-motion';
import { LayoutDashboard, PlusCircle, Vote, BarChart3 } from 'lucide-react';
import MyPollsView from './MyPollsView';
import CreatePollView from './CreatePollView';
import PollLiveView from './PollLiveView';
import VotingView from './VotingView';
import ResultsView from './ResultsView';

type Tab = 'my-polls' | 'create' | 'vote' | 'results';

interface Poll {
  id: string;
  question: string;
  options: { label: string }[];
  share_code: string | null;
  created_at: string;
  user_id: string;
}

const TABS: { id: Tab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'my-polls', label: 'My Polls', icon: LayoutDashboard },
  { id: 'create', label: 'Create Poll', icon: PlusCircle },
  { id: 'vote', label: 'Vote', icon: Vote },
  { id: 'results', label: 'Results', icon: BarChart3 },
];

export default function QuickPollApp() {
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<Tab>(() =>
    (sessionStorage.getItem('quick-poll-tab') as Tab) || 'my-polls');
  const [selectedPoll, setSelectedPoll] = useState<Poll | null>(() => {
    try { return JSON.parse(sessionStorage.getItem('quick-poll-selected') || 'null'); } catch { return null; }
  });
  const [livePoll, setLivePoll] = useState<Poll | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => { sessionStorage.setItem('quick-poll-tab', activeTab); }, [activeTab]);
  useEffect(() => {
    if (selectedPoll) sessionStorage.setItem('quick-poll-selected', JSON.stringify(selectedPoll));
    else sessionStorage.removeItem('quick-poll-selected');
  }, [selectedPoll]);
  // Shared link /tools/quick-poll?poll=CODE opens that poll to vote.
  useEffect(() => {
    if (searchParams.get('create') === '1') { setActiveTab('create'); return; }
    const code = searchParams.get('poll');
    if (!code) return;
    supabase.from('polls').select('*').eq('share_code', code).maybeSingle().then(({ data }) => {
      if (data) { setSelectedPoll({ ...data, options: data.options as any }); setActiveTab('vote'); }
    });
  }, [searchParams]);

  const handlePollCreated = (poll: Poll) => {
    setSelectedPoll(poll);
    setLivePoll(poll);
    setActiveTab('vote'); // show live/share temporarily
    setRefreshKey(k => k + 1);
  };

  // Live/share screen lives inside the Vote tab, so tapping Vote
  // while it shows must leave it for the actual voting screen,
  // and leaving to any other tab must not trap Vote on return.
  const handleTabChange = (tab: Tab) => {
    if (livePoll) {
      if (tab === 'vote') setSelectedPoll(livePoll);
      setLivePoll(null);
    }
    setActiveTab(tab);
  };

  const handleViewResults = (poll: Poll) => {
    setSelectedPoll(poll);
    setActiveTab('results');
  };

  const handleVote = (poll: Poll) => {
    setSelectedPoll(poll);
    setActiveTab('vote');
  };

  const handleShare = (poll: Poll) => {
    setSelectedPoll(poll);
    setLivePoll(poll);
    setActiveTab('vote');
  };

  const renderView = () => {
    if (activeTab === 'vote' && livePoll) {
      return <PollLiveView poll={livePoll} onVote={() => { setSelectedPoll(livePoll); setLivePoll(null); setActiveTab('vote'); }} onDone={() => { setLivePoll(null); setActiveTab('my-polls'); }} />;
    }
    switch (activeTab) {
      case 'my-polls':
        return <MyPollsView refreshKey={refreshKey} onViewResults={handleViewResults} onVote={handleVote} onShare={handleShare} onCreate={() => setActiveTab('create')} />;
      case 'create':
        return <CreatePollView onCreated={handlePollCreated} />;
      case 'vote':
        return selectedPoll
          ? <VotingView poll={selectedPoll} onVoted={() => setRefreshKey(k => k + 1)} onViewResults={() => handleViewResults(selectedPoll)} onBack={() => { setSelectedPoll(null); setActiveTab('my-polls'); }} />
          : <MyPollsView refreshKey={refreshKey} onViewResults={handleViewResults} onVote={handleVote} onShare={handleShare} onCreate={() => setActiveTab('create')} />;
      case 'results':
        return selectedPoll
          ? <ResultsView poll={selectedPoll} onBack={() => { setSelectedPoll(null); setActiveTab('my-polls'); }} />
          : <MyPollsView refreshKey={refreshKey} onViewResults={handleViewResults} onVote={handleVote} onShare={handleShare} onCreate={() => setActiveTab('create')} />;
    }
  };

  return (
    <div className="relative min-h-[70vh] flex flex-col">
      <div className="flex-1 px-1">
        <AnimatePresence mode="wait">
          <motion.div
            key={livePoll ? `live-${livePoll.id}` : activeTab}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.2 }}
          >
            {renderView()}
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="sticky bottom-0 left-0 right-0 bg-background/95 backdrop-blur border-t border-border">
        <div className="flex items-center justify-around py-1.5">
          {TABS.map(tab => {
            const isActive = activeTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => handleTabChange(tab.id)}
                className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg transition-colors ${
                  isActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
