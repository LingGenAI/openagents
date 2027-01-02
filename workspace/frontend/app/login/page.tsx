'use client';
import { Suspense, useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import Image from 'next/image';
import { useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Bot,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { useOpenAgentsAuth } from '@/lib/openagents-auth-context';
import { getApiBaseUrl } from '@/lib/api-base';
import { saveWorkspaceSession } from '@/lib/workspace-session';
import { LOCAL_ACCOUNTS } from '@/lib/deployment';
import { useT } from '@/lib/i18n';
import s from './login.module.css';

/** Deterministic spark field — fixed values keep the server and client renders identical. */
const SPARKS = [
  { x: '6%', y: '78%', dur: '13s', delay: '-2s' },
  { x: '14%', y: '58%', dur: '17s', delay: '-9s' },
  { x: '24%', y: '86%', dur: '15s', delay: '-4s' },
  { x: '33%', y: '64%', dur: '19s', delay: '-12s' },
  { x: '41%', y: '90%', dur: '12s', delay: '-7s' },
  { x: '52%', y: '72%', dur: '16s', delay: '-3s' },
  { x: '61%', y: '84%', dur: '14s', delay: '-10s' },
  { x: '70%', y: '62%', dur: '18s', delay: '-5s' },
  { x: '78%', y: '88%', dur: '13s', delay: '-8s' },
  { x: '87%', y: '70%', dur: '15s', delay: '-1s' },
  { x: '92%', y: '54%', dur: '20s', delay: '-13s' },
  { x: '10%', y: '34%', dur: '18s', delay: '-15s' },
  { x: '68%', y: '38%', dur: '21s', delay: '-6s' },
  { x: '48%', y: '46%', dur: '23s', delay: '-16s' },
] as const;

function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className={`${s.aurora} ${s.a1}`} />
      <div className={`${s.aurora} ${s.a2}`} />
      <div className={`${s.aurora} ${s.a3}`} />
      <div className={s.grid} />
      {SPARKS.map((p, i) => (
        <span
          key={i}
          className={s.spark}
          style={{ left: p.x, top: p.y, animationDuration: p.dur, animationDelay: p.delay }}
        />
      ))}
      <div className={s.vignette} />
    </div>
  );
}

function BrandMark({ size = 56 }: { size?: number }) {
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <span aria-hidden className={`${s.ring} absolute -inset-1.5`} />
      <Image
        src="/logo-icon.png"
        alt="LinggenAI Teams"
        width={size}
        height={size}
        priority
        draggable={false}
        className="relative h-full w-full rounded-[26%] object-cover"
      />
    </span>
  );
}

