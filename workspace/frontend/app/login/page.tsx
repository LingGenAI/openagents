'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useOpenAgentsAuth } from '@/lib/openagents-auth-context';
import { getApiBaseUrl } from '@/lib/api-base';
import { saveWorkspaceSession } from '@/lib/workspace-session';
import { LOCAL_ACCOUNTS } from '@/lib/deployment';
import { useT } from '@/lib/i18n';
import { Button } from '@/components/ui/reui/button';

/** Email+password sign-in against this server's own accounts (self-hosted). */
function LocalAccountForm({ returnTo }: { returnTo: string }) {
  const t = useT();
  const { adoptWorkspaceSession } = useOpenAgentsAuth();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    try {
      const res = await fetch(`${getApiBaseUrl()}/v1/auth/${mode === 'login' ? 'login' : 'register'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'login'
          ? { email: email.trim(), password }
          : { email: email.trim(), password, display_name: displayName.trim() || undefined }),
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

  const inputCls = 'w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring';

  return <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-3">
    <h1 className="text-xl font-semibold text-center">
      {mode === 'login' ? t('localAuth.signInTitle') : t('localAuth.signUpTitle')}
    </h1>
    <input
      className={inputCls}
      type="email"
      autoComplete="email"
      required
      placeholder={t('localAuth.email')}
      value={email}
      onChange={(e) => setEmail(e.target.value)}
    />
    {mode === 'register' && (
      <input
        className={inputCls}
        type="text"
        maxLength={80}
        autoComplete="name"
        placeholder={t('localAuth.displayName')}
        value={displayName}
        onChange={(e) => setDisplayName(e.target.value)}
      />
    )}
    <input
      className={inputCls}
      type="password"
      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
      required
      minLength={mode === 'register' ? 8 : 1}
      placeholder={t('localAuth.password')}
      value={password}
      onChange={(e) => setPassword(e.target.value)}
    />
    <Button type="submit" disabled={busy}>
      {busy ? t('localAuth.busy') : (mode === 'login' ? t('localAuth.logIn') : t('localAuth.signUp'))}
    </Button>
    {error && <p role="alert" className="text-sm text-destructive text-center">{error}</p>}
    <button
      type="button"
      className="text-sm text-muted-foreground underline-offset-2 hover:underline"
      onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}
    >
      {mode === 'login' ? t('localAuth.noAccount') : t('localAuth.hasAccount')}
    </button>
  </form>;
}

function Login() {
  const t = useT();
  const { user, idToken, loading, signIn } = useOpenAgentsAuth();
  const params = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const target = params.get('returnTo') || '/';
  // Only same-origin application paths may be used as the return destination.
  const returnTo = target.startsWith('/') && !target.startsWith('//') && !target.includes('\\') && !target.startsWith('/login') ? target : '/';
  useEffect(() => { if (!loading && user && idToken) window.location.replace(returnTo); }, [loading, user, idToken, returnTo]);
  return <main className="flex min-h-screen flex-col items-center justify-center gap-5 bg-background p-8">
    {LOCAL_ACCOUNTS ? (
      <LocalAccountForm returnTo={returnTo} />
    ) : (
      <>
        <h1 className="text-xl font-semibold">{t('workspaceGate.signInTitle')}</h1>
        <p className="max-w-md text-center text-sm text-muted-foreground">{t('workspaceGate.signInBody')}</p>
        <Button disabled={loading || busy} onClick={async () => {
          setBusy(true); setError('');
          try { await signIn(); } catch (e) { setError(e instanceof Error ? e.message : t('workspaceGate.loadFailedTitle')); }
          finally { setBusy(false); }
        }}>{t('workspaceGate.logIn')}</Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </>
    )}
  </main>;
}

export default function LoginPage() {
  return <Suspense><Login /></Suspense>;
}
