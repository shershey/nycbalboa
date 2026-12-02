// GET: sends an organizer to Google to sign in for the door page.

import { doorAuthConfigured, googleSignInUrl, newState, STATE_COOKIE } from '../../../lib/classes/door-auth.js';
import { classesEnabled, getEnv } from '../../../lib/classes/preview.js';

export const prerender = false;

export async function GET(context) {
  const { request, locals, cookies } = context;
  if (!classesEnabled(context)) return new Response('Not found', { status: 404 });
  const env = getEnv(locals);
  if (!doorAuthConfigured(env)) return Response.redirect(new URL('/classes/door', request.url), 303);

  const url = new URL(request.url);
  const state = newState();
  // Lax so it comes back on Google's redirect; it only lives for 10 minutes.
  cookies.set(STATE_COOKIE, state, { path: '/', maxAge: 600, sameSite: 'lax', httpOnly: true, secure: url.protocol === 'https:' });
  return new Response(null, { status: 303, headers: { Location: googleSignInUrl(env, url.origin, state) } });
}
