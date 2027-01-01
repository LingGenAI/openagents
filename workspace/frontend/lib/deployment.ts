// Build-time switches for a server you run yourself (set by the docker-compose
// files). Kept in one place so the sign-in entry points agree.

/** A build for your own server: nothing is sent to openagents.org for sign-in. */
export const SELF_HOSTED = process.env.NEXT_PUBLIC_SELF_HOSTED === '1';

/**
 * Accounts on your own server. On when the build names a Firebase project
 * (NEXT_PUBLIC_FIREBASE_PROJECT_ID): people then sign in with Google on this
 * server's own address, and private threads, members and roles work. Off, the
 * server is opened with workspace tokens only.
 */
export const SELF_HOSTED_ACCOUNTS =
  SELF_HOSTED && Boolean((process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '').trim());

const HOSTED_API = 'https://workspace-endpoint.openagents.org';

/**
 * The API base this page talks to, when something has already said which one
 * that is. In the desktop bundle `__OA_API_URL__` is assigned by the launcher's
 * preload before the first script (vite.config.ts maps NEXT_PUBLIC_API_URL
 * onto it), so a self-hosted endpoint is a runtime setting there, not a
 * rebuild. Undefined on the web build.
 */
function injectedApiBase(): string | null {
  try {
    const v = (globalThis as { __OA_API_URL__?: unknown }).__OA_API_URL__;
    return typeof v === 'string' && v ? v : null;
  } catch {
    return null;
  }
}

/**
 * Local email+password accounts on your own server (backend POST
 * /v1/auth/register|login, needs WORKSPACE_SESSION_SECRET there). On, the
 * sign-in page shows the email+password form alongside whatever else is
 * available.
 *
 * Web build: NEXT_PUBLIC_LOCAL_ACCOUNTS=1 (the self-hosted compose files).
 * Desktop bundle: the same signal the API base uses — an injected
 * `__OA_API_URL__` pointing anywhere other than the hosted default means this
 * launcher is pointed at a server that owns its accounts, so the form
 * follows it at run time with no rebuild.
 */
export const LOCAL_ACCOUNTS =
  process.env.NEXT_PUBLIC_LOCAL_ACCOUNTS === '1' ||
  (() => {
    const api = injectedApiBase();
    return api !== null && !api.replace(/\/+$/, '').startsWith(HOSTED_API);
  })();
