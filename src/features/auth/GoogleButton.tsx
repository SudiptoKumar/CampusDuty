import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useAuth } from './AuthProvider';

export function GoogleButton() {
  const { signInWithGoogle, firebaseEnabled } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  if (!firebaseEnabled) return null;
  const onClick = async () => {
    setLoading(true);
    const { error } = await signInWithGoogle();
    setLoading(false);
    if (error) toast.error(error.message);
    else {
      toast.success('Welcome to Campus Duty!');
      navigate('/');
    }
  };
  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={loading}
        onClick={onClick}
        className="h-14 w-full rounded-2xl text-base font-bold"
      >
        {loading ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : (
          <span aria-hidden className="mr-2 grid h-6 w-6 place-items-center rounded-full border border-border text-sm font-bold">G</span>
        )}
        Continue with Google
      </Button>
      <div className="flex items-center gap-3" aria-hidden>
        <span className="h-px flex-1 bg-border" />
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">or</span>
        <span className="h-px flex-1 bg-border" />
      </div>
    </>
  );
}
