// Example YSBD events for previewing the homepage sign-up card when nothing
// with a registration link is coming up. Shown only with ?demo=ysbd. Remove before launch.
export function sampleYsbd(now = new Date()) {
  const day = (offset, hour) => {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() + offset);
    d.setUTCHours(hour + 5, 0, 0, 0); // New York winter time
    return d;
  };
  const url = 'https://www.youshouldbedancing.nyc/workshops';
  return [
    { title: 'Balboa Footwork Workshop', start: day(12, 14), end: day(12, 16), instructor: 'Jen Barnett', signupUrl: url },
    { title: 'Intro to Balboa (4 weeks)', start: day(15, 19), end: day(15, 20), instructor: null, signupUrl: url },
    { title: 'Bal-Swing Basics Intensive', start: day(26, 13), end: day(26, 16), instructor: null, signupUrl: url },
  ];
}
