/**
 * Geo helpers for the globe: loading border/state data on demand, finding
 * which country or state a click landed on, and painting the two small
 * canvases (mask + outline overlay) that make a country "pull out".
 *
 * Nothing here runs on the server, and nothing is fetched until the globe is
 * actually on screen.
 */
import { geoArea, geoBounds, geoCentroid, geoContains, geoEquirectangular, geoPath } from "d3-geo";
import { feature, mesh } from "topojson-client";
import type { Geometry, MultiLineString } from "geojson";
import type { Topology, GeometryCollection } from "topojson-specification";

export const GLOBE_BASE = "/globe"; // folder in /public that build-globe-assets.mjs writes to

/** Names that differ between your CMS/markers and the world-atlas dataset. */
const COUNTRY_ALIASES: Record<string, string> = {
  usa: "United States of America",
  "united states": "United States of America",
  us: "United States of America",
  uk: "United Kingdom",
  "ivory coast": "Côte d'Ivoire",
  "cote d'ivoire": "Côte d'Ivoire",
  drc: "Dem. Rep. Congo",
  "democratic republic of the congo": "Dem. Rep. Congo",
  "czech republic": "Czechia",
  swaziland: "eSwatini",
};

export type Bounds = [[number, number], [number, number]];

interface Shape {
  type: "Feature";
  geometry: Geometry;
  /** Centre of the biggest landmass, [lon, lat]. */
  c: [number, number];
  /** Area of the biggest landmass in steradians (for label sizing/ordering). */
  area: number;
  /** Bounds of the biggest landmass. */
  bb: Bounds;
  /** Bounds of everything (cheap pre-filter for hit tests). */
  b: Bounds;
}
export interface Country extends Shape {
  name: string;
  properties: { name: string };
}
export interface StateShape extends Shape {
  name: string;
  properties: { n: string };
}
export interface WorldData {
  countries: Country[];
  byName: Map<string, Country>;
  /** Flat xyz pairs (unit sphere) for a LineSegments of all land borders. */
  borders: Float32Array;
}
export interface StateData {
  states: StateShape[];
  outline: MultiLineString | null;
}

const D2R = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const wrap = (d: number) => ((d + 540) % 360) - 180;

export function resolveCountryName(name: string, world: WorldData): string | null {
  if (!name) return null;
  if (world.byName.has(name)) return name;
  const alias = COUNTRY_ALIASES[name.trim().toLowerCase()];
  if (alias && world.byName.has(alias)) return alias;
  const low = name.trim().toLowerCase();
  for (const c of world.countries) if (c.name.toLowerCase() === low) return c.name;
  return null;
}

function decorate<T extends { geometry: Geometry }>(f: T): T & Shape {
  const g = f.geometry as { type: string; coordinates: unknown };
  const polys = (g.type === "Polygon" ? [g.coordinates] : g.coordinates) as number[][][][];
  let best: Geometry | null = null;
  let bestArea = -1;
  for (const coords of polys) {
    const pg: Geometry = { type: "Polygon", coordinates: coords };
    const a = geoArea(pg);
    if (a > bestArea) { bestArea = a; best = pg; }
  }
  const out = f as T & Shape;
  out.c = geoCentroid(best as Geometry) as [number, number];
  out.area = bestArea;
  out.bb = geoBounds(best as Geometry) as Bounds;
  out.b = geoBounds(f as never) as Bounds;
  return out;
}

/** Turns border polylines into unit-sphere line segments, subdivided so long
 *  straight borders follow the curve of the globe instead of cutting through it. */
function bordersToSegments(lines: number[][][]): Float32Array {
  const out: number[] = [];
  const v = (lo: number, la: number): [number, number, number] => {
    const l = lo * D2R, p = la * D2R, c = Math.cos(p);
    return [c * Math.cos(l), Math.sin(p), -c * Math.sin(l)];
  };
  for (const line of lines) {
    let a = v(line[0]![0]!, line[0]![1]!);
    for (let i = 1; i < line.length; i++) {
      const b = v(line[i]![0]!, line[i]![1]!);
      const ang = Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
      const n = Math.max(1, Math.ceil(ang / 0.0087));
      let prev = a;
      for (let k = 1; k <= n; k++) {
        let x = a[0] + ((b[0] - a[0]) * k) / n;
        let y = a[1] + ((b[1] - a[1]) * k) / n;
        let z = a[2] + ((b[2] - a[2]) * k) / n;
        const L = Math.hypot(x, y, z) || 1;
        x /= L; y /= L; z /= L;
        out.push(prev[0], prev[1], prev[2], x, y, z);
        prev = [x, y, z];
      }
      a = b;
    }
  }
  return new Float32Array(out);
}

