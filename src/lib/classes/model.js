// Turns the "NYC Balboa Beginner Classes" sheet into the class schedule the site
// shows: which month is open, who teaches each week, prices, and spots left.
// buildClasses() is pure (easy to test); loadClasses() reads the sheet.

import { batchGet } from '../google-sheets.js';
import { stripeMode } from '../stripe.js';
import { CLASSES_SHEET_ID, RATES, ROLES, TIME_ZONE } from './config.js';

const SHEETS_EPOCH = Date.UTC(1899, 11, 30);
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const SHEET_RANGES = ['Settings!A2:C', 'Months!A2:F', 'Weeks!A2:G', 'Teachers!A2:D', 'Registrations!A2:L'];

// ── dates ───────────────────────────────────────────────────────────────────

// Sheets stores dates as days since 1899-12-30 (time of day as the fraction).
export function serialToParts(serial) {
  const d = new Date(SHEETS_EPOCH + Math.round(serial * 1440) * 60_000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

function offsetMs(date, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value])
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

// A wall-clock time in New York → the real instant.
export function zonedTime({ year, month, day, hour = 0, minute = 0 }, timeZone = TIME_ZONE) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const first = guess - offsetMs(new Date(guess), timeZone);
  return new Date(guess - offsetMs(new Date(first), timeZone));
}

export function formatDate(date, options) {
  return new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, ...options }).format(date);
}

export const shortDay = (date) => formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' });
export const longDay = (date) => formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' });
export const clockTime = (date) =>
  formatDate(date, { hour: 'numeric', minute: '2-digit' }).replace(':00', '').replace(' ', '').toLowerCase();

// Neither role gets top billing: each teaching pair is shown in a random order,
// chosen fresh per page load and kept the same everywhere that pair appears.
// Call once per request; the returned function orders one week's teachers.
export function pairOrderer(random = Math.random) {
  const orders = new Map(); // "Jen|Shawn" → ['Shawn', 'Jen']
  return (teachers) => {
    if (teachers.length < 2) return teachers;
    const names = teachers.map((t) => t.name);
    const key = [...names].sort().join('|');
    if (!orders.has(key)) {
      const shuffled = [...names];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      orders.set(key, shuffled);
    }
    const order = orders.get(key);
    return [...teachers].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  };
}

// Whole-dollar benefactor amount per class, or null if it's missing or out of
// range. max: null means no maximum.
export function parseBenefactorAmount(value, { min, max }) {
  const amount = Number(String(value ?? '').trim().replace(/^\$/, ''));
  return Number.isInteger(amount) && amount >= min && (max === null || amount <= max) ? amount : null;
}

export const money = (amount) => `$${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;

// "7–8pm", or "11am–12:30pm" when the halves of the day differ.
export function timeRange(start, end) {
  const a = clockTime(start);
  const b = clockTime(end);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -2)}–${b}` : `${a}–${b}`;
}

const pad = (n) => String(n).padStart(2, '0');
const monthKey = ({ year, month }) => `${year}-${pad(month)}`;
const isoDate = ({ year, month, day }) => `${year}-${pad(month)}-${pad(day)}`;

// "7:00 PM" (text) or 0.7916 (a time-formatted cell) → { hour, minute }
export function parseTime(value, fallback) {
  if (typeof value === 'number') {
    const minutes = Math.round((value % 1) * 1440);
    return { hour: Math.floor(minutes / 60), minute: minutes % 60 };
  }
  const match = String(value ?? '').match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!match) return fallback;
  let hour = Number(match[1]);
  const period = match[3]?.toLowerCase();
  if (period === 'pm' && hour < 12) hour += 12;
  if (period === 'am' && hour === 12) hour = 0;
  return { hour, minute: Number(match[2] || 0) };
}

// ── sheet tabs ──────────────────────────────────────────────────────────────

const toNumber = (value, fallback) => (value === '' || value === undefined || value === null || isNaN(Number(value)) ? fallback : Number(value));
const text = (value) => String(value ?? '').trim();

