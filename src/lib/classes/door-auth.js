// Who may use the organizer door page (/classes/door): anyone signed in (see
// src/lib/auth.js) whose email is on the classes sheet's "Door access" tab.
// The tab is re-checked on every request, so deleting a row removes access.

import { getSignedInEmail, normalizeEmail } from '../auth.js';
import { batchGet } from '../google-sheets.js';
import { CLASSES_SHEET_ID } from './config.js';

// Rows of the "Door access" tab: [Google email, Name, Notes].
export function parseAllowList(rows) {
  const people = new Map();
  for (const row of rows) {
    const email = normalizeEmail(row[0]);
    if (email.includes('@')) people.set(email, String(row[1] || '').trim());
  }
  return people;
}

export async function findDoorPerson(env, email) {
  const [rows] = await batchGet(env, CLASSES_SHEET_ID, ["'Door access'!A2:C"]);
  const people = parseAllowList(rows);
  const key = normalizeEmail(email);
  return people.has(key) ? { email: key, name: people.get(key) || key } : null;
}

// { email, person } where person is null if they're signed in but not on the list.
export async function getDoorAccess(cookies, env) {
  const email = await getSignedInEmail(cookies, env);
  if (!email) return { email: null, person: null };
  return { email, person: await findDoorPerson(env, email) };
}

export async function getDoorPerson(cookies, env) {
  return (await getDoorAccess(cookies, env)).person;
}
