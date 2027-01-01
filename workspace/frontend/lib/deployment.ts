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

/**
 * Local email+password accounts on your own server (NEXT_PUBLIC_LOCAL_ACCOUNTS=1,
 * build-time). The backend's POST /v1/auth/register|login own the account and
 * mint a workspace session — the Google-free path a self-hosted deployment
 * without a Firebase project needs. On, the sign-in page shows the
 * email+password form alongside whatever else is available.
 */
export const LOCAL_ACCOUNTS =
  process.env.NEXT_PUBLIC_LOCAL_ACCOUNTS === '1';