let worldPromise: Promise<WorldData> | null = null;
export function loadWorld(): Promise<WorldData> {
  worldPromise ??= fetch(`${GLOBE_BASE}/countries-50m.json`)
    .then((r) => r.json() as Promise<Topology>)
    .then((topo) => {
      const obj = topo.objects["countries"] as GeometryCollection;
      const fc = feature(topo, obj);
      const countries: Country[] = [];
      const byName = new Map<string, Country>();
      for (const f of fc.features) {
        if (!f.geometry) continue;
        const name = (f.properties as { name?: string } | null)?.name;
        if (!name) continue;
        const c = decorate(f as never) as unknown as Country;
        c.name = name;
        countries.push(c);
        byName.set(name, c);
      }
      const lines = mesh(topo, obj, (a, b) => a !== b).coordinates as number[][][];
      return { countries, byName, borders: bordersToSegments(lines) };
    });
  worldPromise.catch(() => { worldPromise = null; }); // allow a retry if the network blipped
  return worldPromise;
}

let manifestPromise: Promise<Record<string, string>> | null = null;
const stateCache = new Map<string, Promise<StateData>>();
/** Loads one country's states/provinces. Resolves to an empty list when that
 *  country has no states file (run build-globe-assets.mjs to add more). */
export function loadStates(country: string): Promise<StateData> {
  const hit = stateCache.get(country);
  if (hit) return hit;
  manifestPromise ??= fetch(`${GLOBE_BASE}/states/index.json`).then((r) => r.json()).catch(() => ({}));
  const p = manifestPromise
    .then((m) => (m[country] ? fetch(`${GLOBE_BASE}/states/${m[country]}.json`).then((r) => r.json() as Promise<Topology>) : null))
    .then((topo): StateData => {
      if (!topo) return { states: [], outline: null };
      const obj = topo.objects["s"] as GeometryCollection;
      const states: StateShape[] = [];
      for (const f of feature(topo, obj).features) {
        if (!f.geometry) continue;
        const s = decorate(f as never) as unknown as StateShape;
        s.name = (f.properties as { n?: string } | null)?.n ?? "";
        states.push(s);
      }
      return { states, outline: mesh(topo, obj, (a, b) => a === b) };
    })
    .catch((): StateData => ({ states: [], outline: null }));
  stateCache.set(country, p);
  return p;
}

const inBounds = (ll: [number, number], b: Bounds) => {
  const [[w, s], [e, n]] = b;
  if (ll[1] < s || ll[1] > n) return false;
  return w <= e ? ll[0] >= w && ll[0] <= e : ll[0] >= w || ll[0] <= e;
};
export function pickCountry(world: WorldData, ll: [number, number]): Country | null {
  for (const c of world.countries) if (inBounds(ll, c.b) && geoContains(c as never, ll)) return c;
  return null;
}
export function pickState(states: StateShape[], ll: [number, number]): StateShape | null {
  for (const s of states) if (inBounds(ll, s.b) && geoContains(s as never, ll)) return s;
  return null;
}

/** Camera distance that frames a shape: bigger countries need the camera further back. */
export function framingDistance(bb: Bounds, radius: number, min: number, max: number): number {
  const [[w, s], [e, n]] = bb;
  const dl = e >= w ? e - w : e - w + 360;
  const span = clamp(Math.max(dl * Math.cos(((n + s) / 2) * D2R), n - s) * D2R, 0.004, 3);
  return clamp(radius * (1 + span / 0.42), min, max);
}

/* ------------------------------------------------------------------ */
/* The "pull-out": two small canvases describing the selected country  */
/* ------------------------------------------------------------------ */
export interface Selection {
  mask: HTMLCanvasElement;
  overlay: HTMLCanvasElement;
  /** mid-longitude, south lat, lon span, lat span — what the shader's uBox wants. */
  box: [number, number, number, number];
  country: Country;
  data: StateData;
  ppd: number; W: number; H: number; mid: number; lat1: number;
}

