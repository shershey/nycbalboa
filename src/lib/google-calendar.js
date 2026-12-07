const CALENDAR_ID =
  'cca341fd504d87e8bdc5d22fa803d7237b5d8ad34696729ca076f27f7c36881d@group.calendar.google.com';
const CALENDAR_TIME_ZONE = 'America/New_York';
const CALENDAR_FEED_URL = `https://calendar.google.com/calendar/ical/${encodeURIComponent(CALENDAR_ID)}/public/basic.ics`;

function unfoldLines(source) {
  return source.replace(/\r?\n[ \t]/g, '');
}

function readProperty(block, name) {
  const match = block.match(new RegExp(`^${name}(?:;([^:]*))?:(.*)$`, 'm'));
  if (!match) return null;

  const parameters = Object.fromEntries(
    (match[1] || '')
      .split(';')
      .filter(Boolean)
      .map((parameter) => {
        const [key, ...value] = parameter.split('=');
        return [key, value.join('=')];
      })
  );

  return { parameters, value: match[2] };
}

function decodeText(value = '') {
  return value
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

// YSBD events are written by scripts/sync-calendar.mjs with a description like
// "Balboa\nInstructor: Jen\n\n...\n\nRegister: https://...\n\nAuto-synced from
// You Should Be Dancing". Pull out the sign-up link so the site can show a button.
function readYsbd(title, rawDescription = '') {
  const lines = (rawDescription || '').split(/\\n/i).map(decodeText);
  const fromYsbd = lines.some((line) => /^Auto-synced from You Should Be Dancing/i.test(line));
  if (!fromYsbd) return { fromYsbd: false, signupUrl: null, instructor: null, isWorkshop: false };

  const signupUrl = lines.find((line) => /^Register: https:\/\//i.test(line))?.slice('Register: '.length) || null;
  const instructor = lines.find((line) => /^Instructor: /i.test(line))?.slice('Instructor: '.length) || null;
  // The feed doesn't say which YSBD widget an event came from, so go by the name for now.
  const isWorkshop = /workshop|intensive|boot ?camp/i.test(`${title} ${lines[0] || ''}`);

  return { fromYsbd, signupUrl, instructor, isWorkshop };
}

function timeZoneOffset(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));

  return (
    Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
      Number(values.second)
    ) - date.getTime()
  );
}

function localDateToUtc(parts, timeZone) {
  const utcGuess = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  const firstPass = new Date(utcGuess);
  const corrected = new Date(utcGuess - timeZoneOffset(firstPass, timeZone));

  return new Date(utcGuess - timeZoneOffset(corrected, timeZone));
}

function parseDate(property) {
  if (!property) return null;

  const value = property.value;
  const allDay = property.parameters.VALUE === 'DATE' || /^\d{8}$/.test(value);
  const match = value.match(
    /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?(Z)?$/
  );
  if (!match) return null;

  const parts = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4] || 0),
    minute: Number(match[5] || 0),
    second: Number(match[6] || 0),
  };

  if (match[7]) {
    return {
      allDay,
      date: new Date(
        Date.UTC(
          parts.year,
          parts.month - 1,
          parts.day,
          parts.hour,
          parts.minute,
          parts.second
        )
      ),
    };
  }

  return {
    allDay,
    date: localDateToUtc(
      parts,
      property.parameters.TZID || CALENDAR_TIME_ZONE
    ),
  };
}

function parseEvents(source) {
  const calendar = unfoldLines(source);
  const blocks = calendar.match(/BEGIN:VEVENT\r?\n[\s\S]*?\r?\nEND:VEVENT/g) || [];

  return blocks
    .map((block) => {
      const start = parseDate(readProperty(block, 'DTSTART'));
      const end = parseDate(readProperty(block, 'DTEND')) || start;
      const status = readProperty(block, 'STATUS')?.value;

      if (!start || !end || status === 'CANCELLED') return null;

      const title = decodeText(readProperty(block, 'SUMMARY')?.value) || 'Untitled event';
      return {
        title,
        location: decodeText(readProperty(block, 'LOCATION')?.value),
        start: start.date,
        end: end.date,
        allDay: start.allDay,
        ...readYsbd(title, readProperty(block, 'DESCRIPTION')?.value),
      };
    })
    .filter(Boolean);
}

async function requestCalendarFeed(url = CALENDAR_FEED_URL) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(url, {
      headers: { Accept: 'text/calendar' },
      signal: controller.signal,
      redirect: 'follow',
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(
        `Calendar returned HTTP ${response.status} ${response.statusText}`.trim() +
          (body ? ` — ${body.slice(0, 200).replace(/\s+/g, ' ').trim()}` : '')
      );
    }

    return await response.text();
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error('Calendar request timed out');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function getUpcomingEvents({ limit, days } = {}) {
  try {
    const now = new Date();
    const cutoff = days != null ? new Date(now.getTime() + days * 86400000) : null;
    let events = parseEvents(await requestCalendarFeed())
      .filter((event) => event.end > now)
      .filter((event) => cutoff == null || event.start < cutoff)
      .sort((a, b) => a.start - b.start);
    if (limit != null) events = events.slice(0, limit);

    return { events, error: false, errorMessage: null };
  } catch (error) {
    console.warn(
      `[google-calendar] Unable to load upcoming events from ${CALENDAR_FEED_URL}\n` +
        `  reason: ${error.name}: ${error.message}`
    );
    return { events: [], error: true, errorMessage: `${error.name}: ${error.message}` };
  }
}

// Upcoming YSBD workshops that have a sign-up link, for the calendar page.
export async function getUpcomingWorkshops({ limit = 3, days = 90 } = {}) {
  const { events, error } = await getUpcomingEvents({ days });
  return {
    workshops: events.filter((event) => event.isWorkshop && event.signupUrl).slice(0, limit),
    error,
  };
}

export { CALENDAR_TIME_ZONE };
