// Settings for the beginner classes feature (/classes, the homepage class card,
// and the "Classes" button in the header).

// While false, everything classes-related is hidden unless the visitor opened the
// site with ?preview=classes (which remembers itself in a cookie; ?preview=off
// clears it). Flip to true in a pull request to launch publicly.
export const CLASSES_PUBLIC = false;

export const PREVIEW_COOKIE = 'nycb_preview';
export const PREVIEW_VALUE = 'classes';

// "NYC Balboa Beginner Classes" Google Sheet. Not secret: only the calendar-sync
// service account (and organizers) can open it.
export const CLASSES_SHEET_ID = '1SxGUNjWTfXa_7cGr3zJkTCGtM9YzH0YaCGfet15gLgM';

export const TIME_ZONE = 'America/New_York';

export const ROLES = ['Lead', 'Follow'];
export const RATES = ['Student', 'Regular', 'Benefactor'];

// The one published contact address (Cloudflare Email Routing → the instructors'
// Google Group). Every Contact link on the site is a mailto to it.
export const CONTACT_EMAIL = 'hello@nycbalboa.com';
export const CONTACT_HREF = `mailto:${CONTACT_EMAIL}`;
export const FINANCIAL_HELP_HREF = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Financial help')}`;
