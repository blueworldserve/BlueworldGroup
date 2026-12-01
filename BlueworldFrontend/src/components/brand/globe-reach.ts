/**
 * Blue World "reach" data and the heat map painted from it.
 *
 * One row per place Blue World has reached. The four numbers are whatever you
 * measure in (units, naira, cartons, outlets...) — only their SIZE relative
 * to your other places matters; the globe scales each metric on its own.
 *
 *   { country: "Nigeria", state: "Lagos", production: 900, sales: 800, ... }  -> fills the state
 *   { country: "Kenya", sales: 120 }                                          -> fills the country
 *   { country: "Kenya", label: "Nairobi", lat: -1.29, lng: 36.82, sales: 90 } -> glowing spot
 *
 * (If a row has lat/lng it is drawn as a spot; else if it has a state it
 * fills that state; else it fills the whole country.)
 */
import { geoEquirectangular, geoPath } from "d3-geo";
import { loadStates, resolveCountryName } from "./globe-geo";
import type { WorldData } from "./globe-geo";

import type { HeatMetric, ReachKey, ReachLocation } from "./globe-heat";
import { REACH_KEYS, metricInfo } from "./globe-heat";
export type { HeatMetric, ReachKey, ReachLocation } from "./globe-heat";

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

function maxima(locs: ReachLocation[]) {
  const out: Record<ReachKey, number> = { production: 0, sales: 0, marketing: 0, distribution: 0 };
  for (const l of locs) for (const k of REACH_KEYS) out[k] = Math.max(out[k], Number(l[k]) || 0);
  return out;
}

/** 0..1 strength of each location for a metric. Square-root scaled so small
 *  but real markets stay visible next to your biggest one. */
export function computeLevels(locs: ReachLocation[], metric: HeatMetric): number[] {
  const mx = maxima(locs);
  const lvl = (l: ReachLocation, k: ReachKey) => (mx[k] > 0 ? Math.sqrt(clamp01((Number(l[k]) || 0) / mx[k])) : 0);
  const used = REACH_KEYS.filter((k) => mx[k] > 0);
  return locs.map((l) =>
    metric === "overall"
      ? used.length
        ? used.reduce((a, k) => a + lvl(l, k), 0) / used.length
        : 0
      : lvl(l, metric),
  );
}

export type CountrySummary = NonNullable<ReturnType<typeof summarizeCountry>>;

/** Everything the info card needs for one country. */
export function summarizeCountry(locs: ReachLocation[], country: string, world: WorldData) {
  const mine = locs.filter((l) => resolveCountryName(l.country, world) === country);
  if (!mine.length) return null;
  const mx = maxima(locs);
  const best: Record<ReachKey, number> = { production: 0, sales: 0, marketing: 0, distribution: 0 };
  for (const l of mine) for (const k of REACH_KEYS) best[k] = Math.max(best[k], Number(l[k]) || 0);
  const years = mine.map((l) => Number(l.since)).filter((y) => y > 1900);
  return {
    places: mine.length,
    since: years.length ? Math.min(...years) : null,
    levels: Object.fromEntries(REACH_KEYS.map((k) => [k, mx[k] > 0 ? Math.sqrt(clamp01(best[k] / mx[k])) : 0])) as Record<ReachKey, number>,
    values: best,
  };
}

const norm = (s: string) => s.toLowerCase().replace(/\bstate\b/g, "").replace(/[^a-z0-9]+/g, "");

/** Paints the whole-world heat canvas (equirectangular, same layout as the Earth image). */
export async function paintHeat(
  canvas: HTMLCanvasElement,
  world: WorldData,
  locations: ReachLocation[],
  metric: HeatMetric,
): Promise<void> {
  const W = canvas.width, H = canvas.height;
  const k = W / 2048; // blur and line sizes were tuned at 2048 wide
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const proj = geoEquirectangular().scale(W / (2 * Math.PI)).translate([W / 2, H / 2]);
  const path = geoPath(proj, ctx);
  const [r, g, b] = metricInfo(metric).rgb;
  const rgba = (a: number) => `rgba(${r},${g},${b},${a})`;
  const levels = computeLevels(locations, metric);

  const rows = locations
    .map((l, i) => ({ l, level: levels[i] ?? 0, country: resolveCountryName(l.country, world) }))
    .map((x) => {
      if (!x.country) console.warn(`[globe] reach data: unknown country "${x.l.country}" (check spelling or add it to COUNTRY_ALIASES)`);
      return x;
    })
    .filter((x) => x.country && x.level > 0)
    .sort((a, c) => a.level - c.level); // strongest painted last, on top

  const fillShape = (shape: unknown, level: number, soft = false) => {
    ctx.save();
    ctx.shadowColor = rgba(0.95);
    ctx.shadowBlur = (soft ? 6 : 14 + 34 * level) * k;
    ctx.fillStyle = rgba(soft ? 0.1 + 0.16 * level : 0.3 + 0.62 * level);
    ctx.beginPath(); path(shape as never); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = rgba(soft ? 0.25 : 0.5 + 0.45 * level);
    ctx.lineWidth = (soft ? 0.8 : 1.3) * k;
    ctx.beginPath(); path(shape as never); ctx.stroke();
  };

  // Countries that are filled state-by-state get a soft tint on the whole
  // country first, so you can still see "Blue World is here" at a glance.
  const base = new Map<string, number>();
  for (const x of rows) if (x.l.state && x.l.lat == null) base.set(x.country!, Math.max(base.get(x.country!) ?? 0, x.level));
  for (const [name, lvl] of base) { const c = world.byName.get(name); if (c) fillShape(c, lvl, true); }

  for (const { l, level, country } of rows) {
    if (l.lat != null && l.lng != null) {
      const [x, y] = proj([l.lng, l.lat]) as [number, number];
      const rad = (1.4 + 4.6 * level) * (W / 360);
      const grad = ctx.createRadialGradient(x, y, 0, x, y, rad);
      grad.addColorStop(0, rgba(0.95 * (0.45 + 0.55 * level)));
      grad.addColorStop(0.45, rgba(0.5 * (0.4 + 0.6 * level)));
      grad.addColorStop(1, rgba(0));
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
      continue;
    }
    if (l.state) {
      const data = await loadStates(country!);
      const st = data.states.find((s) => norm(s.name) === norm(l.state!));
      if (st) { fillShape(st, level); continue; }
    }
    const c = world.byName.get(country!);
    if (c) fillShape(c, level);
  }
}
