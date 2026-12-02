// Writes registrations and waitlist sign-ups to the classes sheet.

import { appendRow, batchGet, safeCell, updateRange } from '../google-sheets.js';
import { CLASSES_SHEET_ID, ROLES, RATES, TIME_ZONE } from './config.js';
import { serialToParts } from './model.js';

function timestamp(date = new Date()) {
  // "12/1/2026 10:00:00" in New York time; the sheet reads it as a date-time.
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: TIME_ZONE,
      year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value])
  );
  return `${parts.month}/${parts.day}/${parts.year} ${Number(parts.hour) % 24}:${parts.minute}:${parts.second}`;
}

const monthCell = (key) => {
  const [year, month] = key.split('-').map(Number);
  return `${month}/1/${year}`;
};

async function findPaymentRow(env, paymentId) {
  const [rows] = await batchGet(env, CLASSES_SHEET_ID, ['Registrations!J2:J']);
  const index = rows.findIndex((row) => String(row[0] ?? '') === paymentId);
  return index === -1 ? null : index + 2; // sheet row number
}

// Records a paid Stripe Checkout Session once. Called from both the webhook and
// the thank-you page; the payment ID check keeps it from being added twice.
export async function recordStripeRegistration(env, session) {
  if (session.payment_status !== 'paid') return { recorded: false, reason: 'unpaid' };

  const meta = session.metadata || {};
  if (!/^\d{4}-\d{2}$/.test(meta.month || '') || !ROLES.includes(meta.role) || !RATES.includes(meta.rate)) {
    return { recorded: false, reason: 'not-a-class-registration' };
  }

  const paymentId = String(session.payment_intent || session.id);
  if (await findPaymentRow(env, paymentId)) return { recorded: false, reason: 'already-recorded' };

  const name =
    session.custom_fields?.find((field) => field.key === 'full_name')?.text?.value || session.customer_details?.name || '';

  await appendRow(env, CLASSES_SHEET_ID, 'Registrations!A:M', [
    timestamp(),
    monthCell(meta.month),
    meta.role,
    meta.rate,
    meta.pricing === 'door' ? 'Door' : 'Advance',
    'Stripe',
    (session.amount_total ?? 0) / 100,
    safeCell(name),
    safeCell(session.customer_details?.email || ''),
    paymentId,
    session.livemode ? 'live' : 'test',
    'Paid',
    meta.rate === 'Benefactor' && meta.per_class ? `Benefactor: $${meta.per_class} a class` : '',
  ]);
  return { recorded: true };
}

// A full refund frees the spot: the counts only include rows marked Paid.
export async function markRefunded(env, paymentId) {
  const row = await findPaymentRow(env, String(paymentId));
  if (!row) return false;
  await updateRange(env, CLASSES_SHEET_ID, `Registrations!L${row}`, [['Refunded']]);
  return true;
}

export async function addToWaitlist(env, { monthKey, role, name, email, mode }) {
  await appendRow(env, CLASSES_SHEET_ID, 'Waitlist!A:H', [
    timestamp(),
    monthCell(monthKey),
    role,
    safeCell(name),
    safeCell(email),
    mode,
    false,
    '',
  ]);
}

export const DOOR_METHODS = ['Cash', 'Venmo', 'Card', 'Other'];

// A sign-up taken at the door (cash, Venmo, …), added by an organizer.
export async function addDoorRegistration(env, { monthKey, role, rate, method, amount, name, email, notes, mode, addedBy }) {
  await appendRow(env, CLASSES_SHEET_ID, 'Registrations!A:M', [
    timestamp(),
    monthCell(monthKey),
    role,
    rate,
    'Door',
    method,
    amount,
    safeCell(name),
    safeCell(email),
    '',
    mode,
    'Paid',
    safeCell(`Added at the door by ${addedBy || 'an organizer'}.${notes ? ` ${notes}` : ''}`),
  ]);
}

// Every registration for a month (online and door), in sheet order, for the
// current Stripe mode. Sheet columns: [timestamp, month, role, rate, paid,
// method, amount, name, email, payment ID, mode, status, notes].
export async function monthRegistrations(env, monthKey, mode) {
  const [rows] = await batchGet(env, CLASSES_SHEET_ID, ['Registrations!A2:M']);
  const inMonth = (serial) => {
    if (typeof serial !== 'number') return false;
    const { year, month } = serialToParts(serial);
    return `${year}-${String(month).padStart(2, '0')}` === monthKey;
  };
  return rows
    .filter((row) => inMonth(row[1]) && String(row[10] ?? '').toLowerCase() === mode)
    .map((row) => ({
      role: String(row[2] ?? ''),
      rate: String(row[3] ?? ''),
      paidAt: String(row[4] ?? ''), // Advance or Door
      method: String(row[5] ?? ''),
      amount: row[6],
      name: String(row[7] ?? '').trim(),
      email: String(row[8] ?? '').trim(),
      status: String(row[11] ?? ''),
      notes: String(row[12] ?? ''),
    }));
}

// Door sign-ups already entered for a month, newest first, so organizers can
// spot a double entry.
export async function doorRegistrations(env, monthKey, mode) {
  const all = await monthRegistrations(env, monthKey, mode);
  return all.filter((r) => r.paidAt === 'Door' && r.status === 'Paid').reverse();
}
