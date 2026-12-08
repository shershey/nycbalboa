// POST from the roster: fills in Stripe's fee and the net amount (Registrations
// columns R and S) for online payments that don't have them yet. Organizers only.

import { getDoorPerson } from '../../../lib/classes/door-auth.js';
import { classesEnabled, getEnv } from '../../../lib/classes/preview.js';
import { fillMissingFees, SERIES_KEY } from '../../../lib/classes/registrations.js';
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
    console.error('fees: could not check access', error);
  }
  if (!person) return seeOther('/admin');

  const form = await request.formData();
  const seriesKey = String(form.get('series') || '');
  const back = (query) =>
    seeOther(`/admin/roster?${SERIES_KEY.test(seriesKey) ? `series=${seriesKey}&` : ''}${query}`);

  try {
    const { filled, missing, error } = await fillMissingFees(env, stripeMode(env));
    const why = error ? `&feesWhy=${encodeURIComponent(error.slice(0, 300))}` : '';
    return back(`fees=${filled}&feesMissing=${missing}${why}`);
  } catch (error) {
    console.error('fees: could not fill in fees', error);
    return back(`fees=error&feesWhy=${encodeURIComponent(String(error?.message || error).slice(0, 300))}`);
  }
}
