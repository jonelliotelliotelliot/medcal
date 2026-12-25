// The one place to change pills, times and alerts.
// Used by both the calendar page and the alert sender (worker/),
// so redeploy the worker after changing times, names or the iron schedule.

export const TIME_ZONE = 'America/Toronto';
export const DAY_STARTS_AT_HOUR = 3;       // before 3am still counts as "yesterday"
export const REMIND_AFTER_MIN = [0, 30];   // minutes after the due time: alerts to Mom
export const FAMILY_AFTER_MIN = 60;        // then alert family if still not checked off
export const WORKER_URL = 'https://medcal-alerts.bitter-dawn-a6d3.workers.dev';

// Times must land on :00, :15, :30 or :45.
// everyDays + startDate: only due every N days, counted from startDate (YYYY-MM-DD).
// A slot with a missing time or startDate stays hidden and sends no alerts.
export const SLOTS = [
  { id: 'iron', label: 'Iron', pills: 'Ferrous fumarate', note: 'By itself, empty stomach', icon: 'iron',
    time: '13:00', everyDays: 2, startDate: '2026-12-25' },
  { id: 'morning', label: 'Morning', pills: 'Metformin', icon: 'sun', time: '09:00' },
  { id: 'afternoon', label: 'Afternoon', pills: 'Metformin', icon: 'cloud', time: '12:00' },
  { id: 'evening', label: 'Evening', pills: 'Assorted pills', icon: 'moon', time: '19:00' },
];

export const PILL_LIST = {
  updated: 'December 25, 2026',
  groups: [
    { title: 'Morning', icon: 'sun', items: [
      ['Metformin', '500 mg', '2 tablets'] ] },
    { title: 'Afternoon', icon: 'cloud', items: [
      ['Metformin', '500 mg', '2 tablets'] ] },
    { title: 'Iron', icon: 'iron', slot: 'iron', items: [
      ['Ferrous fumarate', '300 mg', 'Every other day, by itself, on an empty stomach'] ] },
    { title: 'Evening', total: '8 pills in total', icon: 'moon', items: [
      ['Bisoprolol', '2.5 mg', '3 tablets'],
      ['Rosuvastatin', '10 mg', '1 tablet'],
      ['Candesartan', '16 mg', '1 tablet'],
      ['Mirabegron', '50 mg', '1 tablet'],
      ['Clopidogrel', '75 mg', '1 tablet'],
      ['Vitamin B12', '1000 mcg', '1 tablet, every day'] ] },
  ],
};

// ---- date helpers ----
const DAY = 86400000;
const dayNumber = key => Date.parse(key + 'T00:00:00Z') / DAY;
export const addDays = (key, n) => new Date((dayNumber(key) + n) * DAY).toISOString().slice(0, 10);

/** Calendar day and minutes since midnight in Mom's time zone. */
export function localNow(ms = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`;
  const minutes = +p.hour * 60 + +p.minute;
  const early = minutes < DAY_STARTS_AT_HOUR * 60;
  // minutes keeps counting past 24:00 so late-night still belongs to the same pill day
  return { dayKey: early ? addDays(date, -1) : date, minutes: early ? minutes + 1440 : minutes };
}

export const toMinutes = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

export function isDue(slot, dayKey) {
  if (!slot.time) return false;
  if (!slot.everyDays) return true;
  if (!slot.startDate) return false;
  const diff = dayNumber(dayKey) - dayNumber(slot.startDate);
  return diff >= 0 && diff % slot.everyDays === 0;
}

export const slotsFor = (dayKey, slots = SLOTS) =>
  slots.filter(s => isDue(s, dayKey)).sort((a, b) => toMinutes(a.time) - toMinutes(b.time));
