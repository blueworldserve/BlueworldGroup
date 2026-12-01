import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Globe as GlobeIcon, Image as ImageIcon, X } from "lucide-react";
import type { GlobeFocus, GlobeMarker } from "@/components/brand/globe-scene";
import { useCollection } from "@/lib/cms-store";
import { brandsPhrase } from "@/lib/brand-count";
import { resolveTint } from "@/lib/tint";
import { HEAT_METRICS, REACH_KEYS, metricInfo } from "@/components/brand/globe-heat";
import { GlobeBoundary } from "@/components/brand/globe-boundary";
import type { CountrySummary } from "@/components/brand/globe-reach";
import type { HeatMetric, ReachLocation } from "@/components/brand/globe-heat";

const GlobeScene = lazy(() => import("@/components/brand/globe-scene"));

/**
 * Background presets for the square behind the globe — pick one via
 * `background`, or pass a custom CSS gradient/color string directly.
 * "none" is the default: fully transparent, so the globe floats directly
 * on whatever the parent section's own background is, with no separate
 * colored box behind it.
 */
export const GLOBE_BACKGROUNDS = {
  none: "transparent",
  midnight: "linear-gradient(160deg, #0b1220 0%, #0d1526 55%, #0a0f1c 100%)",
  deepBlue: "linear-gradient(160deg, #0c1e3d 0%, #0a1730 55%, #060d1c 100%)",
  slate: "linear-gradient(160deg, #1c2531 0%, #171e28 55%, #10151d 100%)",
  charcoal: "linear-gradient(160deg, #17181c 0%, #131418 55%, #0c0d10 100%)",
} as const;

export type GlobeBackground = keyof typeof GLOBE_BACKGROUNDS;

/** Every preset except "none" renders as a dark panel, so the wordmark
 *  defaults to white against any of them. Only "none" (transparent, sitting
 *  on the page's own background, which can be light or dark) falls back to
 *  the theme's own foreground variable. A custom raw CSS string passed to
 *  `background` is treated as dark too, since that's the overwhelmingly
 *  common case for this component — override with `wordmarkColor` if not. */
function defaultWordmarkColor(background: GlobeBackground | (string & {})): string {
  return background === "none" ? "var(--color-foreground)" : "#ffffff";
}

/** Only used when showcaseLayout="corner": the globe shrinks into the
 *  top-right corner so the country photo behind it is what you actually see. */
const CORNER_GLOBE_SIZE = 32; // % of the box the corner globe occupies
const CORNER_GLOBE_GAP = 4; // % gap from the top and right edges

/** A tiny pre-rendered picture of the globe (public/globe/poster.webp, ~20 KB).
 *  Shown instantly, then replaced by the live 3D globe once it has loaded. */
const GLOBE_POSTER = "/globe/poster.webp";

/** True once the element has been on (or near) the screen, plus whether it is
 *  on screen right now — so the 3D globe is only downloaded when someone is
 *  about to see it, and stops rendering when scrolled away. */
function useInView<T extends Element>(rootMargin = "250px") {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        setInView(entry.isIntersecting);
        if (entry.isIntersecting) setSeen(true);
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [rootMargin]);
  return { ref, inView, seen };
}

/** The places Blue World has reached. By default read from /globe/reach.json
 *  (made from your Excel sheet by scripts/reach-from-csv.mjs); pass `reach`
 *  yourself to use data from the CMS instead. */
let reachCache: Promise<ReachLocation[]> | null = null;
const loadReach = () =>
  (reachCache ??= fetch("/globe/reach.json")
    .then((r) => r.json())
    .then((j) => (Array.isArray(j) ? (j as ReachLocation[]) : []))
    .catch(() => [] as ReachLocation[]));

/** Same data the globe uses, shared (one tiny request), so a page can show the heat-map buttons only when there is data. */
export function useReachData(): ReachLocation[] | undefined {
  return useReach(true);
}

function useReach(enabled: boolean, given?: ReachLocation[]) {
  const [data, setData] = useState<ReachLocation[] | undefined>(given);
  useEffect(() => {
    if (given) {
      setData(given);
      return;
    }
    if (!enabled) return;
    let alive = true;
    loadReach().then((j) => alive && setData(j));
    return () => {
      alive = false;
    };
  }, [enabled, given]);
  return data;
}

/** Buttons that choose which number the heat map shows. Put it next to your
 *  country chips and feed it the same state you pass to <BrandGlobe heatMetric>. */
export function HeatChips({
  value,
  onChange,
  className,
}: {
  value: HeatMetric | null;
  onChange: (m: HeatMetric | null) => void;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap gap-1.5 ${className ?? ""}`} role="group" aria-label="Heat map">
      {HEAT_METRICS.map((m) => {
        const on = value === m.id;
        return (
          <button
            key={m.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? null : m.id)}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
              on ? "border-transparent text-white" : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
            }`}
            style={on ? { background: `rgb(${m.rgb.join(",")})` } : undefined}
          >
            {m.label}
          </button>
        );
      })}
    </div>
  );
}

