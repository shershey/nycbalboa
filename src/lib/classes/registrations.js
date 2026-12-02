// Writes registrations and waitlist sign-ups to the classes sheet.

import { appendRow, batchGet, batchUpdate, safeCell, updateRange } from '../google-sheets.js';
import { CLASSES_SHEET_ID, ROLES, RATES, TIME_ZONE } from './config.js';
import { forgetCachedSheet, serialToParts } from './model.js';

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
  forgetCachedSheet();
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
  forgetCachedSheet();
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
// Cash (and "Other") taken at the door has to reach whoever receives the money.
// Venmo and card payments go straight to them, so they never need handing over.
export const HAND_OVER_METHODS = ['Cash', 'Other'];

export async function addDoorRegistration(env, { monthKey, role, rate, method, amount, name, email, notes, mode, addedBy, checkIn = false, receivesMoney = false }) {
  forgetCachedSheet();
  const today = timestamp().split(' ')[0];
  const handedOver = !HAND_OVER_METHODS.includes(method)
    ? `Not needed (${method})`
    : receivesMoney
      ? `${today}, received by ${addedBy}`
      : '';
  await appendRow(env, CLASSES_SHEET_ID, 'Registrations!A:P', [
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
    checkIn ? checkInStamp(addedBy) : '',
    safeCell(addedBy || ''),
    safeCell(handedOver),
  ]);
}

// Who collected a door payment: the "Collected by" column, or for rows added
// before that column existed, the "Added at the door by …" note.
function collectorOf(row) {
  const collected = String(row[14] ?? '').trim();
  if (collected) return collected;
  return String(row[12] ?? '').match(/Added at the door by (.+?)\./)?.[1] ?? 'Unknown';
}

// Cash still to be handed over (grouped by who collected it), plus recent hand-overs.
export async function cashLedger(env, mode) {
  const [rows] = await batchGet(env, CLASSES_SHEET_ID, ['Registrations!A2:P']);
  const entries = rows
    .map((row, index) => ({ row, rowNumber: index + 2 }))
    .filter(({ row }) =>
      row[4] === 'Door' &&
      row[11] === 'Paid' &&
      String(row[10] ?? '').toLowerCase() === mode &&
      HAND_OVER_METHODS.includes(String(row[5] ?? ''))
    )
    .map(({ row, rowNumber }) => ({
      rowNumber,
      timestampSerial: row[0],
      monthKey: typeof row[1] === 'number' ? monthKeyOf(row[1]) : '',
      name: String(row[7] ?? '').trim(),
      method: String(row[5] ?? ''),
      amount: typeof row[6] === 'number' ? row[6] : Number(row[6]) || 0,
      collectedBy: collectorOf(row),
      handedOver: String(row[15] ?? '').trim(),
    }));
  return {
    outstanding: entries.filter((e) => !e.handedOver),
    handedOver: entries.filter((e) => e.handedOver).reverse(),
  };
}

// Marks cash as received. Each item names a row the page showed; the row must
// still be the same person and not yet handed over, or it's skipped.
export async function markHandedOver(env, { items, by }) {
  const [rows] = await batchGet(env, CLASSES_SHEET_ID, ['Registrations!A2:P']);
  const stamp = safeCell(`${timestamp().split(' ')[0]}, received by ${by}`);
  const data = [];
  for (const item of items) {
    const row = rows[item.row - 2];
    if (!row) continue;
    const samePerson = row[0] === item.timestampSerial && String(row[7] ?? '').trim() === item.name;
    const open = HAND_OVER_METHODS.includes(String(row[5] ?? '')) && !String(row[15] ?? '').trim();
    if (samePerson && open) data.push({ range: `Registrations!P${item.row}`, values: [[stamp]] });
  }
  if (data.length > 0) await batchUpdate(env, CLASSES_SHEET_ID, data);
  return { updated: data.length, skipped: items.length - data.length };
}

// "12/2/2026 by Natasha": when someone first showed up to the series, and who
// checked them in. (One mark per series, not per class.)
function checkInStamp(by) {
  const [date] = timestamp().split(' ');
  return safeCell(`${date} by ${by || 'an organizer'}`);
}

// Marks one registration as checked in. The row number comes from the page, so
// the row is re-read and must still be the same person (same month, timestamp
// and name) before anything is written, in case the sheet was edited meanwhile.
export async function checkInRegistration(env, { row, monthKey, timestampSerial, name, by }) {
  if (!Number.isInteger(row) || row < 2) return { ok: false, reason: 'missing' };
  const [rows] = await batchGet(env, CLASSES_SHEET_ID, [`Registrations!A${row}:N${row}`]);
  const current = rows[0] || [];
  const sameMonth = typeof current[1] === 'number' && monthKeyOf(current[1]) === monthKey;
  const samePerson = current[0] === timestampSerial && String(current[7] ?? '').trim() === name;
  if (!sameMonth || !samePerson) return { ok: false, reason: 'changed' };
  if (current[11] !== 'Paid') return { ok: false, reason: 'not-paid' };
  if (String(current[13] ?? '').trim()) return { ok: true, already: true };
  await updateRange(env, CLASSES_SHEET_ID, `Registrations!N${row}`, [[checkInStamp(by)]]);
  return { ok: true };
}

function monthKeyOf(serial) {
  const { year, month } = serialToParts(serial);
  return `${year}-${String(month).padStart(2, '0')}`;
}

// Every registration for a month (online and door), in sheet order, for the
// current Stripe mode. Sheet columns: [timestamp, month, role, rate, paid,
// method, amount, name, email, payment ID, mode, status, notes].
export async function monthRegistrations(env, monthKey, mode) {
  const [rows] = await batchGet(env, CLASSES_SHEET_ID, ['Registrations!A2:N']);
  const inMonth = (serial) => typeof serial === 'number' && monthKeyOf(serial) === monthKey;
  return rows
    .map((row, index) => ({ row, rowNumber: index + 2 }))
    .filter(({ row }) => inMonth(row[1]) && String(row[10] ?? '').toLowerCase() === mode)
    .map(({ row, rowNumber }) => ({
      rowNumber,
      timestampSerial: row[0],
      role: String(row[2] ?? ''),
      rate: String(row[3] ?? ''),
      paidAt: String(row[4] ?? ''), // Advance or Door
      method: String(row[5] ?? ''),
      amount: row[6],
      name: String(row[7] ?? '').trim(),
      email: String(row[8] ?? '').trim(),
      status: String(row[11] ?? ''),
      notes: String(row[12] ?? ''),
      checkedIn: String(row[13] ?? '').trim(),
    }));
}

// Door sign-ups already entered for a month, newest first, so organizers can
// spot a double entry.
export async function doorRegistrations(env, monthKey, mode) {
  const all = await monthRegistrations(env, monthKey, mode);
  return all.filter((r) => r.paidAt === 'Door' && r.status === 'Paid').reverse();
}
