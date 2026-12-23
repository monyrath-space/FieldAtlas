import { Compass, Layers, Loader2, MapPin, ShieldAlert, ShieldCheck, Share2 } from 'lucide-react';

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
    <div className="min-h-screen relative overflow-hidden fa-signin-bg text-slate-900 dark:text-slate-100 flex items-center justify-center p-5 sm:p-8">
      {/* Decorative soft ambient color blooms */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-24 -left-24 w-96 h-96 rounded-full bg-teal-400/25 dark:bg-teal-500/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -bottom-24 -right-24 w-[28rem] h-[28rem] rounded-full bg-sky-400/25 dark:bg-sky-500/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-1/2 right-1/4 w-72 h-72 rounded-full bg-amber-300/20 dark:bg-amber-500/10 blur-3xl"
      />

      <div className="fa-glass-window relative z-10 w-full max-w-4xl rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Vibrant Cartographic Spectrum top edge */}
        <div aria-hidden="true" className="relative z-20 lg:col-span-12 h-1.5 fa-spectrum-bar" />

        {/* Left colorful cartographic visual showcase */}
        <div className="hidden lg:flex lg:col-span-6 relative flex-col justify-between p-8 bg-gradient-to-br from-teal-600 via-cyan-700 to-indigo-700 text-white overflow-hidden">
          {/* Subtle background contour rings */}
          <svg
            aria-hidden="true"
            viewBox="0 0 420 420"
            className="pointer-events-none absolute inset-0 w-full h-full opacity-45"
            fill="none"
          >
            <path d="M-20 110 C90 45, 190 165, 310 90 S430 140, 460 100" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
            <path d="M-30 190 C80 120, 210 245, 330 170 S430 200, 460 170" stroke="rgba(255,255,255,0.16)" strokeWidth="1.5" />
            <path d="M-20 275 C100 205, 220 330, 340 250 S430 280, 460 250" stroke="rgba(255,255,255,0.12)" strokeWidth="1.5" />
            <circle cx="325" cy="95" r="78" stroke="rgba(255,255,255,0.16)" strokeWidth="1.2" />
            <circle cx="325" cy="95" r="52" stroke="rgba(255,255,255,0.18)" strokeWidth="1.2" />
          </svg>

          <div className="relative z-10 flex items-center gap-3">
            <span className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-white/20 backdrop-blur-sm border border-white/30 text-white shadow-lg">
              <Compass className="w-6 h-6" />
            </span>
            <div>
              <p className="text-lg font-bold tracking-tight leading-none text-white">FieldAtlas</p>
              <p className="text-xs text-cyan-100 mt-1">Interactive field mapping</p>
            </div>
          </div>

          {/* Dedicated colorful route & pin map illustration band */}
          <div className="relative z-10 my-5 rounded-2xl bg-white/10 backdrop-blur-xs border border-white/20 p-2 overflow-hidden">
            <svg
              aria-hidden="true"
              viewBox="0 0 380 126"
              className="w-full h-auto block"
              fill="none"
            >
              <defs>
                <linearGradient id="faRouteA" x1="20" y1="100" x2="355" y2="26" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#fde047" />
                  <stop offset="50%" stopColor="#fb923c" />
                  <stop offset="100%" stopColor="#fb7185" />
                </linearGradient>
                <linearGradient id="faRouteB" x1="20" y1="30" x2="360" y2="104" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#5eead4" />
                  <stop offset="55%" stopColor="#38bdf8" />
                  <stop offset="100%" stopColor="#c4b5fd" />
                </linearGradient>
                <radialGradient id="faGlowCoral" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#fb7185" stopOpacity="0.6" />
                  <stop offset="100%" stopColor="#fb7185" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="faGlowSun" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#fde047" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#fde047" stopOpacity="0" />
                </radialGradient>
              </defs>

              {/* Soft grid */}
              <path d="M0 32 H380 M0 64 H380 M0 96 H380 M76 0 V126 M152 0 V126 M228 0 V126 M304 0 V126" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />

              {/* Ambient glow pools */}
              <circle cx="290" cy="40" r="46" fill="url(#faGlowCoral)" />
              <circle cx="90" cy="86" r="42" fill="url(#faGlowSun)" />

              {/* Colored route paths */}
              <path
                d="M28 100 C78 66, 128 96, 184 62 C230 34, 256 62, 344 26"
                stroke="url(#faRouteA)"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <path
                d="M32 34 C96 22, 140 62, 204 72 C264 82, 300 100, 354 88"
                stroke="url(#faRouteB)"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray="7 6"
              />

              {/* Multi-hue map pins */}
              <g transform="translate(88, 84)">
                <circle r="13" fill="#fbbf24" fillOpacity="0.3" />
                <circle r="6.5" fill="#fde047" stroke="#ffffff" strokeWidth="2" />
              </g>
              <g transform="translate(184, 62)">
                <circle r="15" fill="#2dd4bf" fillOpacity="0.34" />
                <circle r="7.5" fill="#2dd4bf" stroke="#ffffff" strokeWidth="2.5" />
              </g>
              <g transform="translate(290, 42)">
                <circle r="16" fill="#fb7185" fillOpacity="0.36" />
                <circle r="8" fill="#f43f5e" stroke="#ffffff" strokeWidth="2.5" />
              </g>
              <g transform="translate(344, 26)">
                <circle r="11" fill="#fde047" fillOpacity="0.35" />
                <circle r="5.5" fill="#f59e0b" stroke="#ffffff" strokeWidth="2" />
              </g>
              <g transform="translate(116, 36)">
                <circle r="11" fill="#38bdf8" fillOpacity="0.32" />
                <circle r="5.5" fill="#0ea5e9" stroke="#ffffff" strokeWidth="2" />
              </g>
              <g transform="translate(268, 88)">
                <circle r="12" fill="#c4b5fd" fillOpacity="0.35" />
                <circle r="6" fill="#a78bfa" stroke="#ffffff" strokeWidth="2" />
              </g>
            </svg>
          </div>

          <div className="relative z-10 space-y-4">
            <h2 className="text-[1.65rem] font-bold tracking-tight leading-snug text-white">
              Map every layer, route, and discovery in vivid color.
            </h2>

            <div className="grid grid-cols-1 gap-2.5 text-xs text-white">
              <div className="flex items-center gap-3">
                <span className="w-8 h-8 rounded-xl bg-amber-400/28 border border-amber-200/40 flex items-center justify-center shrink-0">
                  <Layers className="w-4 h-4 text-amber-100" />
                </span>
                <span>Organize multi-layer projects with custom icons and styles</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="w-8 h-8 rounded-xl bg-rose-400/28 border border-rose-200/40 flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4 text-rose-100" />
                </span>
                <span>Import and export KML, GeoJSON, CSV, and spreadsheets</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="w-8 h-8 rounded-xl bg-emerald-400/28 border border-emerald-200/40 flex items-center justify-center shrink-0">
                  <Share2 className="w-4 h-4 text-emerald-100" />
                </span>
                <span>Keep maps private by default or share with your team</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right clean high-contrast sign-in card */}
        <div className="lg:col-span-6 p-7 sm:p-10 flex flex-col justify-center space-y-6 bg-white/80 dark:bg-slate-900/80">
          <div className="flex lg:hidden items-center gap-3">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-gradient-to-br from-teal-500 via-cyan-500 to-indigo-600 text-white shadow-lg shadow-cyan-500/25">
              <Compass className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-xl font-bold tracking-tight leading-none">FieldAtlas</h1>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Multi-project mapping platform
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <h1 className="text-2xl sm:text-[1.7rem] font-bold tracking-tight leading-snug text-slate-900 dark:text-white">
              {sharedInvite ? (
                <>
                  Open your{' '}
                  <span className="bg-gradient-to-r from-teal-600 via-cyan-600 to-indigo-600 dark:from-teal-300 dark:via-sky-300 dark:to-indigo-300 bg-clip-text text-transparent">
                    shared project
                  </span>
                </>
              ) : (
                <>
                  Welcome to{' '}
                  <span className="bg-gradient-to-r from-teal-600 via-cyan-600 to-indigo-600 dark:from-teal-300 dark:via-sky-300 dark:to-indigo-300 bg-clip-text text-transparent">
                    FieldAtlas
                  </span>
                </>
              )}
            </h1>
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

          <div className="pt-1 space-y-4">
            <button
              type="button"
              onClick={onGoogleSignIn}
              disabled={signingIn}
              className="w-full flex items-center justify-center gap-2.5 px-5 py-3.5 text-sm font-semibold text-white bg-gradient-to-r from-teal-600 via-cyan-600 to-indigo-600 hover:from-teal-500 hover:via-cyan-500 hover:to-indigo-500 shadow-lg shadow-cyan-600/25 hover:shadow-cyan-500/35 disabled:opacity-60 rounded-xl transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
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

            <div className="text-[11px] text-center text-slate-600 dark:text-slate-400 leading-relaxed">
              Your workspaces stay private unless you share a project.{' '}
              <button
                type="button"
                onClick={onOpenPrivacyPolicy}
                className="font-semibold text-teal-700 dark:text-teal-300 hover:text-cyan-700 dark:hover:text-cyan-200 hover:underline cursor-pointer"
              >
                Privacy Policy &amp; Admin Disclosure
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
