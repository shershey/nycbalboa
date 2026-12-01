// POST from the waitlist form shown when a role is full.

import { ROLES } from '../../../lib/classes/config.js';
import { classesEnabled, getEnv } from '../../../lib/classes/preview.js';
import { addToWaitlist } from '../../../lib/classes/registrations.js';
import { stripeMode } from '../../../lib/stripe.js';

export const prerender = false;

const seeOther = (location) => new Response(null, { status: 303, headers: { Location: location } });

export async function POST(context) {
  const { request, locals } = context;
  if (!classesEnabled(context)) return new Response('Not found', { status: 404 });

  const form = await request.formData();
  const monthKey = String(form.get('month') || '');
  const role = String(form.get('role') || '');
  const name = String(form.get('name') || '').trim();
  const email = String(form.get('email') || '').trim();
  const back = (result) => seeOther(`/classes?month=${encodeURIComponent(monthKey)}&${result}#register`);

  if (!/^\d{4}-\d{2}$/.test(monthKey) || !ROLES.includes(role) || !name || !/^\S+@\S+\.\S+$/.test(email)) {
    return back('problem=waitlist-form');
  }

  const env = getEnv(locals);
  try {
    await addToWaitlist(env, { monthKey, role, name, email, mode: stripeMode(env) });
  } catch (error) {
    console.error('classes waitlist: could not write to the sheet', error);
    return back('problem=unavailable');
  }
  return back(`waitlisted=${role.toLowerCase()}`);
}