interface BrandGlobeProps {
  size?: number;
  maxWidthClass?: string;
  /**
   * Fixed-height mode: a Tailwind height class (with responsive variants,
   * e.g. "h-64 sm:h-72 lg:h-80"), used instead of the aspect-square box.
   * Takes the full width of its parent — no maxWidthClass cap — since the
   * point of this mode is "fill this card at this height", not "cap at some
   * max width". When set, this wins over size/maxWidthClass entirely.
   * Note: this squashes the box into a rectangle, which flattens the curved
   * wordmark and crops the logo. Leave it unset for the normal square look.
   */
  boxHeightClass?: string;
  className?: string;
  background?: GlobeBackground | (string & {});
  /** Overrides the automatic contrast pick above — set this explicitly if
   *  you're passing a custom `background` that isn't dark. */
  wordmarkColor?: string;
  markers?: GlobeMarker[];
  mode?: "animated" | "static";
  showText?: boolean;
  showMotto?: boolean;
  interactive?: boolean;
  showToggle?: boolean;
  standText?: string | null;
  globeMarginX?: number;
  globeMarginTop?: number;
  globeMarginBottom?: number;
  wordmarkCurve?: "inward" | "outward";
  wordmarkHug?: number;
  wordmarkDepth?: number;
  wordmarkGap?: number;
  /** Name of the currently-selected marker — must match a marker's `name`
   *  and a `name` in the countryShowcases CMS collection. Pass "" or null
   *  to show the default panel. */
  activeCountry?: string | null;
  /** Fired when a marker is clicked directly on the globe. Pass the same
   *  setter you use for chips/buttons elsewhere so both stay in sync. */
  onSelectCountry?: (name: string) => void;
  /**
   * What the box looks like while a country is selected:
   *  - "stage" (default): the globe stays large so the country can lift off
   *    it and show its states; the country photo sits dimmed behind it.
   *  - "corner": the old look — globe shrinks to the top-right corner and the
   *    photo takes over the box.
   */
  showcaseLayout?: "stage" | "corner";
  /** Real terrain relief on the selected country. Set false for a flat highlight. */
  terrain?: boolean;
  /** Places Blue World has reached (see globe-reach.ts). Omit to load /globe/reach.json. */
  reach?: ReachLocation[];
  /** Which number to show as a heat map: "overall" | "production" | "sales" |
   *  "marketing" | "distribution". null/undefined = heat map off. */
  heatMetric?: HeatMetric | null;
}

function buildWordmarkArcPath({
  globeMarginX,
  globeMarginBottom,
  hug,
  depth,
  gap,
  curve,
}: {
  globeMarginX: number;
  globeMarginBottom: number;
  hug: number;
  depth?: number;
  gap: number;
  curve: "inward" | "outward";
}) {
  const startX = globeMarginX;
  const endX = 100 - globeMarginX;
  const y = 100 - globeMarginBottom + gap;
  const halfChord = (endX - startX) / 2;
  const sagitta = depth != null ? Math.max(depth, 1) : Math.max(halfChord * Math.max(hug, 0.05), 1);
  const radius = (halfChord * halfChord + sagitta * sagitta) / (2 * sagitta);
  const largeArcFlag = sagitta > radius ? 1 : 0;
  const sweepFlag = curve === "inward" ? 0 : 1;
  return `M ${startX} ${y} A ${radius} ${radius} 0 ${largeArcFlag} ${sweepFlag} ${endX} ${y}`;
}

