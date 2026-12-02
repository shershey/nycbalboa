// POST from /admin/cash: whoever receives money marks an organizer's cash as
// handed over. Only people with "Receives money" ticked on the Door access tab.

import { getDoorPerson } from '../../../lib/classes/door-auth.js';
import { classesEnabled, getEnv } from '../../../lib/classes/preview.js';
import { markHandedOver } from '../../../lib/classes/registrations.js';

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
    console.error('cash: could not check access', error);
  }
  if (!person) return seeOther('/admin');
  if (!person.receivesMoney) return seeOther('/admin/cash?problem=not-receiver');

  const form = await request.formData();
  const collector = String(form.get('collector') || '');
  let items = [];
  try {
    items = JSON.parse(String(form.get('items') || '[]'))
      .map((item) => ({ row: Number(item.row), timestampSerial: item.ts === '' ? undefined : Number(item.ts), name: String(item.name ?? '') }))
      .filter((item) => Number.isInteger(item.row) && item.row >= 2);
  } catch {
    items = [];
  }
  if (items.length === 0) return seeOther('/admin/cash?problem=nothing');

  try {
    const { updated, skipped } = await markHandedOver(env, { items, by: person.name });
    return seeOther(`/admin/cash?received=${encodeURIComponent(collector)}&count=${updated}${skipped ? `&skipped=${skipped}` : ''}`);
  } catch (error) {
    console.error('cash: could not write to the sheet', error);
    return seeOther('/admin/cash?problem=unavailable');
  }
}
