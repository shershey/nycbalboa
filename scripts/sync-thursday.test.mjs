import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

import { buildEvent, contentHash, isCancelled } from './sync-thursday.mjs';

const row = (over = {}) => ({
  date: '2026-12-30',
  hosts: 'Sara & Jen',
  moreInfo: '',
  location: '',
  time: '',
  start: '19:30',
  end: '21:30',
  ...over,
});

test('a normal row is a normal event', () => {
  const ev = buildEvent(row());
  assert.equal(isCancelled(row()), false);
  assert.equal(ev.summary, 'Balboa Practice');
  assert.match(ev.description, /^Hosts: Sara & Jen/);
});

test('"Cancelled" in Hosts keeps the event but retitles it', () => {
  const p = row({ hosts: 'Cancelled' });
  const ev = buildEvent(p);
  assert.equal(ev.summary, 'CANCELLED – Balboa Practice');
  assert.match(ev.description, /^This practice is cancelled\.\n\nNote: Cancelled/);
  assert.equal(ev.start.dateTime, '2026-12-30T19:30:00');
});

test('spelling and case variants all count', () => {
  for (const hosts of ['cancelled', 'CANCELED - holiday', 'Canceled', 'cancel']) {
    assert.equal(isCancelled(row({ hosts })), true, hosts);
  }
});

test('"cancel" in More info also counts, and Hosts stays labelled as hosts', () => {
  const p = row({ moreInfo: 'Cancelled for the holiday' });
  const ev = buildEvent(p);
  assert.equal(ev.summary, 'CANCELLED – Balboa Practice');
  assert.match(ev.description, /Hosts: Sara & Jen/);
});

test('cancelling keeps the same event id (updates in place, no duplicate)', () => {
  assert.equal(buildEvent(row()).id, buildEvent(row({ hosts: 'Cancelled' })).id);
});

test('cancelling changes the content hash, so the sync plans an update', () => {
  assert.notEqual(contentHash(row()), contentHash(row({ hosts: 'Cancelled' })));
  assert.notEqual(contentHash(row({ moreInfo: 'x' })), contentHash(row({ moreInfo: 'cancelled' })));
});

test('hashes of non-cancelled events are unchanged by this feature (no mass re-sync)', () => {
  // The pre-change formula, verbatim.
  const p = row();
  const old = crypto
    .createHash('sha256')
    .update(['Balboa Practice', p.hosts, p.time, p.location, p.moreInfo, p.start, p.end].join('|'))
    .digest('hex')
    .slice(0, 16);
  assert.equal(contentHash(p), old);
});
