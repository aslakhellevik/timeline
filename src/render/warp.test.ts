import { describe, expect, it } from 'vitest';
import { fromGregorian, instant, interval } from '../core/time';
import { generateLogTicks } from './ticks';
import { TimelineRenderer } from './timeline-renderer';
import { IDENTITY_WARP, LOG_TAU, logWarp, warpSpec } from './warp';
import type { TimelineEvent } from '../core/model/types';

const YEAR = 365.2425;
const NOW = fromGregorian(2026, 12, 9);
const yearsAgo = (n: number): number => NOW - n * YEAR;

describe('logWarp', () => {
  const warp = logWarp(NOW);

  it('leaves now where it is and runs at full speed there', () => {
    expect(warp.to(NOW)).toBe(NOW);
    expect(warp.rate(NOW)).toBe(1);
    // A day near the present is still, to a hair, a day.
    expect(warp.to(NOW) - warp.to(NOW - 1)).toBeCloseTo(1, 4);
  });

  it('is the exact inverse of itself, from yesterday to the Big Bang', () => {
    for (const n of [0.01, 1, 100, 5000, 1e6, 66e6, 4.5e9, 13.8e9]) {
      const t = yearsAgo(n);
      expect(warp.from(warp.to(t)) / t).toBeCloseTo(1, 9);
    }
    // And for a date in the future, which is mirrored rather than undefined.
    expect(warp.from(warp.to(NOW + 5000))).toBeCloseTo(NOW + 5000, 6);
  });

  it('is strictly increasing', () => {
    const points = [13.8e9, 4.5e9, 66e6, 1e6, 12000, 2000, 100, 1, 0].map((n) => warp.to(yearsAgo(n)));
    for (let i = 1; i < points.length; i++) {
      expect(points[i] as number).toBeGreaterThan(points[i - 1] as number);
    }
  });

  it('gives each factor of ten about the same room, once past a lifetime', () => {
    const room = (from: number, to: number) => warp.to(yearsAgo(to)) - warp.to(yearsAgo(from));
    const millions = room(1e7, 1e6);
    const billions = room(1e10, 1e9);
    expect(millions / (LOG_TAU * Math.LN10)).toBeCloseTo(1, 3);
    expect(billions / millions).toBeCloseTo(1, 3);
  });

  it('fits the age of the universe into a window the linear constants can handle', () => {
    const whole = warp.to(NOW) - warp.to(yearsAgo(13.8e9));
    expect(whole / YEAR).toBeGreaterThan(1000);
    expect(whole / YEAR).toBeLessThan(3000);
  });
});

describe('warpSpec', () => {
  it('is the identity on a linear axis', () => {
    const spec = instant(1848);
    expect(warpSpec(spec, IDENTITY_WARP)).toBe(spec);
  });

  it('keeps a spec well-formed and shrinks its doubt with the compression', () => {
    const warp = logWarp(NOW);
    const spec = interval(yearsAgo(66.5e6), yearsAgo(65.5e6));
    const moved = warpSpec(spec, warp);
    expect(moved.a).toBeLessThanOrEqual(moved.b);
    expect(moved.b).toBeLessThanOrEqual(moved.c);
    expect(moved.c).toBeLessThanOrEqual(moved.d);
    expect(moved.sigma).toBeGreaterThan(0);
    expect(moved.sigma).toBeLessThan(spec.sigma / 1000);
    expect(moved.mode).toBe(spec.mode);
  });
});

