import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';
import { load } from '@tauri-apps/plugin-store';
import { isTauri } from './runtime';

export const CONSENT_VERSION = '2026-dictation-v1';

export interface HodoiSession {
  subject: string;
  displayName: string;
  mode: 'connect' | 'local_rehearsal';
  issuer: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: string;
  consentVersion: string;
  consentedAt: string;
}

interface ConnectConfig {
  issuer: string;
  clientId: string;
}

interface OAuthCallbackPayload {
  code?: string | null;
  state?: string | null;
  error?: string | null;
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
}

interface MeResponse {
  sub?: string;
  subject?: string;
  id?: string;
  name?: string;
  display_name?: string;
  preferred_username?: string;
  email?: string;
}

const STORE_FILE = 'hodoi-auth.json';
const STORE_KEY = 'hodoi_session';
const LOCAL_SESSION_KEY = 'hodoi_session_v1';

const getConnectConfig = (): ConnectConfig => {
  const rawIssuer = (import.meta.env.VITE_HODOI_CONNECT_ISSUER || '').trim().replace(/\/+$/, '');
  const clientId = (import.meta.env.VITE_HODOI_CONNECT_CLIENT_ID || '').trim();
  if (!rawIssuer) {
    throw new Error('VITE_HODOI_CONNECT_ISSUER is not configured.');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawIssuer);
  } catch {
    throw new Error('VITE_HODOI_CONNECT_ISSUER must be a valid HTTPS URL.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('VITE_HODOI_CONNECT_ISSUER must use HTTPS.');
  }
  if (!clientId) {
    throw new Error('VITE_HODOI_CONNECT_CLIENT_ID is not configured.');
  }
  return { issuer: parsed.toString().replace(/\/+$/, ''), clientId };
};

export const isConnectConfigured = (): boolean => {
  try {
    getConnectConfig();
    return true;
  } catch {
    return false;
  }
};

export const canUseLocalRehearsal = (): boolean =>
  import.meta.env.DEV && import.meta.env.VITE_HODOI_DEV_ALLOW_LOCAL === '1';

const base64Url = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const generatePkce = async (): Promise<{
  codeVerifier: string;
  codeChallenge: string;
  state: string;
  nonce: string;
}> => {
  const verifierBytes = crypto.getRandomValues(new Uint8Array(32));
  const verifier = base64Url(verifierBytes);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64Url(new Uint8Array(digest));
  const state = base64Url(crypto.getRandomValues(new Uint8Array(16)));
  const nonce = base64Url(crypto.getRandomValues(new Uint8Array(16)));
  return { codeVerifier: verifier, codeChallenge: challenge, state, nonce };
};

const saveSession = async (session: HodoiSession): Promise<void> => {
  if (isTauri()) {
    try {
      const store = await load(STORE_FILE, { autoSave: false });
      await store.set(STORE_KEY, session);
      await store.save();
      return;
    } catch (error) {
      console.error('Failed to save session to Tauri store:', error);
    }
  }
  localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(session));
};

const readStoredSession = async (): Promise<HodoiSession | null> => {
  if (isTauri()) {
    try {
      const store = await load(STORE_FILE, { autoSave: false });
      const stored = await store.get<HodoiSession>(STORE_KEY);
      if (stored) return stored;
    } catch (error) {
      console.error('Failed to load session from Tauri store:', error);
    }
  }
  try {
    const raw = localStorage.getItem(LOCAL_SESSION_KEY);
    return raw ? (JSON.parse(raw) as HodoiSession) : null;
  } catch (error) {
    console.error('Failed to load session from localStorage:', error);
    return null;
  }
};

export const loadSession = async (): Promise<HodoiSession | null> => {
  const session = await readStoredSession();
  if (!session || !session.subject) return null;
  if (session.consentVersion !== CONSENT_VERSION) return null;
  if (session.mode !== 'connect' && session.mode !== 'local_rehearsal') return null;
  if (session.mode === 'local_rehearsal' && !canUseLocalRehearsal()) return null;
  return session;
};

