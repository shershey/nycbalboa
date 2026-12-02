// Organizer sign-in for the door page (/classes/door): "Sign in with Google",
// allowed only for emails on the classes sheet's "Door access" tab.
//
// Secrets (Cloudflare Worker secrets; .dev.vars locally):
//   GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET  (Google Cloud OAuth client)
//   DOOR_SESSION_SECRET  (any long random string; changing it signs everyone out)

import { batchGet } from '../google-sheets.js';
import { CLASSES_SHEET_ID } from './config.js';

export const SESSION_COOKIE = 'nycb_door_session';
export const STATE_COOKIE = 'nycb_door_state';
const SESSION_DAYS = 30;
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const encoder = new TextEncoder();

export function doorAuthConfigured(env) {
  return Boolean(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET && env.DOOR_SESSION_SECRET);
}

// ── small helpers ───────────────────────────────────────────────────────────

function base64UrlEncode(text) {
  let binary = '';
  for (const byte of encoder.encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  return new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
}

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
  return [...signature].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function sameString(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

// ── who's allowed ───────────────────────────────────────────────────────────

// Rows of the "Door access" tab: [Google email, Name, Notes].
export function parseAllowList(rows) {
  const people = new Map();
  for (const row of rows) {
    const email = normalizeEmail(row[0]);
    if (email.includes('@')) people.set(email, String(row[1] || '').trim());
  }
  return people;
}

export async function findDoorPerson(env, email) {
  const [rows] = await batchGet(env, CLASSES_SHEET_ID, ["'Door access'!A2:C"]);
  const people = parseAllowList(rows);
  const key = normalizeEmail(email);
  return people.has(key) ? { email: key, name: people.get(key) || key } : null;
}

// ── Google sign-in ──────────────────────────────────────────────────────────

export const redirectUri = (origin) => `${origin}/api/classes/door-callback`;

export function googleSignInUrl(env, origin, state) {
  const params = new URLSearchParams({
    client_id: env.GOOGLE_OAUTH_CLIENT_ID,
    redirect_uri: redirectUri(origin),
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });
  return `${AUTH_URL}?${params}`;
}

export function newState() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Swaps Google's one-time code for the signed-in person's verified email. The
// ID token comes straight from Google's token endpoint over HTTPS (using our
// client secret), so its contents can be trusted without re-checking the signature.
export async function emailFromGoogle(env, origin, code, fetchImpl = fetch) {
  const response = await fetchImpl(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_OAUTH_CLIENT_ID,
      client_secret: env.GOOGLE_OAUTH_CLIENT_SECRET,
      redirect_uri: redirectUri(origin),
      grant_type: 'authorization_code',
    }),
  });
  const data = await response.json();
  if (!response.ok || !data.id_token) throw new Error(`Google sign-in failed: ${data.error_description || data.error || response.status}`);

  const claims = JSON.parse(base64UrlDecode(data.id_token.split('.')[1] || ''));
  const issuerOk = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  if (!issuerOk || claims.aud !== env.GOOGLE_OAUTH_CLIENT_ID || claims.exp * 1000 < Date.now()) {
    throw new Error('Google sign-in returned an unexpected token');
  }
  if (!claims.email || claims.email_verified !== true) throw new Error('Google account email is not verified');
  return normalizeEmail(claims.email);
}

// ── session cookie ──────────────────────────────────────────────────────────

export async function createSession(env, person, now = Date.now()) {
  const payload = base64UrlEncode(JSON.stringify({ email: person.email, exp: now + SESSION_DAYS * 86_400_000 }));
  return `${payload}.${await hmac(env.DOOR_SESSION_SECRET, payload)}`;
}

export async function readSession(env, value, now = Date.now()) {
  const [payload, signature] = String(value || '').split('.');
  if (!payload || !signature || !env.DOOR_SESSION_SECRET) return null;
  if (!sameString(signature, await hmac(env.DOOR_SESSION_SECRET, payload))) return null;
  try {
    const session = JSON.parse(base64UrlDecode(payload));
    return session.exp > now && session.email ? session : null;
  } catch {
    return null;
  }
}

export const sessionCookieOptions = (secure) => ({
  path: '/',
  maxAge: SESSION_DAYS * 86_400,
  sameSite: 'lax',
  httpOnly: true,
  secure,
});

// The signed-in organizer, or null. Re-checks the "Door access" tab every time,
// so deleting someone's row there removes their access right away.
export async function getDoorPerson(cookies, env) {
  if (!doorAuthConfigured(env)) return null;
  const session = await readSession(env, cookies.get(SESSION_COOKIE)?.value);
  if (!session) return null;
  return findDoorPerson(env, session.email);
}

export function signOutOfDoor(cookies) {
  cookies.delete(SESSION_COOKIE, { path: '/' });
}
