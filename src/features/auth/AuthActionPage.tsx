import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  applyActionCode,
  confirmPasswordReset,
  verifyPasswordResetCode,
} from 'firebase/auth';
import {
  ArrowLeft,
  BadgeCheck,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MailCheck,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getFirebaseAuth } from '@/lib/firebase';
import {
  authActionErrorMessage,
  parseAuthAction,
  type AuthActionMode,
} from '@/lib/auth-action';
import { AuthShell, AuthField, authInputClass } from './AuthShell';

type Status = 'checking' | 'reset-form' | 'working' | 'success' | 'error';

const COPY: Record<
  AuthActionMode,
  { hero: string; title: string; checking: string; successTitle: string; successText: string }
> = {
  verifyEmail: {
    hero: 'Verify your email.',
    title: 'Email verification',
    checking: 'Verifying your email...',
    successTitle: 'Email verified',
    successText: 'Your email address is verified. Sign in to continue to Campus Duty.',
  },
  resetPassword: {
    hero: 'Choose a new password.',
    title: 'Reset password',
    checking: 'Checking your reset link...',
    successTitle: 'Password updated',
    successText: 'Your new password is saved. Sign in with it to continue.',
  },
  recoverEmail: {
    hero: 'Restore your email.',
    title: 'Email recovery',
    checking: 'Restoring your email...',
    successTitle: 'Email restored',
    successText: 'Your account email is restored. Sign in, and reset your password if you did not make this change.',
  },
};

/**
 * Firebase custom action page (/auth/action).
 * Set this URL as the custom action URL in Firebase Console
 * (Authentication, Templates, customize action URL) so verification,
 * reset and recovery emails open here instead of the default page.
 */
export function AuthActionPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { mode, oobCode, continueUrl } = useMemo(
    () => parseAuthAction(location.search),
    [location.search],
  );
  const [status, setStatus] = useState<Status>('checking');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const startedRef = useRef(false);

  const copy = mode ? COPY[mode] : null;
  const signInTarget = continueUrl ?? '/login';

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    if (!mode || !oobCode) {
      setError('This link is missing its security code. Open the newest email from Campus Duty and use that link.');
      setStatus('error');
      return;
    }
    const auth = getFirebaseAuth();
    if (!auth) {
      setError('Sign in is not configured on this site yet. Please try again later.');
      setStatus('error');
      return;
    }

    (async () => {
      try {
        if (mode === 'resetPassword') {
          const accountEmail = await verifyPasswordResetCode(auth, oobCode);
          setEmail(accountEmail);
          setStatus('reset-form');
          return;
        }
        // verifyEmail and recoverEmail complete by applying the code once.
        await applyActionCode(auth, oobCode);
        setStatus('success');
      } catch (caught) {
        setError(authActionErrorMessage(caught));
        setStatus('error');
      }
    })();
  }, [mode, oobCode]);

  const submitReset = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    const auth = getFirebaseAuth();
    if (!auth || !oobCode) return;
    setStatus('working');
    try {
      await confirmPasswordReset(auth, oobCode, newPassword);
      setStatus('success');
    } catch (caught) {
      setError(authActionErrorMessage(caught));
      setStatus('reset-form');
    }
  };

  return (
    <AuthShell
      heroTitle={copy?.hero ?? 'Secure account link.'}
      benefits={[
        { icon: MailCheck, label: 'Link sent to your email' },
        { icon: ShieldCheck, label: 'Single use security code' },
        { icon: KeyRound, label: 'Your account stays protected' },
      ]}
    >
      <Link
        to="/login"
        className="mb-6 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary hover:underline"
      >
        <ArrowLeft className="h-4 w-4" /> Back to sign in
      </Link>

      <div className="rounded-[28px] border border-border bg-card px-6 py-8 text-center shadow-sm">
        <img
          src="/logo.svg"
          width={72}
          height={72}
          alt="Campus Duty"
          className="mx-auto h-[72px] w-[72px] rounded-[22%]"
        />
        <h2 className="mt-5 font-display text-3xl font-bold">
          {status === 'success'
            ? copy?.successTitle
            : status === 'error'
              ? 'Link problem'
              : copy?.title ?? 'Secure link'}
        </h2>

        {(status === 'checking' || status === 'working') && (
          <div role="status" className="mt-6">
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-primary/10">
              <Loader2 className="h-7 w-7 animate-spin text-primary" />
            </span>
            <p className="mt-4 text-sm text-muted-foreground">
              {status === 'working' ? 'Saving your new password...' : copy?.checking}
            </p>
          </div>
        )}

        {status === 'success' && copy && (
          <div className="mt-6">
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-primary/10">
              <BadgeCheck className="h-8 w-8 text-primary" />
            </span>
            <p className="mx-auto mt-4 max-w-xs text-sm leading-relaxed text-muted-foreground">
              {copy.successText}
            </p>
            <Button
              type="button"
              onClick={() => navigate(signInTarget)}
              className="mt-7 h-14 w-full rounded-2xl text-base font-bold"
            >
              Sign in
            </Button>
          </div>
        )}

        {status === 'error' && (
          <div className="mt-6">
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-destructive/10">
              <ShieldAlert className="h-8 w-8 text-destructive" />
            </span>
            <p role="alert" className="mx-auto mt-4 max-w-xs text-sm leading-relaxed text-muted-foreground">
              {error}
            </p>
            <Button
              type="button"
              onClick={() => navigate('/forgot-password')}
              className="mt-7 h-14 w-full rounded-2xl text-base font-bold"
            >
              Request a new email
            </Button>
            <Link
              to="/login"
              className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline"
            >
              Back to sign in
            </Link>
          </div>
        )}

        {status === 'reset-form' && (
          <form onSubmit={submitReset} className="mt-6 space-y-5 text-left">
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-background px-4 py-3 text-sm font-semibold">
              <Mail className="h-4 w-4 shrink-0 text-primary" />
              <span className="truncate">{email}</span>
            </div>
            {error && (
              <p role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                {error}
              </p>
            )}
            <AuthField id="action-new-password" label="New password" icon={Lock}>
              <Input
                id="action-new-password"
                type={showPassword ? 'text' : 'password'}
                placeholder="At least 8 characters"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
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
            <AuthField id="action-confirm-password" label="Confirm new password" icon={Lock}>
              <Input
                id="action-confirm-password"
                type={showPassword ? 'text' : 'password'}
                placeholder="Repeat new password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                className={authInputClass}
              />
            </AuthField>
            <Button type="submit" className="h-14 w-full rounded-2xl text-base font-bold">
              Save new password
            </Button>
          </form>
        )}
      </div>
    </AuthShell>
  );
}

export default AuthActionPage;
