// Design mockups only (src/pages/design/*). Not linked from the site; this
// branch is for review and is not meant to be merged as is.
import { CALENDAR_TIME_ZONE, getUpcomingEvents } from './google-calendar.js';

// The mockups show the real calendar. When the feed can't be reached (local
// screenshots have no internet), ?sample=1 fills in clearly labeled examples.
export async function mockupEvents(url, days = 7) {
  const { events, error } = await getUpcomingEvents({ days });
  if (events.length || url.searchParams.get('sample') !== '1') return { events, error, sample: false };
  const at = (d, h, m, len) => {
    const s = new Date(Date.now() + d * 86400000);
    s.setUTCHours(h + 5, m, 0, 0);
    return { start: s, end: new Date(s.getTime() + len * 60000), allDay: false };
  };
  return {
    sample: true,
    error: false,
    events: [
      { ...at(1, 19, 30, 150), title: 'Balboa Practice', location: 'Sample event for the mockup' },
      { ...at(3, 20, 0, 180), title: 'Social dance with live band', location: 'Sample event for the mockup' },
      { ...at(5, 18, 0, 60), title: 'Beginner Balboa 1, week 2', location: 'Sample event for the mockup' },
    ],
  };
}

const fmt = (o) => new Intl.DateTimeFormat('en-US', { timeZone: CALENDAR_TIME_ZONE, ...o });
const month = fmt({ month: 'short' });
const day = fmt({ day: 'numeric' });
const weekday = fmt({ weekday: 'short' });
const time = fmt({ hour: 'numeric', minute: '2-digit' });

export function eventParts(event) {
  return {
    month: month.format(event.start),
    day: day.format(event.start),
    weekday: weekday.format(event.start),
    time: event.allDay ? 'All day' : `${time.format(event.start)}–${time.format(event.end)}`,
    title: event.title,
    location: event.location || 'Location to be announced',
  };
}
