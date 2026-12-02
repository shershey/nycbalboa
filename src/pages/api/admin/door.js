// POST from the organizer door page: adds a cash/Venmo/other sign-up to the
// Registrations tab so the Lead/Follow counts include it.

import { RATES, ROLES } from '../../../lib/classes/config.js';
import { getDoorPerson } from '../../../lib/classes/door-auth.js';
import { doorMonths, loadClasses } from '../../../lib/classes/model.js';
import { classesEnabled, getEnv } from '../../../lib/classes/preview.js';
import { addDoorRegistration, DOOR_METHODS } from '../../../lib/classes/registrations.js';
import { stripeMode } from '../../../lib/stripe.js';

export const prerender = false;

const seeOther = (location) => new Response(null, { status: 303, headers: { Location: location } });

export async function POST(context) {
  const { request, locals, cookies } = context;
  if (!classesEnabled(context)) return new Response('Not found', { status: 404 });
  const env = getEnv(locals);
  let person;
  try {
    person = await getDoorPerson(cookies, env);
  } catch (error) {
    console.error('door sign-up: could not check access', error);
  }
  if (!person) return seeOther('/admin');

  const form = await request.formData();
  const field = (name) => String(form.get(name) || '').trim();
  const monthKey = field('month');
  const role = field('role');
  const rate = field('rate');
  const method = field('method');
  const name = field('name');
  const amount = Number(field('amount').replace(/^\$/, ''));
  const back = (query) => seeOther(`/admin/desk?month=${encodeURIComponent(monthKey)}&${query}#walkin`);

  if (!name) return back('problem=name');
  if (!ROLES.includes(role) || !RATES.includes(rate) || !DOOR_METHODS.includes(method)) return back('problem=choose');
  if (!Number.isFinite(amount) || amount < 0 || amount > 10000) return back('problem=amount');

  try {
    const classes = await loadClasses(env);
    if (!doorMonths(classes).some((m) => m.key === monthKey)) return back('problem=month');
    await addDoorRegistration(env, {
      monthKey,
      role,
      rate,
      method,
      amount: Math.round(amount * 100) / 100,
      name,
      email: field('email'),
      notes: field('notes'),
      addedBy: person.name,
      checkIn: field('checkin') === '1',
      receivesMoney: Boolean(person.receivesMoney),
      mode: stripeMode(env),
    });
  } catch (error) {
    console.error('door sign-up: could not write to the sheet', error);
    return back('problem=unavailable');
  }
  return seeOther(`/admin/desk?month=${encodeURIComponent(monthKey)}&added=${encodeURIComponent(name)}`);
}
