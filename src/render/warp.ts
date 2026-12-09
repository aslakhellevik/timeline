/**
 * The log-time axis (docs/design.md §2.4, D12): a warp of time itself.
 *
 * On a linear axis from the Big Bang, recorded history is narrower than a
 * pixel. The usual answer is a log axis anchored at now, and the usual way to
 * build one is to make every consumer of the scale — the density estimator, the
 * pan and zoom arithmetic, the arcs, the lanes, the labels — aware that pixels
 * are no longer proportional to days. That is the rewrite §2.4 was written to
 * avoid.
 *
 * So the axis is not warped; **time is**. Every `Days` value is mapped through
 * `to` on its way into the renderer, the renderer goes on being linear in what
 * it is given, and the only places that ever map back with `from` are the ones
 * that put a calendar date in front of the reader: the tick labels and the
 * hover readout.
 *
 * The warp is
 *
 *     u = now − τ · ln(1 + (now − t) / τ)          for t ≤ now
 *
 * mirrored for the future. Its slope is exactly 1 at `now`, so near the present
 * a warped day *is* a day and every constant tuned for the linear view — the
 * one-day zoom floor, the reveal context, the frame margin — means what it
 * always meant. Further back it compresses smoothly: with τ at a century the
 * last thousand years take about an eighth of the way to the Big Bang, the last
 * million about half.
 *
 * Nothing here knows about calendars or pixels.
 */

import type { Days, TimeSpec } from '../core/model/types';

export type AxisMode = 'linear' | 'log';

export interface Warp {
  readonly mode: AxisMode;
  /** Real time to the renderer's axis. Strictly increasing. */
  to(t: Days): number;
  /** The renderer's axis back to real time. Exact inverse of `to`. */
  from(u: number): Days;
  /** `d to / d t` at `t`: how much the axis is compressed there, in (0, 1]. */
  rate(t: Days): number;
}

export const IDENTITY_WARP: Warp = {
  mode: 'linear',
  to: (t) => t,
  from: (u) => u,
  rate: () => 1,
};

const YEAR = 365.2425;

/** Where the axis turns from linear to logarithmic: about a lifetime back. */
export const LOG_TAU = 100 * YEAR;

/** The past the linear axis cannot show: beyond this, the log axis is the default. */
export const DEEP_SPAN = 50_000 * YEAR;

export function logWarp(now: Days, tau: number = LOG_TAU): Warp {
  return {
    mode: 'log',
    to(t) {
      const back = now - t;
      return back >= 0 ? now - tau * Math.log1p(back / tau) : now + tau * Math.log1p(-back / tau);
    },
    from(u) {
      const back = now - u;
      return back >= 0 ? now - tau * Math.expm1(back / tau) : now + tau * Math.expm1(-back / tau);
    },
    rate(t) {
      return 1 / (1 + Math.abs(now - t) / tau);
    },
  };
}

/**
 * A spec as the renderer should see it. The four corners move through the warp;
 * σ shrinks by the local compression, because a century of doubt about something
 * a million years ago is no doubt at all at the scale it is drawn at.
 */
export function warpSpec(spec: TimeSpec, warp: Warp): TimeSpec {
  if (warp.mode === 'linear') return spec;
  const mid = (spec.b + spec.c) / 2;
  return {
    ...spec,
    a: warp.to(spec.a),
    b: warp.to(spec.b),
    c: warp.to(spec.c),
    d: warp.to(spec.d),
    sigma: Math.max(spec.sigma * warp.rate(mid), 1e-6),
  };
}
