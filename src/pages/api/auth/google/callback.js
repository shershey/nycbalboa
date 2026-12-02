// GET: Google sends people back here after they sign in. This only records WHO
// they are; the page they return to decides what they can do.

import {
  createSession,
  emailFromGoogle,
  safeNext,
  SESSION_COOKIE,
  sessionCookieOptions,
  STATE_COOKIE,
} from '../../../../lib/auth.js';
import { classesEnabled, getEnv } from '../../../../lib/classes/preview.js';

export const prerender = false;

const seeOther = (location) => new Response(null, { status: 303, headers: { Location: location } });

export async function GET(context) {
  const { request, locals, cookies } = context;
  if (!classesEnabled(context)) return new Response('Not found', { status: 404 });
  const env = getEnv(locals);
  const url = new URL(request.url);

  let saved = {};
  try {
    saved = JSON.parse(cookies.get(STATE_COOKIE)?.value || '{}');
  } catch {
    saved = {};
  }
  cookies.delete(STATE_COOKIE, { path: '/' });
  const next = safeNext(saved.next);
  const failed = () => seeOther(`${next}${next.includes('?') ? '&' : '?'}problem=signin`);

  const code = url.searchParams.get('code');
  if (!code || !saved.state || url.searchParams.get('state') !== saved.state) return failed();

  try {
    const email = await emailFromGoogle(env, url.origin, code);
    cookies.set(SESSION_COOKIE, await createSession(env, email), sessionCookieOptions(url.protocol === 'https:'));
    return seeOther(next);
  } catch (error) {
    console.error('Google sign-in failed', error);
    return failed();
  }
}
