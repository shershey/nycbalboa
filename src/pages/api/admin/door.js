// POST from the organizer door page: adds a cash/Venmo/other sign-up (the whole
// series, the Balboa 1 + 2 bundle, or a drop-in for one class) to the Registrations tab. Series sign-ups
// count toward Lead/Follow; drop-ins don't.

import { RATES, ROLES, WAIVER_VERSION } from '../../../lib/classes/config.js';
import { getDoorPerson } from '../../../lib/classes/door-auth.js';
import { doorSeries, loadClasses } from '../../../lib/classes/model.js';
import { classesEnabled, getEnv } from '../../../lib/classes/preview.js';
import { addDoorRegistration, DOOR_METHODS } from '../../../lib/classes/registrations.js';
import { stripeMode } from '../../../lib/stripe.js';
import { afterRegistration } from '../../../lib/classes/mailing-list.js';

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
  const seriesKey = field('series');
  const type = ['Drop-in', 'Bundle'].includes(field('type')) ? field('type') : 'Series';
  const role = field('role');
  const rate = field('rate');
  const method = field('method');
  const name = field('name');
  const amount = Number(field('amount').replace(/^\$/, ''));
  const back = (query) => seeOther(`/admin/desk?series=${encodeURIComponent(seriesKey)}&${query}#walkin`);

  if (!name) return back('problem=name');
  if (!ROLES.includes(role) || !RATES.includes(rate) || !DOOR_METHODS.includes(method)) return back('problem=choose');
  if (!Number.isFinite(amount) || amount < 0 || amount > 10000) return back('problem=amount');
  if (field('waiver') !== '1') return back('problem=waiver');

  try {
    const classes = await loadClasses(env);
    const series = doorSeries(classes).find((s) => s.key === seriesKey);
    if (!series) return back('problem=series');
    const partnerKey = type === 'Bundle' ? series.bundle?.partnerKey : null;
    if (type === 'Bundle' && !partnerKey) return back('problem=series');
    const added = await addDoorRegistration(env, {
      seriesKey,
      partnerKey,
      type,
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
      waiverVersion: WAIVER_VERSION,
      announcements: field('announcements') === 'yes',
      mode: stripeMode(env),
    });
    // A welcome email for a series or bundle sign-up that gave an email (not
    // drop-ins: the email is about the whole series), and the email list if asked.
    if (field('email')) {
      afterRegistration(locals, env, {
        email: field('email'),
        name,
        role,
        rate,
        seriesKeys: added.seriesKeys,
        rows: added.rows,
        online: false,
        idempotencyKey: `welcome-door-${added.rows.join('-') || Date.now()}`,
        skipWelcome: type === 'Drop-in',
        announcements: field('announcements') === 'yes',
      });
    }
  } catch (error) {
    console.error('door sign-up: could not write to the sheet', error);
    return back('problem=unavailable');
  }
  return seeOther(`/admin/desk?series=${encodeURIComponent(seriesKey)}&added=${encodeURIComponent(name)}`);
}