export function BrandGlobe({
  size,
  maxWidthClass = "max-w-xl",
  boxHeightClass,
  className,
  background = "none",
  wordmarkColor,
  markers = [],
  mode = "animated",
  showText = true,
  showMotto,
  interactive = true,
  showToggle = true,
  standText: standTextProp,
  globeMarginX = 4,
  globeMarginTop = 2,
  globeMarginBottom = 6,
  wordmarkCurve = "inward",
  wordmarkHug = 1,
  wordmarkDepth = 70,
  wordmarkGap = -70,
  activeCountry = null,
  onSelectCountry,
  showcaseLayout = "stage",
  terrain = true,
  reach: reachProp,
  heatMetric = null,
}: BrandGlobeProps) {
  const wordmark = showMotto ?? showText;

  // Visitors who turned on "Data Saver" get the static logo first; the toggle
  // button still lets them open the globe if they want it.
  const saveData =
    typeof navigator !== "undefined" &&
    (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
  const [view, setView] = useState<"animated" | "static">(interactive ? (saveData ? "static" : mode) : "static");
  const canToggle = interactive && showToggle;

  const { ref: boxRef, inView, seen } = useInView<HTMLDivElement>();
  const brandTotal = useCollection("businessUnits").length;
  const standText =
    standTextProp !== undefined
      ? standTextProp
      : brandTotal > 0
        ? `${brandsPhrase(brandTotal)}, made in Nigeria and trusted in homes across Africa and beyond.`
        : "Made in Nigeria and trusted in homes across Africa and beyond.";
  const reach = useReach(seen, reachProp);
  const heatOn = !!heatMetric && !!reach?.length;
  const [explore, setExplore] = useState<{ name: string; summary: CountrySummary | null } | null>(null);

  // Reads the live CMS collection directly — an admin edit shows up here on
  // the next fetch, no rebuild/redeploy needed, and no separate static file
  // to keep in sync with the database.
  const countryShowcases = useCollection("countryShowcases");
  const showcase = activeCountry
    ? countryShowcases.find((s) => s.name.toLowerCase() === activeCountry.toLowerCase()) ?? null
    : null;

  const focusMarker = activeCountry
    ? markers.find((m) => m.name.toLowerCase() === activeCountry.toLowerCase())
    : null;
  const focus: GlobeFocus | null = focusMarker ? { lat: focusMarker.lat, lng: focusMarker.lng } : null;

  const stage = showcaseLayout === "stage";
  const defaultBox = {
    left: `${globeMarginX}%`,
    right: `${globeMarginX}%`,
    top: `${globeMarginTop}%`,
    bottom: `${globeMarginBottom}%`,
  };
  // With a country selected: "stage" lets the globe fill the whole box (the
  // country label sits over a soft gradient at the bottom); "corner" shrinks
  // it into the top-right.
  const globeBox = !showcase
    ? defaultBox
    : stage
      ? { left: "0%", right: "0%", top: "0%", bottom: "0%" }
      : {
          left: `${100 - CORNER_GLOBE_GAP - CORNER_GLOBE_SIZE}%`,
          right: `${CORNER_GLOBE_GAP}%`,
          top: `${CORNER_GLOBE_GAP}%`,
          bottom: `${100 - CORNER_GLOBE_GAP - CORNER_GLOBE_SIZE}%`,
        };

  const backgroundCss =
    background in GLOBE_BACKGROUNDS ? GLOBE_BACKGROUNDS[background as GlobeBackground] : background;
  const resolvedWordmarkColor = wordmarkColor ?? defaultWordmarkColor(background);

  const outerStyle = size ? { width: size, height: size } : undefined;
  const outerClassName = size
    ? "relative overflow-hidden rounded-3xl"
    : boxHeightClass
      ? `relative w-full overflow-hidden rounded-3xl ${boxHeightClass} ${className ?? ""}`
      : `relative w-full overflow-hidden rounded-3xl aspect-square mx-auto ${maxWidthClass} ${className ?? ""}`;

  const wordmarkPath = buildWordmarkArcPath({
    globeMarginX,
    globeMarginBottom,
    hug: wordmarkHug,
    depth: wordmarkDepth,
    gap: wordmarkGap,
    curve: wordmarkCurve,
  });

  const poster = (
    <img src={GLOBE_POSTER} alt="" className="h-full w-full object-contain" draggable={false} decoding="async" />
  );

  return (
    <div ref={boxRef} className={outerClassName} style={{ ...outerStyle, background: backgroundCss }}>
      {/* Tint fallback layer — sits behind the photo, only matters if the
          image 404s, so nothing breaks while a country's image is missing. */}
      {showcase && (
        <div className="absolute inset-0 transition-opacity duration-700" style={{ background: resolveTint(showcase.tint) }} />
      )}

      {/* Country backdrop photo — fades in behind the globe when a marker is selected */}
      <div
        className="absolute inset-0 transition-opacity duration-700 ease-out"
        style={{
          opacity: showcase ? (stage ? 0.45 : 1) : 0,
          backgroundImage: showcase
            ? `linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.6) 100%), url("${showcase.image.replace(/["\\\n\r]/g, encodeURIComponent)}")`
            : undefined,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }}
      />

      {/* The static logo only shows when no country is selected. Picking a
          country while the logo is up switches to the globe view, so the
          photo isn't hidden behind the logo. */}
      {(view === "static" || !interactive) && !showcase ? (
        <img src="/blueworld.png" alt="Blueworld Cosmetics" className="h-full w-full object-cover" draggable={false} />
      ) : (
        <>
          <div className="absolute transition-all duration-700 ease-in-out" style={globeBox}>
            {/* The 3D globe is only downloaded once this box is near the
                screen; until then (and while it loads) the poster is shown. */}
            {seen ? (
              <GlobeBoundary fallback={<img src="/blueworld.png" alt="Blueworld Cosmetics" className="h-full w-full object-contain" draggable={false} />}>
              <Suspense fallback={poster}>
                <GlobeScene
                  markers={markers}
                  interactive
                  focus={focus}
                  selected={activeCountry}
                  onSelect={onSelectCountry}
                  active={inView}
                  terrain={terrain}
                  reach={reach}
                  heatMetric={heatMetric}
                  onExplore={(name, summary) => setExplore(name ? { name, summary } : null)}
                />
              </Suspense>
              </GlobeBoundary>
            ) : (
              poster
            )}
          </div>

          {standText && !showcase && !heatOn && (
            <div className="pointer-events-none absolute left-3 top-3 max-w-[46%] rounded-lg border border-white/15 bg-primary-deep/85 p-2.5 text-[10px] font-medium leading-snug text-primary-foreground shadow-lift">
              {standText}
            </div>
          )}

          {/* Heat-map key: shown while the heat map is on and no country card is up */}
          {heatOn && !showcase && !explore?.summary && (
            <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-white/15 bg-primary-deep/85 p-2.5 text-primary-foreground shadow-lift">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em]">{metricInfo(heatMetric!).label} reach</p>
              <div
                className="mt-1.5 h-1.5 w-28 rounded-full"
                style={{
                  background: `linear-gradient(90deg, rgba(${metricInfo(heatMetric!).rgb.join(",")},0.15), rgb(${metricInfo(heatMetric!).rgb.join(",")}))`,
                }}
              />
              <div className="mt-0.5 flex justify-between text-[8px] opacity-80">
                <span>Low</span>
                <span>High</span>
              </div>
            </div>
          )}

          {/* Reach card: the four numbers for whichever country is open */}
          {explore?.summary && (
            <div
              className={`pointer-events-none absolute top-3 w-44 rounded-xl border border-white/15 bg-primary-deep/90 p-2.5 text-primary-foreground shadow-lift ${
                showcase ? "left-14" : "left-3"
              }`}
            >
              <p className="text-[10px] font-bold uppercase tracking-[0.14em]">
                {explore.name}
                {explore.summary.since ? ` · since ${explore.summary.since}` : ""}
              </p>
              <div className="mt-1.5 space-y-1">
                {REACH_KEYS.map((k) => (
                  <div key={k}>
                    <div className="flex justify-between text-[8px] uppercase tracking-wide opacity-85">
                      <span>{metricInfo(k).label}</span>
                      <span>{explore.summary!.values[k] ? explore.summary!.values[k].toLocaleString() : "–"}</span>
                    </div>
                    <div className="h-1 rounded-full bg-white/15">
                      <div
                        className="h-1 rounded-full"
                        style={{ width: `${Math.round(explore.summary!.levels[k] * 100)}%`, background: `rgb(${metricInfo(k).rgb.join(",")})` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Curved wordmark — classic serif per brand direction: Times New
              Roman, bold. Hidden while a country backdrop is showing, since
              the label below replaces it. */}
          {wordmark && !showcase && (
            <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none">
              <path id="brand-globe-arc" d={wordmarkPath} fill="none" />
              <text
                fontSize="5.6"
                fontWeight="700"
                fontFamily="'Times New Roman', Times, serif"
                fill={resolvedWordmarkColor}
                letterSpacing="0.08"
              >
                <textPath href="#brand-globe-arc" startOffset="50%" textAnchor="middle">
                  GOD IS OUR STRENGTH
                </textPath>
              </text>
            </svg>
          )}

          {/* Country label — replaces the wordmark/standText while a country is active */}
          {showcase && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/40 to-transparent p-4 pt-10">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/80">{showcase.place}</p>
              <p className="font-display text-lg font-bold leading-tight text-white">{showcase.headline}</p>
            </div>
          )}
        </>
      )}

      {/* Reset button — only shown while a country is active, clears back
          to the deep-blue default panel. Sits top-left so it never overlaps
          the globe controls on the right. */}
      {showcase && onSelectCountry && (
        <button
          type="button"
          onClick={() => onSelectCountry("")}
          aria-label="Back to overview"
          title="Back to overview"
          className="absolute left-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur transition-colors hover:bg-black/70"
        >
          <X size={16} />
        </button>
      )}

      {canToggle && !showcase && (
        <button
          type="button"
          onClick={() => setView((v) => (v === "animated" ? "static" : "animated"))}
          aria-label={view === "animated" ? "Show logo" : "Show interactive globe"}
          title={view === "animated" ? "Show logo" : "Show interactive globe"}
          className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-primary-deep/70 text-primary-foreground backdrop-blur transition-colors hover:bg-primary-deep"
        >
          {view === "animated" ? <ImageIcon size={16} /> : <GlobeIcon size={16} />}
        </button>
      )}
    </div>
  );
}
