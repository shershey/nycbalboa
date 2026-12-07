// POST from the door desk: marks someone as checked in for the series.

import { getDoorPerson } from '../../../lib/classes/door-auth.js';
import { classesEnabled, getEnv } from '../../../lib/classes/preview.js';
import { checkInRegistration } from '../../../lib/classes/registrations.js';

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
    console.error('check-in: could not check access', error);
  }
  if (!person) return seeOther('/admin');

  const form = await request.formData();
  const seriesKey = String(form.get('series') || '');
  const name = String(form.get('name') || '').trim();
  const ts = String(form.get('ts') || '');
  const back = (query) => seeOther(`/admin/desk?series=${encodeURIComponent(seriesKey)}&${query}`);

  try {
    const result = await checkInRegistration(env, {
      row: Number(form.get('row')),
      seriesKey,
      timestampSerial: ts === '' ? undefined : Number(ts),
      name,
      by: person.name,
    });
    if (!result.ok) return back('problem=changed');
  } catch (error) {
    console.error('check-in: could not write to the sheet', error);
    return back('problem=unavailable');
  }
  return back(`checked=${encodeURIComponent(name)}`);
}
