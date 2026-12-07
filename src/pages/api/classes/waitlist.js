// POST from the waitlist form shown when a role is full.

import { ROLES } from '../../../lib/classes/config.js';
import { classesEnabled, getEnv } from '../../../lib/classes/preview.js';
import { addToWaitlist, SERIES_KEY } from '../../../lib/classes/registrations.js';
import { stripeMode } from '../../../lib/stripe.js';

export const prerender = false;

const seeOther = (location) => new Response(null, { status: 303, headers: { Location: location } });

export async function POST(context) {
  const { request, locals } = context;
  if (!classesEnabled(context)) return new Response('Not found', { status: 404 });

  const form = await request.formData();
  const seriesKey = String(form.get('series') || '');
  const role = String(form.get('role') || '');
  const name = String(form.get('name') || '').trim();
  const email = String(form.get('email') || '').trim();
  const back = (result) => seeOther(`/classes?series=${encodeURIComponent(seriesKey)}&${result}#register`);

  if (!SERIES_KEY.test(seriesKey) || !ROLES.includes(role) || !name || !/^\S+@\S+\.\S+$/.test(email)) {
    return back('problem=waitlist-form');
  }

  const env = getEnv(locals);
  try {
    await addToWaitlist(env, { seriesKey, role, name, email, mode: stripeMode(env) });
  } catch (error) {
    console.error('classes waitlist: could not write to the sheet', error);
    return back('problem=unavailable');
  }
  return back(`waitlisted=${role.toLowerCase()}`);
}