export function parseSettings(rows) {
  const byKey = Object.fromEntries(rows.filter((row) => text(row[2])).map((row) => [text(row[2]), row[1]]));
  const rate = (key, fallback) => toNumber(byKey[key], fallback);
  return {
    rates: {
      advance: {
        Student: rate('rate_student_advance', 10),
        Regular: rate('rate_regular_advance', 15),
        Benefactor: rate('rate_benefactor_advance', 30),
      },
      door: {
        Student: rate('rate_student_door', 12),
        Regular: rate('rate_regular_door', 18),
        Benefactor: rate('rate_benefactor_door', 30),
      },
    },
    // Benefactors pick their own amount per class within these ranges.
    // A blank maximum means no maximum (null).
    benefactorRange: {
      advance: { min: rate('benefactor_min_advance', 21), max: rate('benefactor_max_advance', null) },
      door: { min: rate('benefactor_min_door', 21), max: rate('benefactor_max_door', null) },
    },
    defaultCap: rate('default_cap', 12),
    classStart: parseTime(byKey.class_start, { hour: 19, minute: 0 }),
    classEnd: parseTime(byKey.class_end, { hour: 20, minute: 0 }),
    advanceCutoffHours: rate('advance_cutoff_hours', 1),
    lastRegistrationWeek: Math.max(1, rate('last_registration_week', 2)),
    venue: text(byKey.venue) || 'Venue to be announced',
  };
}

function parseTeachers(rows) {
  return new Map(
    rows
      .filter((row) => text(row[0]))
      .map((row) => {
        const anchor = text(row[1]);
        return [text(row[0]), { name: text(row[0]), href: anchor ? `/learn#${anchor}` : null }];
      })
  );
}

function countRegistrations(rows, mode) {
  const counts = new Map(); // monthKey → { Lead, Follow }
  for (const row of rows) {
    if (typeof row[1] !== 'number') continue;
    if (text(row[11]) !== 'Paid' || text(row[10]).toLowerCase() !== mode) continue;
    const role = text(row[2]);
    if (!ROLES.includes(role)) continue;
    const key = monthKey(serialToParts(row[1]));
    const entry = counts.get(key) || { Lead: 0, Follow: 0 };
    entry[role] += 1;
    counts.set(key, entry);
  }
  return counts;
}

// ── the schedule ────────────────────────────────────────────────────────────

export function buildClasses([settingsRows, monthRows, weekRows, teacherRows, registrationRows], { now = new Date(), mode = 'test' } = {}) {
  const settings = parseSettings(settingsRows);
  const teachers = parseTeachers(teacherRows);
  const counts = countRegistrations(registrationRows, mode);

  const weeksByMonth = new Map();
  for (const row of weekRows) {
    if (typeof row[0] !== 'number' || row[5] === true) continue; // no date, or cancelled
    const day = serialToParts(row[0]);
    const names = [text(row[3]), text(row[4])].filter(Boolean);
    const week = {
      date: isoDate(day),
      startsAt: zonedTime({ ...day, ...settings.classStart }),
      endsAt: zonedTime({ ...day, ...settings.classEnd }),
      teachers: names.map((name) => teachers.get(name) || { name, href: null }),
    };
    const key = monthKey(day);
    weeksByMonth.set(key, [...(weeksByMonth.get(key) || []), week]);
  }

  const months = monthRows
    .filter((row) => typeof row[0] === 'number' && text(row[2]) !== 'Hidden')
    .map((row) => {
      const parts = serialToParts(row[0]);
      const key = monthKey(parts);
      const weeks = (weeksByMonth.get(key) || []).sort((a, b) => a.startsAt - b.startsAt);
      const status = text(row[2]) || 'Open';
      const caps = { Lead: toNumber(row[3], settings.defaultCap), Follow: toNumber(row[4], settings.defaultCap) };
      const registered = counts.get(key) || { Lead: 0, Follow: 0 };
      const spotsLeft = { Lead: Math.max(0, caps.Lead - registered.Lead), Follow: Math.max(0, caps.Follow - registered.Follow) };

      const firstClass = weeks[0]?.startsAt ?? null;
      const closingWeek = weeks[Math.min(settings.lastRegistrationWeek, weeks.length) - 1];
      const registrationClosesAt = closingWeek?.startsAt ?? null;
      const advanceEndsAt = firstClass ? new Date(firstClass.getTime() - settings.advanceCutoffHours * 3_600_000) : null;
      const pricing = advanceEndsAt && now >= advanceEndsAt ? 'door' : 'advance';
      const weeklyRates = settings.rates[pricing];
      const range = settings.benefactorRange[pricing];
      const max = range.max === null ? null : Math.max(range.min, range.max);
      const benefactor = {
        min: range.min,
        max,
        // The Benefactor rate is where the amount box starts, kept inside the range.
        default: Math.min(Math.max(weeklyRates.Benefactor, range.min), max ?? Infinity),
      };
      const totals = Object.fromEntries(
        RATES.map((rate) => [rate, (rate === 'Benefactor' ? benefactor.default : weeklyRates[rate]) * weeks.length])
      );

      return {
        key,
        name: MONTH_NAMES[parts.month - 1],
        year: parts.year,
        label: `${MONTH_NAMES[parts.month - 1]} ${parts.year}`,
        firstOfMonth: `${parts.month}/1/${parts.year}`,
        className: text(row[1]) || 'Balboa',
        status,
        weeks,
        caps,
        registered,
        spotsLeft,
        firstClass,
        advanceEndsAt,
        registrationClosesAt,
        started: Boolean(firstClass && now >= firstClass),
        isOpen: status === 'Open' && weeks.length > 0 && now < registrationClosesAt,
        pricing,
        weeklyRates,
        totals,
        benefactor,
      };
    })
    .sort((a, b) => a.key.localeCompare(b.key));

  const openMonths = months.filter((month) => month.isOpen);
  return { settings, months, openMonths, featured: openMonths[0] ?? null, mode };
}

