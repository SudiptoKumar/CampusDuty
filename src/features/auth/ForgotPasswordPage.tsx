import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { AuthShell, AuthField, authInputClass } from './AuthShell';
import { useAuth } from './AuthProvider';

async function postJson(path: string, body: Record<string, string>) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as {
    message?: string;
    error?: string;
  };
  return { ok: response.ok, status: response.status, data };
}

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const { firebaseEnabled, sendPasswordReset } = useAuth();
  const [step, setStep] = useState<'email' | 'reset'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const requestCode = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsLoading(true);
    setFormError(null);
    setNotice(null);
    try {
      if (firebaseEnabled) {
        const { error } = await sendPasswordReset(email.trim());
        if (error) {
          setFormError(error.message);
          toast.error(error.message);
          return;
        }
        setNotice('If an account exists for that email, a password reset link has been sent. Check your inbox.');
        toast.success('Reset link sent. Check your email.');
        return;
      }
      const result = await postJson('/api/auth/forgot-password', {
        action: 'request',
        email: email.trim(),
      });
      if (!result.ok) {
        const message =
          result.data.message ||
          (result.data.error === 'email_not_configured'
            ? 'Password recovery email is not configured yet.'
            : 'Could not send a recovery code. Please try again.');
        setFormError(message);
        toast.error(message);
        return;
      }
      setStep('reset');
      setNotice(
        result.data.message ||
          'If an account exists for that email, a recovery code has been sent.',
      );
    } catch {
      setFormError('Could not send a recovery code. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const resetPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (newPassword.length < 8) {
      setFormError('Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }
    setIsLoading(true);
    try {
      if (firebaseEnabled) {
        const { error } = await sendPasswordReset(email.trim());
        if (error) {
          setFormError(error.message);
          toast.error(error.message);
          return;
        }
        setNotice('If an account exists for that email, a password reset link has been sent. Check your inbox.');
        toast.success('Reset link sent. Check your email.');
        return;
      }
      const result = await postJson('/api/auth/forgot-password', {
        action: 'reset',
        email: email.trim(),
        code,
        newPassword,
      });
      if (!result.ok) {
        const message =
          result.data.message ||
          (result.data.error === 'otp_expired'
            ? 'This code has expired. Request a new code.'
            : result.data.error === 'otp_attempts_exceeded'
              ? 'Too many wrong attempts. Request a new code.'
              : 'That code is not correct. Please check and try again.');
        setFormError(message);
        toast.error(message);
        return;
      }
      toast.success('Password reset. Please sign in.');
      navigate('/login');
    } catch {
      setFormError('Could not reset your password. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      heroTitle={
        <>
          Recover your
          <br />
          account safely.
        </>
      }
      heroText={firebaseEnabled ? "We email a secure reset link." : "We email a 6 digit code. It expires in 10 minutes and works once."}
      benefits={[
        { icon: Mail, label: firebaseEnabled ? 'Reset link sent to your email' : 'Code sent to your email' },
        { icon: ShieldCheck, label: 'Single use recovery code' },
        { icon: KeyRound, label: 'All old sessions signed out' },
      ]}
    >
      <Link
        to="/login"
        className="mb-6 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary hover:underline"
      >
        <ArrowLeft className="h-4 w-4" /> Back to sign in
      </Link>
      <h2 className="font-display text-3xl font-bold">Forgot password</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        {step === 'email'
          ? firebaseEnabled ? 'Enter your account email and we will send a reset link.' : 'Enter your account email and we will send a recovery code.'
          : 'Enter the code from your email and choose a new password.'}
      </p>

      {notice && (
        <p role="status" className="mt-5 rounded-2xl border border-border bg-card px-4 py-3 text-sm">
          {notice}
        </p>
      )}
      {formError && (
        <p role="alert" className="mt-5 rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {formError}
        </p>
      )}

      {step === 'email' ? (
        <form onSubmit={requestCode} className="mt-6 space-y-5">
          <AuthField id="recovery-email" label="Email address" icon={Mail}>
            <Input
              id="recovery-email"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              autoComplete="email"
              className={authInputClass}
            />
          </AuthField>
          <Button type="submit" disabled={isLoading} className="h-14 w-full rounded-2xl text-base font-bold">
            {isLoading ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : null}
            {isLoading ? 'Sending...' : firebaseEnabled ? 'Send reset link' : 'Send recovery code'}
          </Button>
        </form>
      ) : (
        <form onSubmit={resetPassword} className="mt-6 space-y-5">
          <AuthField id="recovery-code" label="6 digit code" icon={KeyRound}>
            <Input
              id="recovery-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              maxLength={6}
              pattern="[0-9]{6}"
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
              }
              required
              className={`${authInputClass} tracking-[0.35em]`}
            />
          </AuthField>
          <AuthField id="new-password" label="New password" icon={Lock}>
            <Input
              id="new-password"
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
          <AuthField id="confirm-new-password" label="Confirm new password" icon={Lock}>
            <Input
              id="confirm-new-password"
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
          <Button type="submit" disabled={isLoading || code.length !== 6} className="h-14 w-full rounded-2xl text-base font-bold">
            {isLoading ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : null}
            {isLoading ? 'Resetting...' : 'Reset password'}
          </Button>
          <button
            type="button"
            onClick={() => {
              setStep('email');
              setCode('');
              setFormError(null);
            }}
            className="min-h-11 w-full text-sm font-semibold text-primary hover:underline"
          >
            Request a new code
          </button>
        </form>
      )}
    </AuthShell>
  );
}

export default ForgotPasswordPage;
