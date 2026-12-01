// Stripe calls this after a payment or refund. Point a Stripe webhook at
// https://nycbalboa.com/api/stripe-webhook with the events:
//   checkout.session.completed, checkout.session.async_payment_succeeded, charge.refunded
// Not behind the preview flag: Stripe has no preview cookie.

import { getEnv } from '../../lib/classes/preview.js';
import { markRefunded, recordStripeRegistration } from '../../lib/classes/registrations.js';
import { verifyWebhook } from '../../lib/stripe.js';

export const prerender = false;

export async function POST({ request, locals }) {
  const env = getEnv(locals);
  const payload = await request.text();

  let event;
  try {
    event = await verifyWebhook(payload, request.headers.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET);
  } catch (error) {
    console.warn('stripe webhook rejected:', error.message);
    return new Response('Invalid signature', { status: 400 });
  }

  try {
    const object = event.data?.object;
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      const result = await recordStripeRegistration(env, object);
      return Response.json({ ok: true, ...result });
    }
    if (event.type === 'charge.refunded' && object?.refunded && object.payment_intent) {
      const updated = await markRefunded(env, object.payment_intent);
      return Response.json({ ok: true, updated });
    }
    return Response.json({ ok: true, ignored: event.type });
  } catch (error) {
    // A 500 makes Stripe retry later, so a sheet outage doesn't lose a registration.
    console.error('stripe webhook failed:', error);
    return new Response('Could not record the event', { status: 500 });
  }
}
