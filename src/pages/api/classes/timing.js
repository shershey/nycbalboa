// Temporary: the thanks page sends how long the trip back from Stripe took,
// and this adds a row to the "Timing" tab of the classes sheet, to find what
// makes students wait after paying. Remove once that's solved.

import { CLASSES_SHEET_ID } from '../../../lib/classes/config.js';
import { getEnv } from '../../../lib/classes/preview.js';
import { inBackground } from '../../../lib/classes/welcome-email.js';
import { appendRow } from '../../../lib/google-sheets.js';
import { retrieveCheckoutSession, stripeRequest } from '../../../lib/stripe.js';

export const prerender = false;

const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : '');
const iso = (ms) => (Number.isFinite(Number(ms)) && Number(ms) > 0 ? new Date(Number(ms)).toISOString() : '');

export async function POST({ request, locals }) {
  let data;
  try {
    data = JSON.parse(await request.text());
  } catch {
    return new Response(null, { status: 400 });
  }
  const sessionId = String(data?.sessionId || '');
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return new Response(null, { status: 400 });
  const env = getEnv(locals);

  inBackground(
    locals,
    (async () => {
      // Only real, paid sessions get a row, so this can't be used to fill the sheet.
      const session = await retrieveCheckoutSession(env, sessionId);
      if (session?.payment_status !== 'paid') return;
      const query = new URLSearchParams({ payment_intent: String(session.payment_intent) });
      const charge = (await stripeRequest(env, 'GET', `/charges?${query}`))?.data?.[0];
      const paidAt = charge?.created ? charge.created * 1000 : null;
      await appendRow(env, CLASSES_SHEET_ID, 'Timing!A:N', [
        new Date().toISOString(),
        sessionId.slice(0, 24),
        session.livemode ? 'live' : 'test',
        iso(paidAt), // when Stripe charged the card
        iso(data.navStartAt), // when the browser started leaving Stripe
        iso(data.hitAt), // when our server got the request
        paidAt && data.navStartAt ? num((data.navStartAt - paidAt) / 1000) : '', // seconds from charge to leaving Stripe
        num(data.stripeMs),
        num(data.scheduleMs),
        num(data.serverMs),
        num(data.firstByteMs),
        num(data.responseEndMs),
        num(data.domReadyMs),
        num(data.loadMs),
      ]);
    })().catch((error) => console.error('timing: could not record', error))
  );
  return new Response(null, { status: 204 });
}
