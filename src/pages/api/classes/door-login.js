// POST the door code from /classes/door; sets the organizer cookie.

import { signInToDoor } from '../../../lib/classes/door-auth.js';
import { classesEnabled, getEnv } from '../../../lib/classes/preview.js';

export const prerender = false;

const seeOther = (location) => new Response(null, { status: 303, headers: { Location: location } });

export async function POST(context) {
  const { request, locals, cookies } = context;
  if (!classesEnabled(context)) return new Response('Not found', { status: 404 });

  const form = await request.formData();
  const secure = new URL(request.url).protocol === 'https:';
  const ok = await signInToDoor(cookies, getEnv(locals), String(form.get('code') || ''), secure);
  return seeOther(ok ? '/classes/door' : '/classes/door?problem=code');
}
