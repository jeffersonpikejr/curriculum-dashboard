// @ts-check
import { S } from './ui-state.js';
import { MF, dateToMonthIdx, dateToWeekOfMonth } from '../data.js';

// ── VIEWING DATE (header nav + backdated log default) ──
// Local-time "YYYY-MM-DD" key. Use this everywhere we bucket sessions or
// activity into days. Do NOT use toISOString().slice(0,10) — that's UTC and
// silently misattributes evening EDT activity to the next day. The Log tab
// renders with toLocaleDateString (local), so any UTC-based bucketing
// elsewhere disagrees with what the user sees there.
export function localDayKey(dateOrTs) {
  const d = dateOrTs instanceof Date ? dateOrTs : new Date(dateOrTs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
export function todayIso() { return localDayKey(new Date()); }
export function getViewingDate() {
  // Returns a Date object representing the currently-viewed day (noon local)
  const iso = S.viewDate || todayIso();
  return new Date(iso + 'T12:00:00');
}
export function getViewingIso() { return S.viewDate || todayIso(); }
export function isViewingToday() { return !S.viewDate || S.viewDate === todayIso(); }
export function shiftViewingDate(days) {
  const d = getViewingDate();
  d.setDate(d.getDate() + days);
  S.viewDate = localDayKey(d);
  if (S.viewDate === todayIso()) S.viewDate = null;
}
export function formatViewingHeader() {
  const d = getViewingDate();
  const wkOfMonth = dateToWeekOfMonth(d);
  const monthIdx = dateToMonthIdx(d);
  const monthLabel = MF[monthIdx] || d.toLocaleString('en-US', { month: 'short' });
  const dayName = d.toLocaleDateString('en-US', { weekday: 'short' });
  return `${dayName}, ${monthLabel} ${d.getDate()} · W${wkOfMonth} of ${monthLabel}`;
}
export const DETAIL_DESC = {1:"Topics only",2:"+ Sub-topic bars",3:"+ Current resource",4:"+ Deliverables",5:"+ Week-by-week"};
