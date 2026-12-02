// Organizer-only door page (/classes/door). Organizers enter the door code once;
// the browser then keeps a cookie holding a hash of the code (never the code
// itself). Changing CLASSES_DOOR_CODE in Cloudflare signs everyone out.

export const DOOR_COOKIE = 'nycb_door';
const THIRTY_DAYS = 60 * 60 * 24 * 30;

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function doorCodeConfigured(env) {
  return Boolean(String(env.CLASSES_DOOR_CODE || '').trim());
}

function doorToken(code) {
  return sha256Hex(`nycbalboa-door:${String(code).trim()}`);
}

function sameString(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function isDoorSignedIn(cookies, env) {
  if (!doorCodeConfigured(env)) return false;
  const value = cookies.get(DOOR_COOKIE)?.value || '';
  return sameString(value, await doorToken(env.CLASSES_DOOR_CODE));
}

// Returns true and sets the cookie when the code matches.
export async function signInToDoor(cookies, env, code, secure) {
  if (!doorCodeConfigured(env)) return false;
  const [given, expected] = await Promise.all([doorToken(code), doorToken(env.CLASSES_DOOR_CODE)]);
  if (!sameString(given, expected)) return false;
  cookies.set(DOOR_COOKIE, expected, { path: '/', maxAge: THIRTY_DAYS, sameSite: 'strict', httpOnly: true, secure });
  return true;
}

export function signOutOfDoor(cookies) {
  cookies.delete(DOOR_COOKIE, { path: '/' });
}
