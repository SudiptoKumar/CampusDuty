import { useState } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Loader2, Eye, EyeOff, BookOpen, CalendarDays, Users, Mail, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { AuthShell, AuthField, authInputClass } from './AuthShell';
import { GoogleButton } from './GoogleButton';

const benefits = [
  { icon: BookOpen, label: 'Smart timetable management' },
  { icon: CalendarDays, label: 'Never miss a deadline' },
  { icon: Users, label: 'Share with classmates' },
];

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const checkEmailMessage =
    (location.state as { checkEmail?: boolean; message?: string } | null)?.checkEmail
      ? ((location.state as { message?: string }).message ??
        'Please check your email and verify your account, then sign in.')
      : null;
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setFormError(null);
    const { error } = await signIn(email, password);
    if (error) {
      // Includes the clear unverified-email message from AuthProvider.
      setFormError(error.message || 'Failed to sign in');
      toast.error(error.message || 'Failed to sign in');
      setIsLoading(false);
    } else {
      toast.success('Welcome back!');
      navigate('/');
    }
  };

  return (
    <AuthShell
      heroTitle={
        <>
          Your whole term,
          <br />
          in one calm place.
        </>
      }
      benefits={benefits}
    >
      <h2 className="font-display text-3xl font-bold">Welcome back</h2>
      <p className="mt-2 text-sm text-muted-foreground">Sign in to continue to Campus Duty.</p>

      {checkEmailMessage && (
        <p role="status" className="mt-5 rounded-2xl border border-border bg-card px-4 py-3 text-sm">
          {checkEmailMessage}
        </p>
      )}
      {formError && (
        <p
          role="alert"
          className="mt-5 rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {formError}
        </p>
      )}

      <div className="mt-6 space-y-5"><GoogleButton /></div>
      <form onSubmit={handleSubmit} className="mt-6 space-y-5">
        <AuthField id="email" label="Email address" icon={Mail}>
          <Input
            id="email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            className={authInputClass}
          />
        </AuthField>

        <AuthField id="password" label="Password" icon={Lock}>
          <Input
            id="password"
            type={showPassword ? 'text' : 'password'}
            placeholder="Your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
            className={`${authInputClass} pr-14`}
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            className="absolute right-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-xl text-muted-foreground transition-colors hover:text-foreground"
          >
            {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        </AuthField>

        <div className="flex justify-end">
          <Link to="/forgot-password" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline">
            Forgot password?
          </Link>
        </div>

        <Button
          type="submit"
          disabled={isLoading}
          className="h-14 w-full rounded-2xl text-base font-bold"
        >
          {isLoading ? (
            <>
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Signing in...
            </>
          ) : (
            'Sign in'
          )}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        New to Campus Duty?{' '}
        <Link to="/signup" className="font-semibold text-primary hover:underline">
          Create an account
        </Link>
      </p>
    </AuthShell>
  );
}

export default LoginPage;
