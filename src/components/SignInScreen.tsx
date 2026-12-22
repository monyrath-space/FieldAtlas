import { Compass, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';

interface SignInScreenProps {
  onGoogleSignIn: () => void;
  onOpenPrivacyPolicy: () => void;
  signingIn: boolean;
  error: string | null;
  sharedInvite?: boolean;
  suspendedNotice?: boolean;
}

export function SignInScreen({
  onGoogleSignIn,
  onOpenPrivacyPolicy,
  signingIn,
  error,
  sharedInvite = false,
  suspendedNotice = false,
}: SignInScreenProps) {
  return (
    <div className="min-h-screen relative overflow-hidden bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
      {/* Subtle architectural topographic grid backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-45 dark:opacity-25"
        style={{
          backgroundImage:
            'radial-gradient(circle at 20% 20%, rgba(15,118,110,0.22), transparent 46%), radial-gradient(circle at 80% 75%, rgba(37,99,235,0.18), transparent 46%), linear-gradient(to right, rgba(100,116,139,0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(100,116,139,0.16) 1px, transparent 1px)',
          backgroundSize: '100% 100%, 100% 100%, 44px 44px, 44px 44px',
        }}
      />

      <div className="fa-glass-window relative z-10 w-full max-w-md rounded-3xl p-8 sm:p-9 space-y-6">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-teal-700 text-white shadow-sm">
            <Compass className="w-5 h-5" />
          </span>
          <div>
            <h1 className="text-xl font-bold tracking-tight leading-none">FieldAtlas</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Multi-project mapping platform
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <h2 className="text-2xl font-semibold tracking-tight leading-snug">
            {sharedInvite ? 'Sign in to open shared project.' : 'Welcome to FieldAtlas.'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {sharedInvite
              ? 'Sign in with your Google account to verify your access permission for this shared project.'
              : 'Sign in with Google to access your private mapping workspace. Projects remain private by default and isolated per account.'}
          </p>
        </div>

        {suspendedNotice && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-amber-500/12 border border-amber-500/35 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5"
          >
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div>
              <p className="font-semibold">Account suspended</p>
              <p className="mt-0.5">
                Your platform access has been suspended by the administrator. Please contact the workspace owner for assistance.
              </p>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300"
          >
            {error}
          </div>
        )}

        <div className="pt-1 space-y-3">
          <button
            type="button"
            onClick={onGoogleSignIn}
            disabled={signingIn}
            className="w-full flex items-center justify-center gap-2.5 px-4 py-3 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
          >
            {signingIn ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Signing in…
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" />
                Sign in with Google
              </>
            )}
          </button>

          <div className="text-[11px] text-center text-slate-500 dark:text-slate-400 leading-relaxed">
            Your workspaces stay private unless you share a project.{' '}
            <button
              type="button"
              onClick={onOpenPrivacyPolicy}
              className="font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              Privacy Policy &amp; Admin Disclosure
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
