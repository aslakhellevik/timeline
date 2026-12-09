/**
 * Axis ticks: choosing round moments in time to label, at whatever zoom the user
 * happens to be at.
 *
 * Time is not a decimal scale, so the usual 1/2/5 ladder does not apply. Years
 * are not uniform in days and months are worse, so ticks are generated in
 * *calendar* space and converted, never by stepping a fixed number of days —
 * otherwise January drifts across the axis as you pan through the centuries.
 *
 * Pure and framework-free; the renderer only draws what this returns.
 */

import type { Days, Viewport } from '../core/model/types';
import { DAYS_PER_YEAR, fromGregorian, toGregorian } from '../core/time';

export interface Tick {
  t: Days;
  label: string;
  /** Major ticks get a brighter rule; minor ones stay recessive. */
  major: boolean;
}

/**
 * Round year steps. Decimal-ish, but with the 25/250 rungs history actually
 * uses.
 *
 * The rungs above 500 are close together on purpose. A 1000 → 2500 jump is a
 * 2.5× change in tick count, and a five-thousand-year corpus lands squarely in
 * it: asking for one tick per 625 years gives 1000, which is five ticks across
 * the whole of history, and there is nothing between that and twelve.
 */
const YEAR_STEPS = [
  1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2000, 2500, 5000, 10_000, 25_000, 50_000, 100_000,
  // Deep time: the same 1 / 2.5 / 5 ladder, up to a window that holds the universe.
  250_000, 500_000, 1e6, 2.5e6, 5e6, 1e7, 2.5e7, 5e7, 1e8, 2.5e8, 5e8, 1e9, 2.5e9, 5e9,
] as const;

const MONTH_STEPS = [1, 3, 6] as const;
const DAY_STEPS = [1, 2, 5, 10, 15] as const;

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * Astronomical year numbering to what a reader expects: year 0 is 1 BC, and no
 * year 0 is ever shown.
 */
export function formatYear(year: number): string {
  if (year > 0) return String(year);
  const bc = 1 - year;
  // Past a million the digits stop being readable: "66 million BC", "4.5 billion BC".
  if (bc >= 1e9) return `${trimmed(bc / 1e9)} billion BC`;
  if (bc >= 1e6) return `${trimmed(bc / 1e6)} million BC`;
  return `${bc} BC`;
}

/** Up to three decimals, without trailing zeros: 2.5, 66, 13.8. */
function trimmed(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}

function pickStep<T extends number>(steps: readonly T[], wanted: number): T {
  for (const step of steps) if (step >= wanted) return step;
  return steps[steps.length - 1] as T;
}

/**
 * Minimum room between ticks, for a canvas of `width`.
 *
 * A flat 90 px is a desktop number, and on a phone it is most of the axis: at
 * 390 px it allows four ticks, of which the edge cases then eat all but one. A
 * label is around 45 px wide, so 56 is the floor at which two can stand next to
 * each other, and the sixth-of-the-width term keeps a wide canvas from becoming
 * a ruler.
 */
export function tickSpacingFor(width: number): number {
  return Math.max(56, Math.min(90, width / 6));
}

export function generateTicks(vp: Viewport, minSpacingPx = tickSpacingFor(vp.width)): Tick[] {
  const span = vp.end - vp.start;
  if (!(span > 0) || !(vp.width > 0)) return [];

  const maxTicks = Math.max(2, Math.floor(vp.width / minSpacingPx));

  // The finest ladder whose coarsest rung still clears the spacing floor wins.
  // Asking instead for "at least one month per tick" reads plausibly and is
  // wrong: a one-year span then falls through to day ticks, and a seven-year
  // span lands on six-month steps too close together to label.
  const wantedDays = span / maxTicks;
  if (wantedDays <= Math.max(...DAY_STEPS)) {
    return dayTicks(vp, pickStep(DAY_STEPS, wantedDays));
  }

  const wantedMonths = ((span / DAYS_PER_YEAR) * 12) / maxTicks;
  if (wantedMonths <= Math.max(...MONTH_STEPS)) {
    return monthTicks(vp, pickStep(MONTH_STEPS, wantedMonths));
  }

  return yearTicks(vp, pickStep(YEAR_STEPS, (span / DAYS_PER_YEAR) / maxTicks));
}

/**
 * Year ticks land on round *displayed* years, which is not the same as round
 * astronomical ones. Stepping the astronomical axis by 500 through antiquity
 * puts a tick on −2500, which displays as "2501 BC" — arithmetically right and
 * unreadable as anything but a bug. So the two eras are stepped separately, each
 * on its own round numbers, and converted.
 */
function yearTicks(vp: Viewport, step: number): Tick[] {
  const first = toGregorian(vp.start).year;
  const last = toGregorian(vp.end).year;
  const ticks: Tick[] = [];

  // A major rule every fifth step keeps a long span readable without a second
  // ladder of labels.
  const majorStep = step * 5;

  const add = (astronomicalYear: number) => {
    const t = fromGregorian(astronomicalYear, 1, 1);
    if (t < vp.start || t > vp.end) return;
    const displayed = astronomicalYear > 0 ? astronomicalYear : 1 - astronomicalYear;
    ticks.push({
      t,
      label: formatYear(astronomicalYear),
      major: displayed % majorStep === 0,
    });
  };

  // BC: displayed year d sits at astronomical 1 − d.
  for (let d = step; d <= 1 - first + step; d += step) {
    const year = 1 - d;
    if (year > last) continue;
    add(year);
  }

  // AD.
  for (let d = step; d <= last + step; d += step) {
    if (d < first) continue;
    add(d);
  }

  ticks.sort((a, b) => a.t - b.t);
  return ticks;
}

