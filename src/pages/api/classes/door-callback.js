// GET: Google sends the organizer back here after they sign in.

import {
  createSession,
  emailFromGoogle,
  findDoorPerson,
  SESSION_COOKIE,
  sessionCookieOptions,
  STATE_COOKIE,
} from '../../../lib/classes/door-auth.js';
import { classesEnabled, getEnv } from '../../../lib/classes/preview.js';

export const prerender = false;

const seeOther = (location) => new Response(null, { status: 303, headers: { Location: location } });

export async function GET(context) {
  const { request, locals, cookies } = context;
  if (!classesEnabled(context)) return new Response('Not found', { status: 404 });
  const env = getEnv(locals);
  const url = new URL(request.url);

  const expectedState = cookies.get(STATE_COOKIE)?.value;
  cookies.delete(STATE_COOKIE, { path: '/' });
  const code = url.searchParams.get('code');
  if (!code || !expectedState || url.searchParams.get('state') !== expectedState) {
    return seeOther('/classes/door?problem=signin');
  }

  try {
    const email = await emailFromGoogle(env, url.origin, code);
    const person = await findDoorPerson(env, email);
    if (!person) return seeOther(`/classes/door?problem=not-allowed&email=${encodeURIComponent(email)}`);
    cookies.set(SESSION_COOKIE, await createSession(env, person), sessionCookieOptions(url.protocol === 'https:'));
    return seeOther('/classes/door');
  } catch (error) {
    console.error('door sign-in failed', error);
    return seeOther('/classes/door?problem=signin');
  }
}
