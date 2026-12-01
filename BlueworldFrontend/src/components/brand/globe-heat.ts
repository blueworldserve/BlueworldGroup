/** Light, dependency-free parts of the heat map (types, metric list), so the home page can use them without loading the map libraries. */
export type ReachKey = "production" | "sales" | "marketing" | "distribution";
export type HeatMetric = "overall" | ReachKey;

export interface ReachLocation {
  country: string;
  state?: string;
  /** Name shown for a spot, e.g. "Nairobi". */
  label?: string;
  lat?: number;
  lng?: number;
  /** Year (or any text) Blue World first reached this place. */
  since?: number | string;
  production?: number;
  sales?: number;
  marketing?: number;
  distribution?: number;
  note?: string;
}

export const REACH_KEYS: ReachKey[] = ["production", "sales", "marketing", "distribution"];

export const HEAT_METRICS: { id: HeatMetric; label: string; rgb: [number, number, number] }[] = [
  { id: "overall", label: "Overall", rgb: [255, 112, 40] },
  { id: "production", label: "Production", rgb: [60, 190, 255] },
  { id: "sales", label: "Sales", rgb: [255, 170, 40] },
  { id: "marketing", label: "Marketing", rgb: [235, 80, 200] },
  { id: "distribution", label: "Distribution", rgb: [70, 220, 130] },
];
export const metricInfo = (m: HeatMetric) => HEAT_METRICS.find((x) => x.id === m) ?? HEAT_METRICS[0]!;

