// Example workshops for previewing the calendar page's sign-up cards when YSBD
// has none coming up. Shown only with ?demo=workshops. Remove before launch.
export function sampleWorkshops(now = new Date()) {
  const day = (offset, hour) => {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() + offset);
    d.setUTCHours(hour + 5, 0, 0, 0); // New York winter time
    return d;
  };
  const url = 'https://www.youshouldbedancing.nyc/workshops';
  return [
    { title: 'Balboa Footwork Workshop', start: day(12, 14), end: day(12, 16), instructor: 'Jen Barnett', signupUrl: url },
    { title: 'Bal-Swing Basics Intensive', start: day(26, 13), end: day(26, 16), instructor: null, signupUrl: url },
  ];
}