describe('generateLogTicks', () => {
  const warp = logWarp(NOW);
  const window = (fromYearsAgo: number, toYearsAgo: number, width = 1200) => ({
    start: warp.to(yearsAgo(fromYearsAgo)),
    end: warp.to(yearsAgo(toYearsAgo)),
    width,
  });

  it('labels the whole of time with round years that do not collide', () => {
    for (const vp of [window(13.8e9, 0), window(1e6, 0), window(12000, 0), window(300, 0), window(66e6, 1e6)]) {
      const ticks = generateLogTicks(vp, warp);
      expect(ticks.length).toBeGreaterThanOrEqual(3);
      const px = ticks.map((tick) => ((tick.t - vp.start) / (vp.end - vp.start)) * vp.width);
      for (let i = 0; i < px.length; i++) {
        expect(px[i] as number).toBeGreaterThanOrEqual(0);
        expect(px[i] as number).toBeLessThanOrEqual(vp.width);
        if (i > 0) expect((px[i] as number) - (px[i - 1] as number)).toBeGreaterThanOrEqual(55);
      }
    }
  });

  it('reaches from billions of years to the present in one frame', () => {
    const labels = generateLogTicks(window(13.8e9, 0), warp).map((tick) => tick.label);
    expect(labels.some((label) => label.includes('billion BC'))).toBe(true);
    expect(labels.some((label) => label.includes('million BC'))).toBe(true);
    expect(labels.some((label) => /^\d{4}$/.test(label))).toBe(true);
    // Never the off-by-one a year-zero step would produce.
    expect(labels.some((label) => /1 BC$/.test(label) && label !== '1 BC')).toBe(false);
  });
});

describe('TimelineRenderer on a log axis', () => {
  const event = (id: string, when: TimelineEvent['when']): TimelineEvent => ({
    id,
    created_at: '2026-01-01T00:00:00.000+00:00',
    updated_at: '2026-01-01T00:00:00.000+00:00',
    title: id,
    when,
    tags: [],
    provenance: { kind: 'manual' },
  });
  const events = [
    event('impact', interval(yearsAgo(66.5e6), yearsAgo(65.5e6))),
    event('revolution', instant(1789)),
    event('moon', instant(1969, 7, 20)),
  ];

  it('keeps the same real time on screen when the axis changes', () => {
    const renderer = new TimelineRenderer();
    renderer.setData({ events });
    renderer.setViewport({ start: fromGregorian(1700), end: fromGregorian(2000), width: 1000 });

    renderer.setAxis('log', NOW);
    expect(renderer.getAxis()).toBe('log');
    const logged = renderer.getViewport();
    expect(renderer.toReal(logged.start)).toBeCloseTo(fromGregorian(1700), 3);
    expect(renderer.toReal(logged.end)).toBeCloseTo(fromGregorian(2000), 3);

    renderer.setAxis('linear');
    const back = renderer.getViewport();
    expect(back.start).toBeCloseTo(fromGregorian(1700), 3);
    expect(back.end).toBeCloseTo(fromGregorian(2000), 3);
  });

  it('frames deep time in a window recorded history is still visible in', () => {
    const renderer = new TimelineRenderer();
    renderer.setData({ events });
    const linear = renderer.getFrame();
    renderer.setAxis('log', NOW);
    const frame = renderer.getFrame();
    const share = (from: number, to: number, f: { start: number; end: number }, map: (t: number) => number) =>
      (map(to) - map(from)) / (f.end - f.start);
    // 1789 to 1969: invisible on the linear axis, a visible stretch on the log one.
    expect(share(fromGregorian(1789), fromGregorian(1969), linear, (t) => t)).toBeLessThan(1e-5);
    expect(
      share(fromGregorian(1789), fromGregorian(1969), frame, (t) => renderer.toAxis(t)),
    ).toBeGreaterThan(0.05);
  });

  it('reveals a real date, wherever the axis has put it', () => {
    const renderer = new TimelineRenderer();
    renderer.setData({ events });
    renderer.setAxis('log', NOW);
    const frame = renderer.getFrame();
    renderer.setViewport({ start: frame.start, end: frame.start + 1000, width: 1000 });
    const target = renderer.revealTime(fromGregorian(1969, 7, 20), fromGregorian(1969, 7, 21));
    expect(target).not.toBeNull();
    if (target) {
      const at = renderer.toAxis(fromGregorian(1969, 7, 20));
      expect(at).toBeGreaterThanOrEqual(target.start);
      expect(at).toBeLessThanOrEqual(target.end);
    }
  });
});