// ── sheet cache ─────────────────────────────────────────────────────────────
// Google Sheets allows about 60 reads a minute for our service account, so busy
// public pages (homepage, /classes) share one read per minute instead of reading
// on every visit. Counts can lag by up to a minute; checkout and the organizer
// pages always read fresh. Two layers: this server instance's memory, then
// Cloudflare's cache (shared by instances in the same data center).
const CACHE_SECONDS = 60;
const STALE_IF_ERROR_SECONDS = 600; // if Google is unreachable, reuse a read up to 10 minutes old
const EDGE_CACHE_KEY = 'https://nycbalboa.com/__internal/classes-sheet-cache';
let memory = null; // { raw, at }
let inflight = null;

function edgeCache() {
  return typeof caches !== 'undefined' && caches.default ? caches.default : null;
}

async function readSheetCached(env, readFresh) {
  const now = Date.now();
  if (memory && now - memory.at < CACHE_SECONDS * 1000) return memory.raw;

  const edge = edgeCache();
  if (edge) {
    try {
      const hit = await edge.match(EDGE_CACHE_KEY);
      if (hit) {
        const cached = await hit.json();
        if (now - cached.at < CACHE_SECONDS * 1000) {
          memory = cached;
          return cached.raw;
        }
      }
    } catch {
      // Cache trouble just means a fresh read.
    }
  }

  // One read at a time per instance, however many visitors arrive at once.
  inflight ??= (async () => {
    try {
      const raw = await readFresh();
      memory = { raw, at: Date.now() };
      if (edge) {
        const body = JSON.stringify(memory);
        await edge
          .put(EDGE_CACHE_KEY, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${CACHE_SECONDS}` } }))
          .catch(() => {});
      }
      return raw;
    } catch (error) {
      if (memory && Date.now() - memory.at < STALE_IF_ERROR_SECONDS * 1000) {
        console.warn('classes sheet read failed; using a recent copy', error);
        return memory.raw;
      }
      throw error;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

// After the site itself writes to the sheet, don't keep serving the old copy here.
export function forgetCachedSheet() {
  memory = null;
}

// cached: true for busy public pages; leave it off where counts must be exact
// (checkout, organizer pages).
export async function loadClasses(env, { now = new Date(), cached = false } = {}) {
  const readFresh = () => batchGet(env, CLASSES_SHEET_ID, SHEET_RANGES);
  const raw =
    env.CLASSES_SAMPLE_DATA === 'true'
      ? (await import('./sample-data.js')).sampleSheet(now)
      : cached
        ? await readSheetCached(env, readFresh)
        : await readFresh();
  return buildClasses(raw, { now, mode: stripeMode(env) });
}

// Months an organizer can take door sign-ups for: open, with classes, and not
// over yet. (Online sign-up closes at week 2; the door page doesn't.)
export function doorMonths(classes, now = new Date()) {
  return classes.months.filter(
    (month) => month.status === 'Open' && month.weeks.length > 0 && now < month.weeks[month.weeks.length - 1].endsAt
  );
}
