// POST from the /classes registration form → a Stripe Checkout page.
// The price is always worked out here from the sheet, never taken from the form.

import { RATES, ROLES } from '../../../lib/classes/config.js';
import { loadClasses, parseBenefactorAmount } from '../../../lib/classes/model.js';
import { classesEnabled, getEnv } from '../../../lib/classes/preview.js';
import { createCheckoutSession, StripeNotConfiguredError } from '../../../lib/stripe.js';

export const prerender = false;

const seeOther = (location) => new Response(null, { status: 303, headers: { Location: location } });

export async function POST(context) {
  const { request, locals } = context;
  if (!classesEnabled(context)) return new Response('Not found', { status: 404 });

  const form = await request.formData();
  const monthKey = String(form.get('month') || '');
  const role = String(form.get('role') || '');
  const rate = String(form.get('rate') || '');
  const back = (problem) => seeOther(`/classes?month=${encodeURIComponent(monthKey)}&problem=${problem}#register`);

  if (!ROLES.includes(role) || !RATES.includes(rate)) return back('choose');

  const env = getEnv(locals);
  let month;
  try {
    const classes = await loadClasses(env);
    month = classes.openMonths.find((m) => m.key === monthKey);
  } catch (error) {
    console.error('classes checkout: could not read the sheet', error);
    return back('unavailable');
  }
  if (!month) return back('closed');
  if (month.spotsLeft[role] <= 0) return back(`full-${role.toLowerCase()}`);

  // Benefactors choose their own amount per class within the sheet's range.
  let perClass = month.weeklyRates[rate];
  if (rate === 'Benefactor') {
    perClass = parseBenefactorAmount(form.get('benefactor_amount'), month.benefactor);
    if (perClass === null) return back('benefactor-amount');
  }
  const total = perClass * month.weeks.length;

  const origin = new URL(request.url).origin;
  const description = `Beginner ${month.className} · ${month.label} · ${role}`;
  const metadata = {
    month: month.key,
    role,
    rate,
    per_class: perClass,
    pricing: month.pricing,
    weeks: month.weeks.length,
    class: month.className,
  };

  try {
    const session = await createCheckoutSession(env, {
      mode: 'payment',
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'usd',
            unit_amount: Math.round(total * 100),
            product_data: {
              name: description,
              description: `${month.weeks.length} Wednesdays · ${rate} rate, $${perClass} a class${month.pricing === 'door' ? ' (door)' : ''}`,
            },
          },
        },
      ],
      custom_fields: [{ key: 'full_name', label: { type: 'custom', custom: 'Full name' }, type: 'text' }],
      metadata,
      payment_intent_data: { description, metadata },
      success_url: `${origin}/classes/thanks?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/classes?month=${month.key}&problem=canceled#register`,
    });
    return seeOther(session.url);
  } catch (error) {
    if (error instanceof StripeNotConfiguredError) return back('stripe-not-set-up');
    console.error('classes checkout: Stripe error', error);
    return back('payment');
  }
}
