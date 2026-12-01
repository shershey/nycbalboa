import { CLASSES_PUBLIC, PREVIEW_COOKIE, PREVIEW_VALUE } from './config.js';

const THIRTY_DAYS = 60 * 60 * 24 * 30;

// Works with an Astro page (Astro) or endpoint context: both have url + cookies.
// ?preview=classes turns the preview on and remembers it; ?preview=off forgets it.
export function classesEnabled({ url, cookies }) {
  if (CLASSES_PUBLIC) return true;

  const param = url.searchParams.get('preview');
  if (param === PREVIEW_VALUE) {
    cookies.set(PREVIEW_COOKIE, PREVIEW_VALUE, { path: '/', maxAge: THIRTY_DAYS, sameSite: 'lax' });
    return true;
  }
  if (param === 'off') {
    cookies.delete(PREVIEW_COOKIE, { path: '/' });
    return false;
  }
  return cookies.get(PREVIEW_COOKIE)?.value === PREVIEW_VALUE;
}

// Server secrets: Cloudflare bindings in production, .dev.vars during `npm run dev`.
export function getEnv(locals) {
  return locals?.runtime?.env ?? {};
}