const pow2 = (n: number) => { let p = 64; while (p < n) p *= 2; return Math.min(p, 2048); };

export function buildSelection(country: Country, data: StateData): Selection {
  const hasStates = data.states.length > 0;
  const [[w0, s], [e, n]] = hasStates
    ? (geoBounds({ type: "FeatureCollection", features: data.states } as never) as Bounds)
    : country.b;
  const rawLon = e >= w0 ? e - w0 : e - w0 + 360;
  const rawLat = n - s;
  const padLon = rawLon * 0.06 + 0.3, padLat = rawLat * 0.06 + 0.3;
  const dLon = Math.min(360, rawLon + 2 * padLon);
  const lat0 = Math.max(-90, s - padLat), lat1 = Math.min(90, n + padLat);
  const dLat = lat1 - lat0;
  const mid = wrap(w0 + rawLon / 2);
  const span = Math.max(dLon, dLat);

  const ppd = Math.min(1536 / span, 60);
  const W = Math.max(8, Math.ceil(dLon * ppd)), H = Math.max(8, Math.ceil(dLat * ppd));
  const mppd = Math.min(768 / span, 24);
  const mW = Math.max(8, Math.ceil(dLon * mppd)), mH = Math.max(8, Math.ceil(dLat * mppd));

  const overlay = document.createElement("canvas");
  overlay.width = pow2(W); overlay.height = pow2(H);
  const mask = document.createElement("canvas");
  mask.width = pow2(mW); mask.height = pow2(mH);

  const mx = mask.getContext("2d")!;
  mx.fillStyle = "#000"; mx.fillRect(0, 0, mask.width, mask.height);
  mx.setTransform(mask.width / mW, 0, 0, mask.height / mH, 0, 0);
  const mp = geoEquirectangular().rotate([-mid, 0]).scale((mppd * 180) / Math.PI).translate([mW / 2, mppd * lat1]);
  const mpath = geoPath(mp, mx);
  mx.fillStyle = "#fff";
  mx.beginPath();
  if (hasStates) data.states.forEach((st) => mpath(st as never));
  else mpath(country as never);
  mx.fill();

  const sel: Selection = { mask, overlay, box: [mid, lat0, dLon, dLat], country, data, ppd, W, H, mid, lat1 };
  paintOverlay(sel, null);
  return sel;
}

/** (Re)paints the outline overlay. Cheap enough to call when a state is picked. */
export function paintOverlay(sel: Selection, selectedState: string | null) {
  const { overlay: c, ppd, W, H, mid, lat1, country, data } = sel;
  const cx = c.getContext("2d")!;
  cx.setTransform(1, 0, 0, 1, 0, 0);
  cx.clearRect(0, 0, c.width, c.height);
  cx.setTransform(c.width / W, 0, 0, c.height / H, 0, 0);
  const proj = geoEquirectangular().rotate([-mid, 0]).scale((ppd * 180) / Math.PI).translate([W / 2, ppd * lat1]);
  const path = geoPath(proj, cx);
  const lw = Math.max(1.2, ppd / 24);
  cx.lineJoin = "round";

  if (data.states.length) {
    data.states.forEach((st, i) => {
      cx.beginPath(); path(st as never);
      cx.fillStyle = `hsla(${(i * 47) % 360},70%,62%,0.13)`; cx.fill();
    });
    cx.beginPath(); data.states.forEach((st) => path(st as never));
    cx.strokeStyle = "rgba(255,255,255,0.88)"; cx.lineWidth = lw; cx.stroke();
    if (selectedState) {
      const st = data.states.find((x) => x.name === selectedState);
      if (st) {
        cx.beginPath(); path(st as never);
        cx.fillStyle = "rgba(80,200,255,0.34)"; cx.fill();
        cx.strokeStyle = "rgba(150,230,255,1)"; cx.lineWidth = lw * 2; cx.stroke();
      }
    }
    if (data.outline) { cx.beginPath(); path(data.outline as never); }
  } else {
    cx.beginPath(); path(country as never);
    cx.fillStyle = "rgba(255,196,64,0.16)"; cx.fill();
    cx.beginPath(); path(country as never);
  }
  cx.strokeStyle = "rgba(255,208,90,0.98)"; cx.lineWidth = lw * 2.4; cx.stroke();
}
