import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from './AuthProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Loader2,
  Eye,
  EyeOff,
  CheckCircle2,
  CalendarDays,
  Users,
  Download,
  User,
  Mail,
  Lock,
} from 'lucide-react';
import { toast } from 'sonner';
import { MIN_PASSWORD_LENGTH, isPasswordLongEnough, passwordStrength as getPasswordStrength } from '@/lib/password';
import { AuthShell, AuthField, authInputClass } from './AuthShell';
import { GoogleButton } from './GoogleButton';

const PENDING_TOKEN_KEY = 'pending-import-token';
const PENDING_CODE_KEY = 'pending-import-code';

const benefits = [
  { icon: CheckCircle2, label: '100% free to use' },
  { icon: CalendarDays, label: 'Sync across all devices' },
  { icon: Users, label: 'Share with classmates' },
];

export function SignupPage() {
  const navigate = useNavigate();
  const { signUp } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const hasPendingImport = !!(localStorage.getItem(PENDING_TOKEN_KEY) || localStorage.getItem(PENDING_CODE_KEY));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) { toast.error('Passwords do not match'); return; }
    if (!isPasswordLongEnough(password)) { toast.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`); return; }
    setIsLoading(true);
    const { error, needsVerification } = await signUp(email, password, name);
    if (error) { toast.error(error.message || 'Failed to create account'); setIsLoading(false); }
    else if (needsVerification) {
      // Unverified accounts get no session and must not land on home:
      // send them to sign in with a check-your-email message.
      toast.success('Account created! Check your email to verify your account.');
      navigate('/login', {
        replace: true,
        state: {
          checkEmail: true,
          message: 'Account created. Please check your email and verify your account, then sign in.',
        },
      });
    }
    else {
      toast.success('Account created! Setting up your profile...');
      // Brief delay to let profile creation complete before onboarding reads it
      await new Promise(resolve => setTimeout(resolve, 1500));
      navigate('/');
    }
  };

  const passwordStrength = getPasswordStrength(password);

  return (
    <AuthShell
      heroTitle={
        <>
          Start your
          <br />
          academic journey.
        </>
      }
      benefits={benefits}
    >
      <h2 className="font-display text-3xl font-bold">Create your account</h2>
      <p className="mt-2 text-sm text-muted-foreground">Fill in your details to get started.</p>

      {hasPendingImport && (
        <div className="mt-5 flex items-center gap-3 rounded-2xl border border-primary/25 bg-primary/10 p-4">
          <Download className="h-5 w-5 shrink-0 text-primary" />
          <p className="text-sm">
            <span className="font-semibold">Shared timetable waiting!</span>{' '}
            <span className="text-muted-foreground">It will be imported after sign up.</span>
          </p>
        </div>
      )}

      <div className="mt-6 space-y-5"><GoogleButton /></div>
      <form onSubmit={handleSubmit} className="mt-6 space-y-5">
        <AuthField id="name" label="Full name" icon={User}>
          <Input
            id="name"
            type="text"
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            autoComplete="name"
            className={authInputClass}
          />
        </AuthField>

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

        <div>
          <AuthField id="password" label="Password" icon={Lock}>
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              placeholder="Your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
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
          {password && (
            <div className="mt-2 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: passwordStrength === 'strong' ? '100%' : passwordStrength === 'medium' ? '66%' : '33%',
                    background: passwordStrength === 'strong' ? '#22c55e' : passwordStrength === 'medium' ? '#f59e0b' : '#f43f5e',
                  }}
                />
              </div>
              <span className="text-xs capitalize text-muted-foreground">{passwordStrength}</span>
            </div>
          )}
        </div>

        <div>
          <AuthField id="confirmPassword" label="Confirm password" icon={Lock}>
            <Input
              id="confirmPassword"
              type={showPassword ? 'text' : 'password'}
              placeholder="Repeat your password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              className={authInputClass}
            />
          </AuthField>
          {confirmPassword && password !== confirmPassword && (
            <p className="mt-2 text-xs text-destructive">Passwords don&apos;t match</p>
          )}
        </div>

        <Button
          type="submit"
          disabled={isLoading}
          className="h-14 w-full rounded-2xl text-base font-bold"
        >
          {isLoading ? (
            <>
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Creating account...
            </>
          ) : (
            'Create account'
          )}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}

export default SignupPage;