export const signInWithConnect = async (): Promise<HodoiSession> => {
  if (!isTauri()) {
    throw new Error('HODOI Connect sign-in is available in the HODOI Dictation desktop app.');
  }
  const { issuer, clientId } = getConnectConfig();
  const discoveryRes = await fetch(`${issuer}/.well-known/openid-configuration`, {
    headers: { Accept: 'application/json' },
  });
  if (!discoveryRes.ok) {
    throw new Error(`HODOI discovery failed (${discoveryRes.status}).`);
  }
  const metadata = (await discoveryRes.json()) as {
    issuer?: string;
    authorization_endpoint?: string;
    token_endpoint?: string;
  };
  if (
    metadata.issuer !== issuer ||
    !metadata.authorization_endpoint ||
    !metadata.token_endpoint ||
    new URL(metadata.authorization_endpoint).origin !== new URL(issuer).origin ||
    new URL(metadata.token_endpoint).origin !== new URL(issuer).origin
  ) {
    throw new Error('HODOI discovery returned invalid endpoints.');
  }

  const { codeVerifier, codeChallenge, state, nonce } = await generatePkce();
  const resource = `${issuer}/connect/v1`;

  const port = await invoke<number>('start_oauth_loopback');
  const redirectUri = `http://127.0.0.1:${port}/callback`;

  const authUrl = new URL(metadata.authorization_endpoint);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'openid connect');
  authUrl.searchParams.set('resource', resource);
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('nonce', nonce);
  authUrl.searchParams.set('prompt', 'login');
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  let resolveCallback!: (payload: OAuthCallbackPayload) => void;
  let rejectCallback!: (error: Error) => void;
  const callbackPromise = new Promise<OAuthCallbackPayload>((resolve, reject) => {
    resolveCallback = resolve;
    rejectCallback = reject;
  });
  const timeout = setTimeout(() => rejectCallback(new Error('HODOI sign-in timed out.')), 5 * 60 * 1000);
  const unlisten = await listen<OAuthCallbackPayload>('oauth://callback', (event) => {
    resolveCallback(event.payload);
  });

  let payload: OAuthCallbackPayload;
  try {
    await openUrl(authUrl.toString());
    payload = await callbackPromise;
  } finally {
    clearTimeout(timeout);
    unlisten();
  }

  if (payload.error) {
    throw new Error(`HODOI sign-in failed: ${payload.error}`);
  }
  if (!payload.state || payload.state !== state) {
    throw new Error('HODOI sign-in state mismatch.');
  }
  if (!payload.code) {
    throw new Error('HODOI sign-in did not return an authorization code.');
  }

  const tokenResponse = await fetch(metadata.token_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: payload.code,
      redirect_uri: redirectUri,
      client_id: clientId,
      resource,
      code_verifier: codeVerifier,
    }).toString(),
  });
  if (!tokenResponse.ok) {
    throw new Error(`HODOI token exchange failed (${tokenResponse.status}).`);
  }
  const tokenData = (await tokenResponse.json()) as TokenResponse;
  if (!tokenData.access_token) {
    throw new Error('HODOI token exchange returned no access token.');
  }

  const meResponse = await fetch(`${issuer}/connect/v1/me`, {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: 'application/json',
    },
  });
  if (!meResponse.ok) {
    throw new Error(`HODOI account lookup failed (${meResponse.status}).`);
  }
  const me = (await meResponse.json()) as MeResponse;
  const subject = String(me.sub ?? me.subject ?? me.id ?? '').trim();
  if (!subject) {
    throw new Error('HODOI account response did not include a subject.');
  }
  const displayName = String(me.name ?? me.display_name ?? me.preferred_username ?? me.email ?? subject);

  const session: HodoiSession = {
    subject,
    displayName,
    mode: 'connect',
    issuer,
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token,
    expiresAt: typeof tokenData.expires_in === 'number'
      ? new Date(Date.now() + tokenData.expires_in * 1000).toISOString()
      : undefined,
    consentVersion: CONSENT_VERSION,
    consentedAt: new Date().toISOString(),
  };
  await saveSession(session);
  return session;
};

export const signInLocalRehearsal = async (): Promise<HodoiSession> => {
  if (!canUseLocalRehearsal()) {
    throw new Error('Local rehearsal mode is disabled.');
  }
  const session: HodoiSession = {
    subject: 'local-rehearsal',
    displayName: 'Local Rehearsal',
    mode: 'local_rehearsal',
    issuer: 'local',
    consentVersion: CONSENT_VERSION,
    consentedAt: new Date().toISOString(),
  };
  await saveSession(session);
  return session;
};

export const signOut = async (): Promise<void> => {
  if (isTauri()) {
    try {
      const store = await load(STORE_FILE, { autoSave: false });
      await store.delete(STORE_KEY);
      await store.save();
    } catch (error) {
      console.error('Failed to clear stored session:', error);
    }
  }
  try {
    localStorage.removeItem(LOCAL_SESSION_KEY);
  } catch (error) {
    console.error('Failed to clear local session:', error);
  }
};