function monthTicks(vp: Viewport, step: number): Tick[] {
  const from = toGregorian(vp.start);
  const ticks: Tick[] = [];

  let year = from.year;
  let month = Math.floor((from.month - 1) / step) * step + 1;

  for (let guard = 0; guard < 512; guard++) {
    const t = fromGregorian(year, month, 1);
    if (t > vp.end) break;
    if (t >= vp.start) {
      const isJanuary = month === 1;
      ticks.push({
        t,
        label: isJanuary ? formatYear(year) : (MONTHS[month - 1] as string),
        major: isJanuary,
      });
    }
    month += step;
    while (month > 12) {
      month -= 12;
      year += 1;
    }
  }
  return ticks;
}

function dayTicks(vp: Viewport, step: number): Tick[] {
  const from = toGregorian(vp.start);
  const ticks: Tick[] = [];

  let year = from.year;
  let month = from.month;
  let day = Math.max(1, Math.floor((from.day - 1) / step) * step + 1);

  for (let guard = 0; guard < 512; guard++) {
    const t = fromGregorian(year, month, day);
    if (t > vp.end) break;
    if (t >= vp.start) {
      const first = day === 1;
      ticks.push({
        t,
        label: first
          ? `${MONTHS[month - 1]} ${formatYear(year)}`
          : `${day} ${MONTHS[month - 1] as string}`,
        major: first,
      });
    }

    // Step in days, then renormalise through the calendar so month ends behave.
    const next = toGregorian(fromGregorian(year, month, day) + step);
    year = next.year;
    month = next.month;
    day = next.day;
  }
  return ticks;
}

/**
 * Ticks for the log-time axis (§2.4, `warp.ts`).
 *
 * `vp` is in warped time, so no single step fits it: a step that reads well
 * across the last century is a solid wall across the Pleistocene. Every rung of
 * the ladder is therefore tried, coarsest first, and each contributes ticks only
 * over the stretch — always the recent end — where its neighbours stand far
 * enough apart to be told from one another. A finer rung then fills in whatever
 * room the coarser ones left.
 *
 * The labels are the same round calendar years as on the linear axis, which is
 * the point: "10000 BC" means the same thing in both views.
 */
export function generateLogTicks(
  vp: Viewport,
  warp: { to(t: number): number; from(u: number): number },
  minSpacingPx = tickSpacingFor(vp.width),
): Tick[] {
  const span = vp.end - vp.start;
  if (!(span > 0) || !(vp.width > 0)) return [];

  const pxOf = (t: number) => ((warp.to(t) - vp.start) / span) * vp.width;
  // Displayed years on one signed line: q > 0 is AD q, q < 0 is −q BC. There is
  // no q = 0, which is what keeps a tick off "1 BC" when stepping by thousands.
  const astronomical = (q: number) => (q > 0 ? q : q + 1);
  const lineOf = (year: number) => (year > 0 ? year : year - 1);
  const first = lineOf(toGregorian(warp.from(vp.start)).year);
  const last = lineOf(toGregorian(warp.from(vp.end)).year);

  const kept: { px: number; tick: Tick }[] = [];
  const clear = (px: number) => kept.every((k) => Math.abs(k.px - px) >= minSpacingPx);

  // Powers of ten first, so that where there is room for only one tick per
  // decade of time it is "1 million BC" and not "2.5 million BC"; then the
  // ordinary ladder fills in whatever room is left.
  const decades = YEAR_STEPS.filter((step) => Number.isInteger(Math.log10(step))).reverse();
  const ladder = [...decades, ...[...YEAR_STEPS].reverse()];
  for (const step of ladder) {
    let q = Math.floor(last / step) * step;
    // Bounded: once two neighbours at this step have all but merged, everything
    // further back is closer still. Whether a tick actually fits is the spacing
    // check below, not this.
    for (let n = 0; n < 400 && q >= first; n++, q -= step) {
      if (q === 0) continue;
      const year = astronomical(q);
      const px = pxOf(fromGregorian(year, 1, 1));
      const beyond = q - step === 0 ? q - 2 * step : q - step;
      const gap = px - pxOf(fromGregorian(astronomical(beyond), 1, 1));
      if (gap < 2) break;
      if (px < 0 || px > vp.width || !clear(px)) continue;
      const shown = Math.abs(q);
      const round = shown === 10 ** Math.floor(Math.log10(shown)) || (q > 0 && shown % 1000 === 0);
      kept.push({ px, tick: { t: warp.to(fromGregorian(year, 1, 1)), label: formatYear(year), major: round } });
    }
  }

  return kept.map((k) => k.tick).sort((a, b) => a.t - b.t);
}