function BrandPanel() {
  const t = useT();
  const feats = [
    { icon: ShieldCheck, title: t('localAuth.feature1Title'), desc: t('localAuth.feature1Desc') },
    { icon: Bot, title: t('localAuth.feature2Title'), desc: t('localAuth.feature2Desc') },
    { icon: Server, title: t('localAuth.feature3Title'), desc: t('localAuth.feature3Desc') },
  ];
  return (
    <section className="hidden lg:flex lg:min-w-0 lg:flex-1 lg:flex-col lg:justify-between lg:self-stretch lg:py-4">
      <div className={`${s.rise} flex items-center gap-3.5`}>
        <BrandMark size={56} />
        <span className="text-lg font-semibold tracking-tight">LinggenAI Teams</span>
      </div>

      <div className="max-w-xl">
        <h1
          className={`${s.rise} text-4xl font-semibold leading-[1.18] tracking-tight xl:text-5xl`}
          style={{ animationDelay: '80ms' }}
        >
          {t('localAuth.tagline')}
        </h1>
        <p
          className={`${s.rise} mt-5 text-base leading-relaxed text-slate-400 sm:text-lg`}
          style={{ animationDelay: '160ms' }}
        >
          {t('localAuth.heroSub')}
        </p>
        <ul className="mt-10 space-y-5">
          {feats.map(({ icon: Icon, title, desc }, i) => (
            <li
              key={title}
              className={`${s.rise} flex items-start gap-3.5`}
              style={{ animationDelay: `${240 + i * 80}ms` }}
            >
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.05] text-sky-300">
                <Icon className="size-[18px]" strokeWidth={1.8} aria-hidden />
              </span>
              <div>
                <p className="text-sm font-medium text-white">{title}</p>
                <p className="mt-0.5 text-sm leading-relaxed text-slate-400">{desc}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <p className={`${s.rise} text-xs text-slate-500`} style={{ animationDelay: '520ms' }}>
        {t('localAuth.serverNote')}
      </p>
    </section>
  );
}

/** Email+password sign-in against this server's own accounts (self-hosted). */
function LocalAccountForm({ returnTo }: { returnTo: string }) {
  const t = useT();
  const { adoptWorkspaceSession } = useOpenAgentsAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setError('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`${getApiBaseUrl()}/v1/auth/${mode === 'login' ? 'login' : 'register'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          mode === 'login'
            ? { email: email.trim(), password }
            : { email: email.trim(), password, display_name: displayName.trim() || undefined },
        ),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.data?.session_token) {
        setError(json?.message || t('localAuth.failed'));
        return;
      }
      const session = {
        token: json.data.session_token as string,
        email: json.data.email as string,
        displayName: (json.data.display_name ?? null) as string | null,
        expiresAt: Math.floor(new Date(json.data.expires_at as string).getTime() / 1000),
      };
      saveWorkspaceSession(session);
      adoptWorkspaceSession(session);
      window.location.replace(returnTo);
    } catch {
      setError(t('localAuth.failed'));
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    'peer h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] pl-10 pr-3 text-sm text-white placeholder:text-slate-500 outline-none transition duration-200 focus:border-sky-400/70 focus:bg-white/[0.06] focus:ring-4 focus:ring-sky-500/15';
  const iconCls =
    'pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-500 transition-colors peer-focus:text-sky-300';
  const labelCls = 'mb-1.5 block text-xs font-medium text-slate-400';

  return (
    <div className={`${s.card} ${s.rise} w-full max-w-md rounded-3xl p-6 sm:p-8`} style={{ animationDelay: '120ms' }}>
      {/* mode switch */}
      <div className="relative grid grid-cols-2 rounded-xl bg-white/[0.05] p-1 text-sm font-medium">
        <span
          aria-hidden
          className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-lg bg-white shadow transition-transform duration-300 ease-out"
          style={{ transform: mode === 'login' ? 'translateX(0)' : 'translateX(100%)' }}
        />
        <button
          type="button"
          aria-pressed={mode === 'login'}
          onClick={() => switchMode('login')}
          className={`relative z-10 flex h-9 items-center justify-center rounded-lg transition-colors ${
            mode === 'login' ? 'text-slate-950' : 'text-slate-300 hover:text-white'
          }`}
        >
          {t('localAuth.logIn')}
        </button>
        <button
          type="button"
          aria-pressed={mode === 'register'}
          onClick={() => switchMode('register')}
          className={`relative z-10 flex h-9 items-center justify-center rounded-lg transition-colors ${
            mode === 'register' ? 'text-slate-950' : 'text-slate-300 hover:text-white'
          }`}
        >
          {t('localAuth.signUp')}
        </button>
      </div>

      <div className="mt-6">
        <h2 className="text-xl font-semibold tracking-tight text-white">
          {mode === 'login' ? t('localAuth.signInTitle') : t('localAuth.signUpTitle')}
        </h2>
        <p className="mt-1.5 text-sm text-slate-400">
          {mode === 'login' ? t('localAuth.cardLoginHint') : t('localAuth.cardRegisterHint')}
        </p>
      </div>

      <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
        <div>
          <label htmlFor="login-email" className={labelCls}>
            {t('localAuth.email')}
          </label>
          <div className="relative">
            <input
              id="login-email"
              className={inputCls}
              type="email"
              autoComplete="email"
              required
              placeholder="name@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Mail className={iconCls} aria-hidden />
          </div>
        </div>

        {mode === 'register' && (
          <div>
            <label htmlFor="login-name" className={labelCls}>
              {t('localAuth.displayName')}
            </label>
            <div className="relative">
              <input
                id="login-name"
                className={inputCls}
                type="text"
                maxLength={80}
                autoComplete="name"
                placeholder={t('localAuth.displayName')}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
              <Bot className={iconCls} aria-hidden />
            </div>
          </div>
        )}

        <div>
          <label htmlFor="login-password" className={labelCls}>
            {t('localAuth.password')}
          </label>
          <div className="relative">
            <input
              id="login-password"
              className={`${inputCls} pr-11`}
              type={showPassword ? 'text' : 'password'}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={mode === 'register' ? 8 : 1}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <Lock className={iconCls} aria-hidden />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? t('localAuth.passwordHide') : t('localAuth.passwordShow')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-500 transition-colors hover:text-slate-200"
            >
              {showPassword ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
            </button>
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-red-400/25 bg-red-500/10 px-3.5 py-2.5 text-sm leading-relaxed text-red-200"
          >
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="group relative mt-1 flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-sm font-semibold text-white shadow-[0_10px_30px_-10px_rgba(56,132,255,0.8)] transition-all duration-200 hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70"
        >
          <span
            aria-hidden
            className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 ease-out group-hover:translate-x-full"
          />
          {busy ? <Loader2 className="relative size-4 animate-spin" aria-hidden /> : null}
          <span className="relative">
            {busy ? t('localAuth.busy') : mode === 'login' ? t('localAuth.logIn') : t('localAuth.signUp')}
          </span>
          {!busy && (
            <ArrowRight className="relative size-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
          )}
        </button>
      </form>

      <button
        type="button"
        onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
        className="mx-auto mt-5 block text-sm text-slate-400 transition-colors hover:text-sky-300"
      >
        {mode === 'login' ? t('localAuth.noAccount') : t('localAuth.hasAccount')}
      </button>

      <p className="mt-6 border-t border-white/[0.06] pt-4 text-center text-[11px] leading-relaxed text-slate-500 lg:hidden">
        {t('localAuth.serverNote')}
      </p>
    </div>
  );
}

function Login() {
  const t = useT();
  const { user, idToken, loading, signIn } = useOpenAgentsAuth();
  const params = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const target = params.get('returnTo') || '/';
  // Only same-origin application paths may be used as the return destination.
  const returnTo =
    target.startsWith('/') && !target.startsWith('//') && !target.includes('\\') && !target.startsWith('/login')
      ? target
      : '/';
  useEffect(() => {
    if (!loading && user && idToken) window.location.replace(returnTo);
  }, [loading, user, idToken, returnTo]);

  return (
    <main className={`${s.page} relative isolate min-h-screen overflow-hidden text-white antialiased`}>
      <Backdrop />
      <div className="relative z-10 mx-auto flex min-h-screen w-full max-w-6xl flex-col justify-center gap-8 px-5 py-10 sm:px-8 lg:flex-row lg:items-stretch lg:gap-16 lg:py-12">
        {/* mobile brand bar */}
        <div className={`${s.rise} flex items-center gap-3 lg:hidden`}>
          <BrandMark size={40} />
          <span className="text-base font-semibold tracking-tight">LinggenAI Teams</span>
        </div>

        <BrandPanel />

        <section className="flex w-full items-center justify-center lg:w-[420px] lg:flex-none">
          {LOCAL_ACCOUNTS ? (
            <LocalAccountForm returnTo={returnTo} />
          ) : (
            <div
              className={`${s.card} ${s.rise} flex w-full max-w-md flex-col items-start gap-4 rounded-3xl p-8`}
              style={{ animationDelay: '120ms' }}
            >
              <h1 className="text-xl font-semibold tracking-tight">{t('workspaceGate.signInTitle')}</h1>
              <p className="text-sm leading-relaxed text-slate-400">{t('workspaceGate.signInBody')}</p>
              <button
                type="button"
                disabled={loading || busy}
                onClick={async () => {
                  setBusy(true);
                  setError('');
                  try {
                    await signIn();
                  } catch (e) {
                    setError(e instanceof Error ? e.message : t('workspaceGate.loadFailedTitle'));
                  } finally {
                    setBusy(false);
                  }
                }}
                className="flex h-11 w-full items-center justify-center rounded-xl bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-70"
              >
                {t('workspaceGate.logIn')}
              </button>
              {error && (
                <p role="alert" className="text-sm text-red-200">
                  {error}
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}
