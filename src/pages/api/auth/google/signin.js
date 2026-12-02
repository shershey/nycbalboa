// GET /api/auth/google/signin?next=/admin : sends someone to Google to sign in.

import { authConfigured, canonicalUrl, googleSignInUrl, newState, safeNext, STATE_COOKIE } from '../../../../lib/auth.js';
import { classesEnabled, getEnv } from '../../../../lib/classes/preview.js';

export const prerender = false;

export async function GET(context) {
  const { request, locals, cookies } = context;
  // Sign-in is only used by preview pages for now.
  if (!classesEnabled(context)) return new Response('Not found', { status: 404 });
  const env = getEnv(locals);
  const url = new URL(request.url);

  // Started on www.nycbalboa.com (or http)? Restart on https://nycbalboa.com,
  // carrying the preview along since cookies don't cross between the two.
  const canonical = canonicalUrl(url);
  if (canonical) {
    canonical.searchParams.set('preview', 'classes');
    return new Response(null, { status: 303, headers: { Location: canonical.toString() } });
  }
  const next = safeNext(url.searchParams.get('next'));
  if (!authConfigured(env)) return new Response(null, { status: 303, headers: { Location: next } });

  const state = newState();
  // Lax so it comes back on Google's redirect; it only lives for 10 minutes.
  cookies.set(STATE_COOKIE, JSON.stringify({ state, next }), {
    path: '/',
    maxAge: 600,
    sameSite: 'lax',
    httpOnly: true,
    secure: url.protocol === 'https:',
  });
  return new Response(null, { status: 303, headers: { Location: googleSignInUrl(env, url.origin, state) } });
}
