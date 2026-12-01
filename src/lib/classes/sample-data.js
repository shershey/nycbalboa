// Example sheet contents for previewing /classes without Google credentials.
// Used only when CLASSES_SAMPLE_DATA=true (e.g. in .dev.vars). Dates are relative
// to today so there is always an open month to look at.

const serial = (date) => (Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - Date.UTC(1899, 11, 30)) / 86_400_000;

function wednesdays(year, monthIndex) {
  const days = [];
  for (let d = new Date(Date.UTC(year, monthIndex, 1)); d.getUTCMonth() === monthIndex; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() === 3) days.push(new Date(d));
  }
  return days;
}

export function sampleSheet(now = new Date()) {
  const settings = [
    ['', 10, 'rate_student_advance'],
    ['', 15, 'rate_regular_advance'],
    ['', 30, 'rate_benefactor_advance'],
    ['', 12, 'rate_student_door'],
    ['', 18, 'rate_regular_door'],
    ['', 30, 'rate_benefactor_door'],
    ['', 21, 'benefactor_min_advance'],
    ['', '', 'benefactor_max_advance'],
    ['', 21, 'benefactor_min_door'],
    ['', '', 'benefactor_max_door'],
    ['', 12, 'default_cap'],
    ['', '7:00 PM', 'class_start'],
    ['', '8:00 PM', 'class_end'],
    ['', 1, 'advance_cutoff_hours'],
    ['', 2, 'last_registration_week'],
    ['', 'New Yorker Hotel, 481 8th Ave (34th St and 8th Ave), basement studio', 'venue'],
  ];

  const pairs = [
    ['Shawn Hershey', 'Jennifer Barnett'],
    ['Michael', 'Natasha Shevchenko'],
  ];
  const months = [];
  const weeks = [];
  const registrations = [];
  for (let i = 0; i < 4; i++) {
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1));
    months.push([serial(first), i % 2 === 0 ? 'Pure Bal' : 'Bal Swing', 'Open', '', '', '']);
    wednesdays(first.getUTCFullYear(), first.getUTCMonth()).forEach((day, w) => {
      const [t1, t2] = i < 2 ? pairs[(i + (w === 2 ? 1 : 0)) % 2] : ['', ''];
      weeks.push([serial(day), '', '', t1, t2, false, '']);
    });
    const counts = [[9, 11], [3, 2], [0, 1], [0, 0]][i];
    ['Lead', 'Follow'].forEach((role, r) => {
      for (let n = 0; n < counts[r]; n++) {
        registrations.push(['', serial(first), role, 'Regular', 'Advance', 'Stripe', 60, 'Sample', '', '', 'test', 'Paid']);
      }
    });
  }

  const teachers = [
    ['Shawn Hershey', 'shawn-hershey'],
    ['Jennifer Barnett', 'jennifer-barnett'],
    ['Natasha Shevchenko', 'natasha-shevchenko'],
    ['Michael', ''],
  ];

  return [settings, months, weeks, teachers, registrations];
}
